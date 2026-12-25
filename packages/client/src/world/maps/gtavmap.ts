import * as THREE from 'three';
import { readManifest, type Chunk, type GameMap, type Layer, type MapDefinition, type MapManifest } from './gamemaps';
import { createChunkGeometry, fetchChunkAsync, planChunks } from './gtavchunks';
import { createGtaVMaterial } from './gtavmaterial';

const UPDATE_DISTANCE = 40;
const MAX_CONCURRENT_LOADS = 4;

interface LoadedChunk {
  chunk: Chunk;
  mesh: THREE.Mesh;
}

export class GtaVMap implements GameMap {
  static readonly base = '/__shadowrage/map/city/';

  static async loadDefinitionAsync(): Promise<MapDefinition | undefined> {
    const manifest = await readManifest(GtaVMap.base);
    if (!manifest) return undefined;

    return {
      id: 'gtav',
      title: manifest.title,
      note: manifest.note,
      destinations: manifest.destinations,
      create: () => new GtaVMap(manifest),
    };
  }

  readonly group = new THREE.Group();
  private readonly _url: string;
  private readonly _loaded = new Map<string, LoadedChunk>();
  private readonly _materials = new Map<string, Promise<THREE.MeshLambertMaterial>>();
  private readonly _ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, 0, -1), 0, 60);
  private readonly _surfaces = { detail: new THREE.Group(), background: new THREE.Group() };
  private readonly _grid: THREE.Vector4;
  private readonly _coverage: THREE.DataTexture;
  private readonly _sea = new THREE.Mesh(
    new THREE.PlaneGeometry(30000, 30000),
    new THREE.MeshLambertMaterial({ color: 0x346683 }),
  );

  private _lastPosition = new THREE.Vector2(Infinity, Infinity);
  private _requests = new AbortController();
  private _loading = Promise.resolve();
  private _disposed = false;
  private _pending = 0;
  private readonly _total: number;

  get chunks() {
    return { loaded: this._loaded.size, pending: this._pending, total: this._total };
  }

  constructor(private readonly manifest: MapManifest) {
    this._url = GtaVMap.base + manifest.revision + '/';
    this._total = manifest.layers.reduce((sum, layer) => sum + layer.tiles.length, 0);
    this._grid = coverageGrid(manifest);
    const width = this._grid.w;
    this._coverage = new THREE.DataTexture(new Uint8Array(width * width), width, width, THREE.RedFormat);

    this.group.position.fromArray(manifest.origin);
    this._sea.position.z = -this.group.position.z;
    this.group.add(this._sea, this._surfaces.detail, this._surfaces.background);
    this.group.updateMatrixWorld();
  }

  updateAsync(x: number, y: number) {
    const distance = Math.hypot(x - this._lastPosition.x, y - this._lastPosition.y);
    if (this._disposed || distance < UPDATE_DISTANCE) return this._loading;

    this._lastPosition.set(x, y);
    this._requests.abort();
    this._requests = new AbortController();

    const origin = this.group.position;
    const plan = planChunks(this.manifest.layers, this._loaded, x - origin.x, y - origin.y);
    this._evict(plan.wanted, plan.activeLayers);
    this._pending = plan.queue.length;
    this._loading = this._loadQueueAsync(plan.queue, this._requests);
    return this._loading;
  }

  ground(x: number, y: number, z: number) {
    this._ray.ray.origin.set(x, y, z + 0.6);

    // Foliage is never a floor. Prefer street geometry over the coarse terrain.
    for (const surface of [this._surfaces.detail, this._surfaces.background]) {
      const hits = this._ray.intersectObjects(surface.children, false);
      const floor = hits.find(hit => hit.face && Math.abs(hit.face.normal.z) > 0.55);
      if (floor) return floor.point.z;
    }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._requests.abort();
    this.group.removeFromParent();

    for (const id of this._loaded.keys()) this._removeChunk(id);
    for (const name of this._materials.keys()) this._releaseMaterial(name);
    this._coverage.dispose();
    this._sea.geometry.dispose();
    this._sea.material.dispose();
    this.group.clear();
  }

  private async _loadQueueAsync(queue: Chunk[], requests: AbortController) {
    const { signal } = requests;
    let next = 0;
    const worker = async () => {
      while (!signal.aborted && next < queue.length) {
        await this._loadChunkAsync(queue[next++], signal);
        if (!signal.aborted) this._pending--;
      }
    };

    try {
      const workers = Math.min(MAX_CONCURRENT_LOADS, queue.length);
      await Promise.all(Array.from({ length: workers }, worker));
    } catch (error) {
      if (signal.aborted) return;
      requests.abort();
      throw error;
    }
  }

  private async _loadChunkAsync(chunk: Chunk, signal: AbortSignal) {
    const [material, data] = await Promise.all([
      this._getMaterial(chunk.layer),
      fetchChunkAsync(this._url, chunk, signal),
    ]);
    if (signal.aborted) return;

    const mesh = new THREE.Mesh(createChunkGeometry(data), material);
    const { kind, name } = chunk.layer;
    const parent = kind === 'foliage' ? this.group : this._surfaces[kind];
    mesh.name = name;
    parent.add(mesh);
    mesh.updateMatrixWorld();
    this._loaded.set(chunk.id, { chunk, mesh });
    if (kind === 'detail') this._refreshCoverage();
  }

  private _evict(wanted: Set<string>, activeLayers: Set<string>) {
    for (const id of this._loaded.keys()) {
      if (!wanted.has(id)) this._removeChunk(id);
    }
    for (const name of this._materials.keys()) {
      if (!activeLayers.has(name)) this._releaseMaterial(name);
    }
    this._refreshCoverage();
  }

  private _removeChunk(id: string) {
    const entry = this._loaded.get(id);
    if (!entry) return;
    entry.mesh.removeFromParent();
    entry.mesh.geometry.dispose();
    this._loaded.delete(id);
  }

  private _refreshCoverage() {
    const pixels = this._coverage.image.data;
    const { x, y, w: width } = this._grid;
    pixels.fill(0);
    for (const { chunk } of this._loaded.values()) {
      if (chunk.layer.kind === 'detail') pixels[(chunk.y - y) * width + chunk.x - x] = 255;
    }
    this._coverage.needsUpdate = true;
  }

  private _getMaterial(layer: Layer) {
    const cached = this._materials.get(layer.name);
    if (cached) return cached;

    const url = this._url + layer.name + '.webp';
    const material = new THREE.TextureLoader().loadAsync(url)
      .then(texture => createGtaVMaterial(layer, texture, this._coverage, this._grid));
    this._materials.set(layer.name, material);
    return material;
  }

  private _releaseMaterial(name: string) {
    const pending = this._materials.get(name);
    this._materials.delete(name);
    void pending?.then(material => {
      material.map?.dispose();
      material.dispose();
    }, () => {});
  }
}

function coverageGrid(manifest: MapManifest) {
  const bounds = new THREE.Box2();
  for (const layer of manifest.layers) {
    if (layer.kind !== 'detail') continue;
    for (const tile of layer.tiles) 
      bounds.expandByPoint(new THREE.Vector2(tile.x, tile.y));
  }

  if (bounds.isEmpty()) bounds.expandByPoint(new THREE.Vector2());

  const span = bounds.getSize(new THREE.Vector2());
  const width = Math.max(span.x, span.y) + 3;
  if (width > 4096) 
    throw Error('Detail bounds too large. Increase chunk size.');
  
  return new THREE.Vector4(bounds.min.x - 1, bounds.min.y - 1, manifest.size, width);
}
