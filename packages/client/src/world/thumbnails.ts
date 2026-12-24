import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import type { ClientEntity } from '../mp/entities';

export const DEFAULT_THUMB_TEMPLATE = 'https://cdn.gtahash.com/{kind}/thumbs/{name}.webp';
const STORAGE_KEY = 'shadowrage.thumbs';

const KINDS: Record<string, { kind: string; height: number; offsetZ: number }> = {
  ped: { 
    kind: 'peds', 
    height: 1.9, 
    offsetZ: 0 
  },
  vehicle: { 
    kind: 'vehicles', 
    height: 2.4, 
    offsetZ: 0.7 
  },
  object: { 
    kind: 'objects', 
    height: 1.4, 
    offsetZ: 0.7 
  },
};

const SHOW_DISTANCE = 60;
const HIDE_DISTANCE = 80;
const MAX_SPRITES = 80;

export interface ThumbSettings {
  enabled: boolean;
  template: string;
}

export function loadThumbSettings(): ThumbSettings {
  let saved: Partial<ThumbSettings> = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
  } catch {
    saved = {};
  }

  const s: ThumbSettings = {
    enabled: saved.enabled === true,
    template: typeof saved.template === 'string' && saved.template ? saved.template : DEFAULT_THUMB_TEMPLATE,
  };

  const q = new URLSearchParams(location.search).get('thumbs');

  if (q === '1' || q === 'true') 
    s.enabled = true;
  else if (q === '0' || q === 'false') 
    s.enabled = false;
  else if (q && q.includes('{name}')) {
    s.enabled = true;
    s.template = q;
  }

  return s;
}

function modelNameOf(e: ClientEntity): string | null {
  const n = e.modelName;
  return n && !n.startsWith('0x') ? n : null;
}

function setMeshesVisible(root: THREE.Object3D, visible: boolean): void {
  for (const child of root.children) {
    if (child instanceof CSS2DObject) continue;
    child.visible = visible;
  }
}

export function saveThumbSettings(s: ThumbSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
  }
}

interface Sprite {
  obj: CSS2DObject;
  img: HTMLImageElement;
  height: number;
  loaded: boolean;
  host: THREE.Object3D;
}

export class Thumbnails {
  private _sprites = new Map<ClientEntity, Sprite>();
  private _missing = new Set<string>();

  constructor(
    public settings: ThumbSettings,
    private camera: THREE.PerspectiveCamera,
    private viewportHeight: () => number,
  ) {}

  setEnabled(enabled: boolean, template = this.settings.template): void {
    const changedTemplate = template !== this.settings.template;

    this.settings = { enabled, template };
    saveThumbSettings(this.settings);
    
    if (!enabled || changedTemplate) 
      this.clear();
    if (changedTemplate) 
      this._missing.clear();
  }

  url(e: ClientEntity): string | null {
    const k = KINDS[e.type];
    const name = modelNameOf(e);
    if (!k || !name) 
      return null;

    return this.settings.template.replace('{kind}', k.kind).replace('{name}', encodeURIComponent(name.toLowerCase()));
  }

  update(views: Iterable<[ClientEntity, THREE.Object3D]>): void {
    if (!this.settings.enabled) return;
    const cam = this.camera.position;
    const pxPerMetre = this.viewportHeight() / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    const seen = new Set<ClientEntity>();

    for (const [e, obj] of views) {
      const k = KINDS[e.type];
      if (!k) continue;
      const d = obj.position.distanceTo(cam);
      let s = this._sprites.get(e);

      if (!s) {
        if (d > SHOW_DISTANCE || this._sprites.size >= MAX_SPRITES) 
          continue;

        s = this.create(e, obj, k.height, k.offsetZ) ?? undefined;
        if (!s) 
          continue;

      } else if (d > HIDE_DISTANCE) {
        this.remove(e);
        continue;
      }
      seen.add(e);

      const px = Math.max(8, Math.min(900, (s.height * pxPerMetre) / Math.max(d, 0.5)));
      s.img.style.height = `${px}px`;
      s.obj.visible = obj.visible !== false;
    }

    for (const e of [...this._sprites.keys()]) {
      if (!seen.has(e)) 
        this.remove(e);
    }
  }

  clear(): void {
    for (const e of [...this._sprites.keys()]) {
      this.remove(e);
    }
  }

  private create(e: ClientEntity, host: THREE.Object3D, height: number, offsetZ: number): Sprite | null {
    const url = this.url(e);
    const name = modelNameOf(e);
    if (!url || !name || this._missing.has(name)) 
      return null;

    const img = document.createElement('img');
    img.className = 'world-thumb';
    img.decoding = 'async';
    img.alt = name;
    img.draggable = false;

    const obj = new CSS2DObject(img);
    obj.position.set(0, 0, offsetZ);
    const sprite: Sprite = { obj, img, height, loaded: false, host };
    img.onload = () => {
      sprite.loaded = true;
      setMeshesVisible(host, false);
    };

    img.onerror = () => {
      this._missing.add(name);
      this.remove(e);
    };

    img.src = url;
    host.add(obj);
    this._sprites.set(e, sprite);
    return sprite;
  }

  private remove(e: ClientEntity): void {
    const s = this._sprites.get(e);
    if (!s) 
      return;

    this._sprites.delete(e);

    s.img.onload = s.img.onerror = null;
    s.img.remove();
    s.obj.removeFromParent();

    if (s.loaded) 
      setMeshesVisible(s.host, true);
  }
}
