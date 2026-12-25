import { Vector3 } from '@shadow-rage/shared';
import * as THREE from 'three';
import { TerrainMap } from './terrainmap';
import type { ClientPlayer } from '../../mp/entities';
import type { GameMap, MapDefinition } from './gamemaps';

interface ActiveMap {
  definition: MapDefinition;
  map: GameMap;
}

export class MapManager {
  readonly available: MapDefinition[] = [];
  loading = false;
  error = '';

  private _terrain: TerrainMap | null = null;
  private readonly _grid = new THREE.GridHelper(400, 80, 0x8a9480, 0x6a7362);
  private readonly _plane = new THREE.Mesh(
    new THREE.PlaneGeometry(6000, 6000),
    new THREE.MeshLambertMaterial({ color: 0x4a5244 }),
  );

  private _active?: ActiveMap;
  private _returnPosition?: Vector3;
  private _lastUpdate?: Promise<void>;

  constructor(
    private scene: THREE.Scene,
    private getPlayer: () => ClientPlayer | null,
  ) {
    this._grid.rotation.x = Math.PI / 2;
    this.scene.add(this._plane, this._grid);
  }

  get currentMap(): GameMap | null {
    return this._active?.map ?? this._terrain;
  }

  get minimap() {
    return this._active?.map.minimap ?? this._terrain?.minimap;
  }

  get referenceZ() {
    return this.currentMap ? 0 : this.groundZ();
  }

  get active() {
    return this._active;
  }

  async loadTerrainAsync() {
    const terrain = await TerrainMap.loadAsync();
    if (!terrain) return;

    this._terrain?.dispose();
    this._terrain = terrain;
    this.scene.add(terrain.group);
    this._syncVisibility();
  }

  sampleGround(x: number, y: number, z: number) {
    return {
      surface: this._active?.map.ground(x, y, z),
      fallback: this._terrain?.ground(x, y),
    };
  }

  groundZ(x?: number, y?: number, z?: number): number {
    const player = this.getPlayer();
    const { surface, fallback } = this.sampleGround(
      x ?? player?._pos.x ?? 0,
      y ?? player?._pos.y ?? 0,
      z ?? player?._pos.z ?? 50,
    );
    if (surface !== undefined) 
      return surface;
    if (fallback !== undefined) 
      return fallback;
    if (!player) return 0;

    const vehicle = player.vehicle;
    return vehicle ? vehicle._pos.z - 0.6 : player._pos.z - 1;
  }

  async registerAsync(source: Promise<MapDefinition | undefined>) {
    try {
      const definition = await source;
      if (!definition) return;
      if (definition.id === 'default' || this.available.some(map => map.id === definition.id))
        throw Error('Duplicate map: ' + definition.id);

      this.available.push(definition);
    } catch (error) {
      this.error = String(error);
    }
  }

  async switchAsync(id: string, destination?: Vector3) {
    if (this.loading) 
      return;
    if (id === 'default') 
      return this.leave();

    const definition = this.available.find(map => map.id === id);
    if (!definition) {
      this.error = 'Unknown map: ' + id;
      return;
    }

    const player = this.getPlayer();
    if (!player || player.vehicle) return;

    this.loading = true;
    this.error = '';
    let next: GameMap | undefined;

    try {
      const target = destination ?? player._pos;
      next = this._active?.definition.id === definition.id ? this._active.map : definition.create();
      await next.updateAsync?.(target.x, target.y);

      if (player !== this.getPlayer() || player.vehicle) throw Error('Enter the map on foot');

      if (next !== this._active?.map) {
        this._returnPosition ??= new Vector3(player._pos.x, player._pos.y, player._pos.z);
        this._detach();
        this.scene.add(next.group);
        this._active = { definition, map: next };
      }

      if (destination) player.position = new Vector3(destination.x, destination.y, destination.z);
    } catch (error) {
      if (next && next === this._active?.map) {
        this._detach();
        this._returnPosition = undefined;
      } else {
        next?.dispose?.();
      }
      this.error = String(error);
    } finally {
      this.loading = false;
      this._syncVisibility();
    }
  }

  update(x: number, y: number) {
    this._updateChunks(x, y);
    this._syncVisibility();
    if (!this._grid.visible) 
      return;

    const z = this.referenceZ;
    this._grid.position.set(Math.round(x / 5) * 5, Math.round(y / 5) * 5, z + 0.01);
    this._plane.position.set(x, y, z - 0.02);
  }

  private _syncVisibility() {
    const map = this._active?.map;
    const showBase = !map || map.chunks?.loaded === 0;
    if (map) map.group.visible = !showBase;
    if (this._terrain) this._terrain.group.visible = showBase;
    this._plane.visible = this._grid.visible = showBase && !this._terrain;
  }

  private _updateChunks(x: number, y: number) {
    const map = this._active?.map;
    if (this.loading || !map?.updateAsync) 
      return;

    const update = map.updateAsync(x, y);
    if (update === this._lastUpdate) 
      return;

    this._lastUpdate = update;
    void update.catch(error => {
      if (this._lastUpdate !== update || this._active?.map !== map) return;
      this.error = String(error);
      this.leave();
    });
  }

  leave(restorePosition = false) {
    if (this.loading) 
      return;
    this._detach();
    this._syncVisibility();

    const player = this.getPlayer();
    if (restorePosition && player && !player.vehicle && this._returnPosition)
      player.position = this._returnPosition;

    this._returnPosition = undefined;
  }

  private _detach() {
    const map = this._active?.map;
    this._active = undefined;
    this._lastUpdate = undefined;
    map?.group.removeFromParent();
    map?.dispose?.();
  }
}
