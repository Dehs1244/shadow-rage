import type { WebSocket } from 'ws';
import {
  ENTITY_TAG,
  GLOBAL_DIMENSION,
  Vector3,
  joaat,
  joaatName,
  isPointInShape,
  shapeCenter,
  toHash,
  type ColshapeShape,
  type EntityType,
  type Vec3Like,
} from '@shadow-rage/shared';

import { unsafeToVec } from '@shadow-rage/shared';

import { warnOnce } from './log';
import type { World } from './world';

import * as serverEmulator from "./emulator";

export abstract class Entity {
  readonly [ENTITY_TAG] = true as const;
  abstract readonly type: EntityType;
  destroyed = false;
  readonly vars = new Map<string, unknown>();
  /** Synced, type-specific properties (numberPlate, color, text, ...). @internal */
  props: Record<string, unknown> = {};
  /** @internal */ _pos: Vector3;
  /** @internal */ _heading = 0;
  /** @internal Velocity in m/s, from the owning client's sync. */ _vel = new Vector3();
  /** @internal When `_pos` was last synced (for deriving velocity). */ _syncedAt = 0;
  /** @internal */ _dimension: number;
  /** @internal */ _model: number;
  /** @internal */ _alpha = 255;
  readonly data: Record<string, any>;

  constructor(
    readonly world: World,
    readonly id: number,
    model: number,
    position: Vec3Like,
    dimension = 0,
  ) {

    this._model = model;
    this._pos = new Vector3(position);

    this._dimension = Number(dimension) || 0;

    this.data = new Proxy({} as Record<string, any>, {
      get: (_t, k) => (typeof k === 'string' ? this.vars.get(k) : undefined),

      set: (_t, k, v) => {
        if (typeof k === 'string') {
          this.setVariable(k, v);
        }

        return true;
      },

      has: (_t, k) =>
        typeof k === 'string' && this.vars.has(k),

      deleteProperty: (_t, k) => {
        if (typeof k === 'string') {
          this.setVariable(k, null);
        }

        return true;
      },

      ownKeys: () => [...this.vars.keys()],

      getOwnPropertyDescriptor: (_t, k) =>
        typeof k === 'string' && this.vars.has(k)
          ? {
            enumerable: true,
            configurable: true,
            writable: true,
            value: this.vars.get(k)
          }
          : undefined,
    });
  }

  get position(): Vector3 {
    return this._pos.clone();
  }

  set position(v: Vec3Like) {
    this._pos = new Vector3(v);

    this.world.entityChanged(this, { position: this._pos.toArray() }, { teleport: true });
    if (this instanceof Player) this.world.checkZones(this);
  }

  get velocity(): Vector3 {
    return this._vel.clone();
  }

  get heading(): number {
    return this._heading;
  }

  set heading(v: number) {
    this._heading = Number(v) || 0;
    this.world.entityChanged(this,
      {
        heading: this._heading
      },
      {
        teleport: true
      }
    );
  }

  get dimension(): number {
    return this._dimension;
  }

  set dimension(v: number) {
    const d = Number(v) >>> 0;

    if (d === this._dimension)
      return;

    this._dimension = d;
    this.world.dimensionChanged(this);
  }

  get model(): number {
    return this._model;
  }

  set model(v: number | string) {
    this._model = toHash(v);
    this.world.entityChanged(this,
      {
        model: this._model,
        modelName: joaatName(this._model) ?? null
      }
    );
  }

  get alpha(): number {
    return this._alpha;
  }

  set alpha(v: number) {
    this._alpha = Number(v) || 0;
    this.world.entityChanged(this,
      {
        alpha: this._alpha
      }
    );
  }

  setVariable(key: string | Record<string, unknown>, value?: unknown): void {
    if (typeof key === 'object' && key) {
      this.setVariables(key);
      return;
    }

    this.vars.set(String(key), value);
    this.world.varChanged(this, String(key), value);
  }

  setVariables(obj: Record<string, unknown>): void {
    for (const [k, v] of Object.entries(obj)) {
      this.setVariable(k, v);
    }
  }

  getVariable(key: string): any {
    return this.vars.get(key);
  }

  hasVariable(key: string): boolean {
    return this.vars.has(key);
  }

  dist(pos: Vec3Like): number {
    return this._pos.subtract(pos).length();
  }

  distSquared(pos: Vec3Like): number {
    const d = this._pos.subtract(pos);
    return d.x * d.x + d.y * d.y + d.z * d.z;
  }

  destroy(): void {
    this.world.destroyEntity(this);
  }

  /** 
   * @internal Dehs: data sent to clients when the entity streams in. Like i create it in tear-strike so. 
  */
  snapshotData(): Record<string, unknown> {
    return {
      position: this._pos.toArray(),
      heading: this._heading,
      model: this._model,
      modelName: joaatName(this._model) ?? null,
      dimension: this._dimension,
      alpha: this._alpha,
      ...this.props,
    };
  }

