import { Vector3 } from '@shadow-rage/shared';
import type { Scene } from 'three';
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

  private _active?: ActiveMap;
  private _returnPosition?: Vector3;
  private _lastUpdate?: Promise<void>;

  constructor(
    private scene: Scene,
    private getPlayer: () => ClientPlayer | null,
  ) {}

  get active() {
    return this._active;
  }

  async registerAsync(source: Promise<MapDefinition | undefined>) {
    try {
      const definition = await source;
      if (!definition) return;
      if (this.available.some(map => map.id === definition.id))
        throw Error('Duplicate map: ' + definition.id);

      this.available.push(definition);
    } catch (error) {
      this.error = String(error);
    }
  }

  async visitAsync(definition: MapDefinition, destination?: Vector3) {
    const player = this.getPlayer();
    if (!player || player.vehicle || this.loading) return;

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
    }
  }

  update(x: number, y: number) {
    const map = this._active?.map;
    if (this.loading || !map?.updateAsync) return;

    const update = map.updateAsync(x, y);
    if (update === this._lastUpdate) return;

    this._lastUpdate = update;
    void update.catch(error => {
      if (this._lastUpdate !== update || this._active?.map !== map) return;
      this.error = String(error);
      this.leave();
    });
  }

  leave(restorePosition = false) {
    if (this.loading) return;
    this._detach();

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
