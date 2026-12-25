import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import type { DebugColshape } from '@shadow-rage/shared';
import { ClientEntity, ClientPlayer, ClientVehicle } from '../mp/entities';
import type { Runtime } from '../mp/runtime';
import { rgbCss, vehicleColor } from './colors';
import type { GameMap } from './maps/gamemaps';
import { MapManager } from './maps/mapmanager';
import type { Terrain } from './terrain';
import { Thumbnails, loadThumbSettings } from './thumbnails';

interface View {
  obj: THREE.Object3D;
  label?: CSS2DObject;
  labelDistance: number;

  smooth: boolean;
  materials: THREE.Material[];
}

// Dehs: [TODO] need to migrate math.ts client module.
const DEG = Math.PI / 180;

export class Scene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 5000);

  readonly thumbs: Thumbnails;

  private _labels: CSS2DRenderer;
  private _views = new Map<ClientEntity, View>();
  private _grid: THREE.GridHelper;
  private _ground: THREE.Mesh;

  readonly maps = new MapManager(this.scene, () => this.rt.local);
  terrain: Terrain | null = null;

  get currentMap(): GameMap | null {
    return this.maps.active?.map ?? this.terrain;
  }

  private _debugGroup = new THREE.Group();
  private _debugShapes: Array<{ shape: DebugColshape; obj: THREE.Object3D; infinite: boolean }> = [];
  private _hemi: THREE.HemisphereLight;
  private _sun: THREE.DirectionalLight;

  debugVisible = true;

  get width(): number {
    return this.renderer.domElement.clientWidth || window.innerWidth;
  }

  get height(): number {
    return this.renderer.domElement.clientHeight || window.innerHeight;
  }

  constructor(
    private rt: Runtime,
    canvas: HTMLCanvasElement,
    labelsContainer: HTMLElement,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.camera.up.set(0, 0, 1);

    this._labels = new CSS2DRenderer();
    this.thumbs = new Thumbnails(loadThumbSettings(), this.camera, () => this.height);
    this._labels.domElement.className = 'labels-layer';
    labelsContainer.appendChild(this._labels.domElement);

    this._hemi = new THREE.HemisphereLight(0xdfe9f3, 0x3a3f35, 1.2);
    this._hemi.position.set(0, 0, 1);
    this._sun = new THREE.DirectionalLight(0xffffff, 1.4);
    this._sun.position.set(30, -40, 80);

    this.scene.add(this._hemi, this._sun, this._sun.target);

    this._ground = new THREE.Mesh(
      new THREE.PlaneGeometry(6000, 6000),
      new THREE.MeshLambertMaterial({ color: 0x4a5244 }),
    );

    this._grid = new THREE.GridHelper(400, 80, 0x8a9480, 0x6a7362);
    this._grid.rotation.x = Math.PI / 2;

    this.scene.add(this._ground, this._grid, this._debugGroup);

    this.setTimeOfDay(12);
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  setTerrain(terrain: Terrain): void {
    this.terrain?.group.removeFromParent();
    this.terrain = terrain;
    this.scene.add(terrain.group);
    this._syncMapVisibility();
  }

  private _syncMapVisibility() {
    const active = this.maps.active?.map;
    const showBase = !active || active.chunks?.loaded === 0;
    if (active) 
      active.group.visible = !showBase;
    if (this.terrain) 
      this.terrain.group.visible = showBase;

    this._ground.visible = this._grid.visible = showBase && !this.terrain;
  }

  groundZ(x?: number, y?: number, z?: number): number {
    const lp = this.rt.local;
    const px = x ?? lp?._pos.x ?? 0;
    const py = y ?? lp?._pos.y ?? 0;
    const surface = this.currentMap?.ground(px, py, z ?? lp?._pos.z ?? 50);
    
    if (surface !== undefined) 
      return surface;
    if (this.terrain) 
      return this.terrain.ground(px, py);

    if (!lp) 
      return 0;

    const v = lp.vehicle;
    return v ? v._pos.z - 0.6 : lp._pos.z - 1;
  }

  resize(): void {
    const w = this.width;
    const h = this.height;
    this.renderer.setSize(w, h, false);
    this._labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setTimeOfDay(hour: number): void {
    const day = Math.max(0, Math.sin(((hour - 6) / 24) * Math.PI * 2));
    const night = new THREE.Color(0x0b1220);
    const noon = new THREE.Color(0x8fb3d4);
    this.scene.background = night.clone().lerp(noon, Math.min(1, day * 1.5 + 0.1));
    
    this._hemi.intensity = 0.35 + day * 0.9;
    
    this._sun.intensity = 0.2 + day * 1.3;
  }

  addEntity(e: ClientEntity): void {
    if (this._views.has(e) || e.type === 'blip' || e.type === 'colshape' || e.type === 'dummy') 
      return;

    const view = this._build(e);
    this._views.set(e, view);
    this.scene.add(view.obj);

    view.obj.position.set(e._pos.x, e._pos.y, e._pos.z);
    this.updateEntity(e);
  }

  removeEntity(e: ClientEntity): void {
    const v = this._views.get(e);
    if (!v) 
      return;

    this._views.delete(e);
    
    if (v.label) {
      v.label.element.remove();
      v.label.removeFromParent();
    }
    
    v.obj.removeFromParent();
    v.obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });

    for (const m of v.materials) {
      m.dispose();
    }
  }

  updateEntity(e: ClientEntity): void {
    const v = this._views.get(e);

    if (!v) 
      return;

    const p = e.props;
    const alpha = Math.max(0, Math.min(1, e._alpha / 255));

    if (e instanceof ClientVehicle) {
      const rgb = p.colorRGB as number[][] | null | undefined;
      const css = rgb ? rgbCss(rgb[0]) : vehicleColor(((p.color as number[]) ?? [0])[0] ?? 0);

      (v.materials[0] as THREE.MeshLambertMaterial).color.set(css);
      if (v.label) 
        v.label.element.textContent = `${e.modelName} | ${p.numberPlate ?? ''}`;

    } else if (e instanceof ClientPlayer) {
      if (v.label) {
        v.label.element.textContent = `${e.name} [${e.remoteId}]`;
        v.label.element.classList.toggle('dead', !!p.dead);
      }

      v.obj.visible = !e.vehicle;
    } else if (e.type === 'marker' || e.type === 'checkpoint') {
      const c = (p.color as number[]) ?? [255, 255, 255, 160];
      const m = v.materials[0] as THREE.MeshBasicMaterial;

      m.color.set(rgbCss(c));
      m.opacity = Math.min(0.85, ((c[3] ?? 160) / 255) * 0.9);
      v.obj.visible = p.visible !== false;

      const s = e.type === 'marker' ? Number(p.scale ?? 1) : Number(p.radius ?? 1) * 2;
      v.obj.scale.set(s, s, e.type === 'marker' ? Math.max(0.2, s * 0.5) : 1);
    } else if (e.type === 'textlabel') {
      if (v.label) {
        v.label.element.textContent = String(p.text ?? '');
        v.label.element.style.color = rgbCss(p.color as number[]);
      }

      v.labelDistance = Number(p.drawDistance ?? 20) || 20;
    }

    for (const m of v.materials) {
      if (e.type === 'marker' || e.type === 'checkpoint') continue;
      m.transparent = alpha < 1;
      m.opacity = alpha;
    }

    if (!v.smooth) 
      this._place(e, v);
  }

  setDebugColshapes(shapes: DebugColshape[]): void {
    for (const d of this._debugShapes) {
      d.obj.removeFromParent();
      d.obj.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }

    this._debugShapes = [];

    const mat = new THREE.MeshBasicMaterial({ color: 0x44ff99, wireframe: true, transparent: true, opacity: 0.35 });
    
    for (const shape of shapes) {
      const s = shape.shape;
      let obj: THREE.Object3D;
      let infinite = false;
      switch (s.kind) {
        case 'sphere':
          obj = new THREE.Mesh(new THREE.SphereGeometry(s.radius, 16, 10), mat);
          obj.position.set(s.center[0], s.center[1], s.center[2]);
          break;
        case 'circle':
          obj = new THREE.Mesh(new THREE.CylinderGeometry(s.radius, s.radius, 20, 24, 1, true), mat);
          obj.rotation.x = Math.PI / 2;
          obj.position.set(s.center[0], s.center[1], 0);
          infinite = true;
          break;
        case 'tube':
          obj = new THREE.Mesh(new THREE.CylinderGeometry(s.radius, s.radius, s.height, 24, 1, true), mat);
          obj.rotation.x = Math.PI / 2;
          obj.position.set(s.center[0], s.center[1], s.center[2] + s.height / 2);
          break;
        case 'rectangle':
          obj = new THREE.Mesh(new THREE.BoxGeometry(s.width, s.height, 20), mat);
          obj.position.set(s.center[0], s.center[1], 0);
          infinite = true;
          break;
        case 'cuboid':
          obj = new THREE.Mesh(new THREE.BoxGeometry(s.width, s.depth, s.height), mat);
          obj.position.set(s.center[0], s.center[1], s.center[2]);
          break;
      }

      this._debugGroup.add(obj);
      this._debugShapes.push({ shape, obj, infinite });
    }
  }

  frame(dt: number): void {
    const k = 1 - Math.exp(-dt * 12);
    const camPos = this.camera.position;

    for (const [e, v] of this._views) {
      if (v.smooth) {
        const target = new THREE.Vector3(e._pos.x, e._pos.y, e._pos.z);
        if (v.obj.position.distanceToSquared(target) > 50 * 50) v.obj.position.copy(target);
        else v.obj.position.lerp(target, k);
        let dh = e._heading * DEG - v.obj.rotation.z;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        v.obj.rotation.z += dh * k;
      } else {
        this._place(e, v);
      }
      if (e instanceof ClientPlayer) v.obj.visible = !e.vehicle;
      if (v.label) {
        const d = v.obj.position.distanceTo(camPos);
        const hide = d > v.labelDistance || (e instanceof ClientPlayer && (!this.rt.nametagsEnabled || !!e.vehicle));
        v.label.visible = !hide && v.obj.visible !== false;
        v.label.element.style.display = v.label.visible ? '' : 'none';
      }
    }

    const lp = this.rt.local;
    if (lp) {
      this.maps.update(lp._pos.x, lp._pos.y);
      this._syncMapVisibility();
      const gz = this.currentMap ? 0 : this.groundZ();
      this._grid.position.set(Math.round(lp._pos.x / 5) * 5, Math.round(lp._pos.y / 5) * 5, gz + 0.01);
      this._ground.position.set(lp._pos.x, lp._pos.y, gz - 0.02);
      this._sun.position.set(lp._pos.x + 30, lp._pos.y - 40, lp._pos.z + 80);
      this._sun.target.position.set(lp._pos.x, lp._pos.y, lp._pos.z);
      const dim = lp._dimension;
      for (const d of this._debugShapes) {
        d.obj.visible = this.debugVisible && (d.shape.dimension === dim || d.shape.dimension === 4294967295);
        if (d.infinite) d.obj.position.z = gz + 5;
      }
    }

    if (this.thumbs.settings.enabled) {
      this.thumbs.update((function* (views) {
        for (const [e, v] of views) yield [e, v.obj] as [ClientEntity, THREE.Object3D];
      })(this._views));
    }

    this.renderer.render(this.scene, this.camera);
    this._labels.render(this.scene, this.camera);
  }

  project(p: { x: number; y: number; z: number }): { x: number; y: number } | null {
    const v = new THREE.Vector3(p.x, p.y, p.z);
    const camSpace = v.clone().applyMatrix4(this.camera.matrixWorldInverse);

    if (camSpace.z > 0) 
      return null;

    v.project(this.camera);
    if (Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) 
      return null;

    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }

  viewPosition(e: ClientEntity): THREE.Vector3 | null {
    return this._views.get(e)?.obj.position ?? null;
  }

  private _place(e: ClientEntity, v: View): void {
    v.obj.position.set(e._pos.x, e._pos.y, e._pos.z);
    v.obj.rotation.z = e._heading * DEG;
  }

  private _makeLabel(text: string, cls: string, z: number): CSS2DObject {
    const el = document.createElement('div');
    el.className = `world-label ${cls}`;
    el.textContent = text;

    const label = new CSS2DObject(el);
    label.position.set(0, 0, z);

    return label;
  }

  private _build(e: ClientEntity): View {
    const group = new THREE.Group();
    const materials: THREE.Material[] = [];
    const isLocal = e === this.rt.local;
    const smooth = !isLocal && !e.isLocalOnly && (e.type === 'player' || e.type === 'vehicle' || e.type === 'ped');
    let label: CSS2DObject | undefined;
    let labelDistance = 60;

    const lambert = (color: THREE.ColorRepresentation) => {
      const m = new THREE.MeshLambertMaterial({ color });
      materials.push(m);
      return m;
    };

    switch (e.type) {
      case 'player':
      case 'ped': {
        const color = e.type === 'ped' ? 0x9a9a9a : isLocal ? 0x3d8bfd : 0xf0883e;
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.1, 4, 10), lambert(color));
        body.rotation.x = Math.PI / 2; 
        const nose = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.3, 0.12), lambert(0x222222));
        nose.position.set(0, 0.35, 0.45);
        group.add(body, nose);
        if (!isLocal) {
          label = this._makeLabel(
            e instanceof ClientPlayer ? e.name : e.modelName,
            e.type === 'ped' ? 'ped' : 'player',
            1.25,
          );
          labelDistance = 80;
        }
        break;
      }

      case 'vehicle': {
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 4.5, 0.9), lambert(0x888888));
        body.position.z = -0.1;
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.0, 0.6), lambert(0x1d2733));
        cabin.position.set(0, -0.2, 0.6);
        const lights = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.18), lambert(0xfff3c4));
        lights.position.set(0, 2.25, 0);
        group.add(body, cabin, lights);
        label = this._makeLabel('', 'vehicle', 1.4);
        labelDistance = 40;
        break;
      }
      case 'object': {
        group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lambert(0xb0a58f)));
        label = this._makeLabel(e.modelName, 'object', 0.9);
        labelDistance = 25;
        break;
      }
      
      case 'marker': {
        const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
        materials.push(m);
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 32, 1, true), m);
        cyl.rotation.x = Math.PI / 2;
        cyl.position.z = 0.5;
        group.add(cyl);
        break;
      }

      case 'checkpoint': {
        const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
        materials.push(m);
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 4, 32, 1, true), m);
        cyl.rotation.x = Math.PI / 2;
        cyl.position.z = 1;
        group.add(cyl);
        break;
      }

      case 'textlabel': {
        label = this._makeLabel('', 'text-label', 0);
        labelDistance = 20;
        break;
      }

      default:
        break;
    }

    if (label) group.add(label);
    return { obj: group, label, labelDistance, smooth, materials };
  }
}