  /** 
   * @internal 
  */
  inDimensionOf(other: Entity): boolean {
    return this._dimension === other._dimension || this._dimension === GLOBAL_DIMENSION;
  }
}

// Dehs: [TODO] split that staff into separate files.
// ---------------------------------------------------------------------------

export class Player extends Entity {
  readonly type = 'player' as const;
  /** @internal */ socket: WebSocket | null = null;
  /** @internal */ ready = false;
  /** @internal */ dead = false;
  /** @internal */ readonly colshapes = new Set<Colshape>();
  /** @internal */ readonly checkpoints = new Set<Checkpoint>();
  readonly ownVars = new Map<string, unknown>();
  vehicle: Vehicle | null = null;
  seat = -1;
  serial: string;
  ip = '127.0.0.1';
  private _rgscId: string;

  constructor(world: World, id: number, name: string) {
    super(world, id, toHash('mp_m_freemode_01'), { x: 0, y: 0, z: 71 }, 0);
    this.props.name = name;
    this.props.health = 100;
    this.props.armour = 0;

    const ident = serverEmulator.playerIdentity(name);
    this.serial = ident.serial;
    this._rgscId = ident.rgscId;
  }

  get name(): string {
    return String(this.props.name);
  }
  set name(v: string) {
    this.props.name = String(v);
    this.world.entityChanged(this, { name: this.props.name });
  }

  get socialClub(): string {
    return this.name;
  }
  /** 
   * Dehs: Stable per name, like a real Social Club account. 
  */
  get rgscId(): string {
    return this._rgscId;
  }

  get ping(): number {
    return 0;
  }
  get packetLoss(): number {
    return 0;
  }
  get isAiming(): boolean {
    return false;
  }
  get weapon(): number {
    return 0;
  }
  set weapon(_v: number) {
    warnOnce('player.weapon', 'player.weapon is not emulated by Shadow Rage');
  }

  get health(): number {
    return Number(this.props.health);
  }
  set health(v: number) {
    this.props.health = Math.max(0, Number(v) || 0);
    this.world.entityChanged(this, { health: this.props.health });
  }

  get armour(): number {
    return Number(this.props.armour);
  }
  set armour(v: number) {
    this.props.armour = Math.max(0, Number(v) || 0);
    this.world.entityChanged(this, { armour: this.props.armour });
  }

  /** 
   * @internal 
  */
  setIdentity(o: { serial?: string; ip?: string; rgscId?: string }): void {
    if (o.serial) {
      this.serial = String(o.serial).slice(0, 256);
    }

    // Dehs: [TODO] ip validation.
    if (o.ip) {
      this.ip = String(o.ip).slice(0, 64);
    }

    if (o.rgscId) {
      this._rgscId = String(o.rgscId).slice(0, 32);
    }
  }

  call(eventName: string, args?: unknown[]): void {
    this.world.callClient(this, eventName, args, 'player.call');
  }

  callUnreliable(eventName: string, args?: unknown[]): void {
    this.world.callClient(this, eventName, args, 'player.callUnreliable');
  }

  callProcAsync(name: string, args: unknown[] = []): Promise<unknown> {
    return this.world.callClientProcAsync(this, name, args);
  }

  outputChatBox(text: string): void {
    this.world.send(this, { t: 'chat', text: String(text) });
  }

  notify(text: string): void {
    this.world.send(this, { t: 'notify', text: String(text) });
  }

  kick(reason = ''): void {
    this.world.kick(this, String(reason));
  }

  kickSilent(reason = ''): void {
    this.world.kick(this, String(reason));
  }

  ban(reason = ''): void {
    this.world.kick(this, `Banned: ${reason}`);
  }

  spawn(position: Vec3Like, heading?: number): void {
    this.world.spawn(this, unsafeToVec(position), heading ?? this._heading);
  }

  putIntoVehicle(vehicle: Vehicle, seat: number): void {
    this.world.putIntoVehicle(this, vehicle, Number(seat) || 0, false);
  }

  removeFromVehicle(): void {
    this.world.removeFromVehicle(this, false);
  }

  setOwnVariable(key: string, value: unknown): void {
    this.ownVars.set(key, value);
    this.world.ownVarChanged(this, key, value);
  }

  setOwnVariables(obj: Record<string, unknown>): void {
    for (const [k, v] of Object.entries(obj)) this.setOwnVariable(k, v);
  }

  getOwnVariable(key: string): any {
    return this.ownVars.get(key);
  }

  override destroy(): void {
    warnOnce('player.destroy', 'Players cannot be destroyed; use player.kick()');
  }

