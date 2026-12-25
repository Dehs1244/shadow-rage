import * as THREE from 'three';
import type { Chunk, Layer, MapManifest } from './gamemaps';
import { createGtaVMaterial } from './gtavmaterial';

export class GtaVMap {
  static readonly base = '/__shadowrage/map/city/';
  readonly group = new THREE.Group();
  private _meshes = new Map<string, THREE.Mesh>();
  private _materials = new Map<string, Promise<THREE.MeshLambertMaterial>>();
  private _ray = new THREE.Raycaster();
  private _lastX = Infinity;
  private _lastY = Infinity;
  private _disposed = false;
  private _requests = new AbortController();
  private _loading = Promise.resolve();
  private _coverage: THREE.DataTexture;
  private _coverageMin = new THREE.Vector2();
  private _coverageWidth: number;
  private _layers: Layer[];
  private _url: string;
  private _sea = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000),
    new THREE.MeshLambertMaterial({ color: 0x346683 }));

  pending = 0;
  get count() {
    return this._meshes.size;
  }

  get total() {
    return this._layers.reduce((n, l) => n + l.tiles.length, 0);
  }

  constructor(private manifest: MapManifest) {
    this._layers = manifest.layers;
    this._url = GtaVMap.base + manifest.revision + '/';

    this.group.position.fromArray(manifest.origin);
    this._sea.position.z = -this.group.position.z;

    const bounds = new THREE.Box2();
    for (const layer of this._layers) {
      if (layer.kind === 'detail') {
        for (const t of layer.tiles) {
          bounds.expandByPoint(new THREE.Vector2(t.x, t.y));
        }
      }
    }

    if (bounds.isEmpty())
      bounds.expandByPoint(new THREE.Vector2());

    this._coverageMin.copy(bounds.min).subScalar(1);
    const span = bounds.getSize(new THREE.Vector2());
    const width = this._coverageWidth = 3 + Math.max(span.x, span.y);

    if (width > 4096)
      throw Error('Detail bounds too large. Increase chunk size.');

    this._coverage = new THREE.DataTexture(new Uint8Array(width * width), width, width, THREE.RedFormat);
    this.group.add(this._sea);
    this.group.updateMatrixWorld();

    this._ray.ray.direction.set(0, 0, -1);
    this._coverage.needsUpdate = true;
  }

  private async _createMaterial(meta: Layer) {
    const map = await new THREE.TextureLoader().loadAsync(this._url + meta.name + '.webp');
    const grid = new THREE.Vector4(this._coverageMin.x, this._coverageMin.y, this.manifest.size, this._coverageWidth);
    return createGtaVMaterial(meta, map, this._coverage, grid);
  }

  private async add(tile: Chunk, signal: AbortSignal) {
    const { name } = tile.layer;
    if (!this._materials.has(name))
      this._materials.set(name, this._createMaterial(tile.layer));

    const [material, data] = await Promise.all([
      this._materials.get(name)!,
      fetch(this._url + tile.id + '.bin', { signal }).then(r => {
        if (!r.ok) throw Error('Missing chunk ' + tile.id);
        return r.arrayBuffer();
      })
    ]);

    if (signal.aborted)
      return;

    if (data.byteLength !== tile.count * 72)
      throw Error('Invalid chunk ' + tile.id);

    const buffer = new THREE.InterleavedBuffer(new Float32Array(data), 6);
    const geo = new THREE.BufferGeometry();

    geo.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
    geo.setAttribute('uv', new THREE.InterleavedBufferAttribute(buffer, 2, 3));
    geo.setAttribute('tileId', new THREE.InterleavedBufferAttribute(buffer, 1, 5));
    geo.computeVertexNormals();
    geo.computeBoundingBox();

    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.userData.tile = tile;
    this._meshes.set(tile.id, mesh);
    this.group.add(mesh);
    mesh.updateMatrixWorld();
    if (tile.layer.kind === 'detail')
      this.refreshCoverage();
  }

  private refreshCoverage() {
    const data = this._coverage.image.data;
    data.fill(0);
    for (const mesh of this._meshes.values()) {
      const t: Chunk = mesh.userData.tile;
      if (t.layer.kind === 'detail') {
        data[(t.y - this._coverageMin.y) * this._coverageWidth + t.x - this._coverageMin.x] = 255;
      }
    }
    this._coverage.needsUpdate = true;
  }

  updateAsync(x: number, y: number) {
    if (this._disposed
      || Math.hypot(x - this._lastX, y - this._lastY) < 40)
      return this._loading;

    this._lastX = x;
    this._lastY = y;
    this._requests.abort();
    this._requests = new AbortController();

    const { signal } = this._requests;
    const origin = this.group.position;
    const queue: Chunk[] = [];
    const wanted = new Set<string>();
    const active = new Set<string>();

    for (const layer of this._layers) {
      for (const tile of layer.tiles) {
        const id = layer.name + '_' + tile.key;
        const distance = Math.hypot((tile.x + .5) * layer.size + origin.x - x, (tile.y + .5) * layer.size + origin.y - y);

        if (distance > layer.radius + (this._meshes.has(id) ? 64 : 0))
          continue;

        wanted.add(id);
        active.add(layer.name);
        if (!this._meshes.has(id)) {
          queue.push({ ...tile, layer, id, distance });
        }
      }
    }
    for (const [id, mesh] of this._meshes) {
      if (wanted.has(id)) 
        continue;
      
      this.group.remove(mesh);
      mesh.geometry.dispose();
      this._meshes.delete(id);
    }

    this.refreshCoverage();
    for (const name of this._materials.keys()) {
      if (!active.has(name))
        this._release(name);
    }

    queue.sort((a, b) => a.distance - b.distance);
    this.pending = queue.length;

    const workerAsync = async () => {
      while (!signal.aborted && queue.length) {
        await this.add(queue.shift()!, signal);
        if (!signal.aborted) this.pending--;
      }
    };

    this._loading = Promise.all(Array.from({ length: 4 }, workerAsync)).then(() => { }).catch(e => {
      if (!signal.aborted)
        throw e;
    });

    return this._loading;
  }

  ground(x: number, y: number, z: number) {
    this._ray.ray.origin.set(x, y, z + 0.6);
    this._ray.far = 60;
    const detailed: THREE.Mesh[] = [], coarse: THREE.Mesh[] = [];
    for (const mesh of this._meshes.values()) {
      if (mesh.userData.tile.layer.kind === 'foliage')
        continue;

      (mesh.userData.tile.layer.kind === 'background' ? coarse : detailed).push(mesh);
    }

    for (const list of [detailed, coarse]) {
      const hit = this._ray.intersectObjects(list, false).find(h => h.face && Math.abs(h.face.normal.z) > 0.55);
      if (hit) return hit.point.z;
    }

    return undefined;
  }

  private _release(name: string) {
    void this._materials.get(name)?.then(m => {
      m.map?.dispose();
      m.dispose();
    }, () => { });
    this._materials.delete(name);
  }

  dispose() {
    this._disposed = true;
    this._requests.abort();
    this.group.removeFromParent();
    for (const mesh of this._meshes.values()) {
      mesh.geometry.dispose();
    }

    this._meshes.clear();
    this.group.clear();
    for (const name of this._materials.keys()) {
      this._release(name);
    }

    this._coverage.dispose();
    this._sea.geometry.dispose();
    this._sea.material.dispose();
  }
}