  override snapshotData(): Record<string, unknown> {
    return {
      ...super.snapshotData(),
      vehicleId: this.vehicle ? this.vehicle.id : null,
      seat: this.seat,
      dead: this.dead,
    };
  }
}

serverEmulator.defineEntityNoops(Player, 'player', {
  giveWeapon: undefined,
  removeWeapon: undefined,
  removeAllWeapons: undefined,
  setWeaponAmmo: undefined,
  getWeaponAmmo: 0,
  playAnimation: undefined,
  stopAnimation: undefined,
  playScenario: undefined,
  setClothes: undefined,
  getClothes: () => ({ drawable: 0, texture: 0, palette: 0 }),
  setProp: undefined,
  getProp: () => ({ drawable: -1, texture: -1 }),
  setHeadBlend: undefined,
  updateHeadBlend: undefined,
  getHeadBlend: () => ({}),
  setCustomization: undefined,
  setFaceFeature: undefined,
  getFaceFeature: 0,
  setHairColor: undefined,
  setHeadOverlay: undefined,
  getHeadOverlay: () => [0, 0, 0, 0],
  setDecoration: undefined,
  removeDecoration: undefined,
  clearDecorations: undefined,
  enableVoiceTo: undefined,
  disableVoiceTo: undefined,
  invoke: undefined,
  eval: undefined,
});

// ---------------------------------------------------------------------------

export class Vehicle extends Entity {
  readonly type = 'vehicle' as const;
  readonly occupants = new Map<number, Player>();
  private mods = new Map<number, number>();

  declare numberPlate: string;
  declare locked: boolean;
  declare engine: boolean;
  declare dead: boolean;
  declare bodyHealth: number;
  declare engineHealth: number;
  declare livery: number;

  constructor(world: World, id: number, model: number, position: Vec3Like, dimension = 0) {
    super(world, id, model, position, dimension);
    this.props.numberPlate = 'SHADOW';
    this.props.locked = false;
    this.props.engine = false;
    this.props.dead = false;
    this.props.bodyHealth = 1000;
    this.props.engineHealth = 1000;
    this.props.livery = 0;
    this.props.color = [0, 0];
    this.props.colorRGB = null;
  }

  get rotation(): Vector3 {
    return new Vector3(0, 0, this._heading);
  }
  set rotation(v: Vec3Like) {
    this.heading = unsafeToVec(v).z;
  }

  getOccupants(): Player[] {
    return [...this.occupants.values()];
  }

  getOccupant(seat: number): Player | null {
    return this.occupants.get(seat) ?? null;
  }

  setOccupant(seat: number, player: Player): void {
    this.world.putIntoVehicle(player, this, seat, false);
  }

  setColor(primary: number, secondary: number): void {
    this.props.colorRGB = null;
    this.props.color = [primary, secondary];
    this.world.entityChanged(this, { color: this.props.color, colorRGB: null });
  }

  setColorRGB(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): void {
    this.props.colorRGB = [
      [r1, g1, b1],
      [r2, g2, b2],
    ];
    this.world.entityChanged(this, { colorRGB: this.props.colorRGB });
  }

  getColor(id: number): number {
    return (this.props.color as number[])[id ? 1 : 0] ?? 0;
  }

  getColorRGB(id: number): number[] {
    const rgb = this.props.colorRGB as number[][] | null;
    return rgb ? rgb[id ? 1 : 0] : [0, 0, 0];
  }

  setMod(type: number, index: number): void {
    this.mods.set(type, index);
  }

  getMod(type: number): number {
    return this.mods.get(type) ?? -1;
  }

  repair(): void {
    this.props.dead = false;
    this.props.bodyHealth = 1000;
    this.props.engineHealth = 1000;
    this.world.entityChanged(this, { dead: false, bodyHealth: 1000, engineHealth: 1000 });
  }

  explode(): void {
    this.props.dead = true;
    this.props.engineHealth = -4000;
    this.world.entityChanged(this, { dead: true, engineHealth: -4000 });
    this.world.events.dispatch('vehicleDeath', [this, 0, undefined]);
  }

  spawn(position: Vec3Like, heading: number): void {
    this._pos = unsafeToVec(position);
    this._heading = Number(heading) || 0;
    this.props.dead = false;
    this.world.entityChanged(
      this,
      { position: this._pos.toArray(), heading: this._heading, dead: false },
      { teleport: true },
    );
  }
}

serverEmulator.defineEntitySynced(Vehicle,
  ['numberPlate',
    'locked',
    'engine',
    'dead',
    'bodyHealth',
    'engineHealth',
    'livery'
  ]);

serverEmulator.defineEntityNoops(Vehicle, 'vehicle', {
  setNeonColor: undefined,
  getNeonColor: () => [0, 0, 0],
  setPaint: undefined,
  getPaint: 0,
  setExtra: undefined,
  getExtra: false,
});

// ---------------------------------------------------------------------------

export class GameObject extends Entity {
  readonly type = 'object' as const;

  get rotation(): Vector3 {
    return new Vector3(this.props.rotation as number[]);
  }
  set rotation(v: Vec3Like) {
    this.props.rotation = unsafeToVec(v).toArray();
    this._heading = (this.props.rotation as number[])[2];
    this.world.entityChanged(this, { rotation: this.props.rotation, heading: this._heading });
  }
}

export class Dummy extends Entity {
  readonly type = 'dummy' as const;
  get dummyType(): number {
    return Number(this.props.dummyType ?? 0);
  }
}

export class Ped extends Entity {
  readonly type = 'ped' as const;
  declare controller: Player | null;
}

export class Marker extends Entity {
  readonly type = 'marker' as const;
  declare scale: number;
  declare visible: boolean;
  declare direction: number[];

  get rotation(): Vector3 {
    return new Vector3(this.props.rotation as number[]);
  }
  set rotation(v: Vec3Like) {
    this.props.rotation = unsafeToVec(v).toArray();
    this.world.entityChanged(this, { rotation: this.props.rotation });
  }

  setColor(r: number, g: number, b: number, a: number): void {
    this.props.color = [r, g, b, a];
    this.world.entityChanged(this, { color: this.props.color });
  }

  getColor(): number[] {
    return [...(this.props.color as number[])];
  }

  showFor(_p: Player): void {
    warnOnce('marker.showFor', 'marker.showFor() is not emulated (markers are visible to everyone)');
  }
  hideFor(_p: Player): void {
    warnOnce('marker.hideFor', 'marker.hideFor() is not emulated (markers are visible to everyone)');
  }
}
serverEmulator.defineEntitySynced(Marker,
  [
    'scale',
    'visible',
    'direction'
  ]
);

export class Blip extends Entity {
  readonly type = 'blip' as const;
  declare sprite: number;
  declare name: string;
  declare color: number;
  declare scale: number;
  declare shortRange: boolean;
  declare drawDistance: number;
  declare rotation: number;

  routeFor(_players: Player | Player[], _color: number, _scale: number): void {
    warnOnce('blip.routeFor', 'blip.routeFor() is not emulated by Shadow Rage');
  }
  unrouteFor(_players: Player | Player[]): void { }
}
serverEmulator.defineEntitySynced(Blip, 
  [
    'sprite', 
    'name', 
    'color', 
    'scale', 
    'shortRange', 
    'drawDistance', 
    'rotation'
  ]
);

export class Label extends Entity {
  readonly type = 'textlabel' as const;
  declare text: string;
  declare color: number[];
  declare font: number;
  declare drawDistance: number;
  declare los: boolean;
}

serverEmulator.defineEntitySynced(Label, 
  [
    'text', 
    'color', 
    'font', 
    'drawDistance',     
    'los'
  ]
);

export class Checkpoint extends Entity {
  readonly type = 'checkpoint' as const;
  declare radius: number;
  declare visible: boolean;
  declare direction: number[];

  setColor(r: number, g: number, b: number, a: number): void {
    this.props.color = [r, g, b, a];
    this.world.entityChanged(this, { color: this.props.color });
  }

  getColor(): number[] {
    return [...(this.props.color as number[])];
  }

  showFor(_p: Player): void {
    warnOnce('checkpoint.showFor', 'checkpoint.showFor() is not emulated');
  }

  hideFor(_p: Player): void {
    warnOnce('checkpoint.hideFor', 'checkpoint.hideFor() is not emulated');
  }

  contains(p: Vec3Like): boolean {
    const r = Number(this.props.radius) || 1;
    const dx = p.x - this._pos.x;
    const dy = p.y - this._pos.y;
    return dx * dx + dy * dy <= r * r && Math.abs(p.z - this._pos.z) <= Math.max(3, r);
  }
}
serverEmulator.defineEntitySynced(Checkpoint, 
  [
    'radius', 
    'visible', 
    'direction'
  ]
);

export class Colshape extends Entity {
  readonly type = 'colshape' as const;
  readonly shape: ColshapeShape;

  constructor(world: World, id: number, shape: ColshapeShape, dimension = 0) {
    super(world, id, 0, new Vector3(shapeCenter(shape)), dimension);
    this.shape = shape;
  }

  get shapeType(): string {
    return this.shape.kind;
  }

  override get position(): Vector3 {
    return this._pos.clone();
  }
  override set position(_v: Vec3Like) {
    warnOnce('colshape.position', 'Moving colshapes is not supported by Shadow Rage; recreate the colshape instead');
  }

  isPointWithin(point: Vec3Like): boolean {
    return isPointInShape(this.shape, point);
  }
}
