import { ENTITY_TAG, Vector3, distSq, joaatName, type EntityType, type Vec3Like } from '@shadow-rage/shared';
import type { Runtime } from './runtime';
import { ShadowRageClientEmulator } from './emulator';

import { defaultFor, ShadowNativeKKind } from './emulator';

let handleSeq = 0x1000;

export class ClientEntity {
  readonly [ENTITY_TAG] = true as const;
  readonly handle = ++handleSeq;
  readonly vars = new Map<string, unknown>();
  props: Record<string, any> = {};
  _pos = new Vector3();
  _heading = 0;
  _dimension = 0;
  _model = 0;
  _alpha = 255;
  destroyed = false;
  /** RAGE pools hold every entity; only these are streamed in (rendered, `.streamed`). */
  streamedIn = true;

  get position(): Vector3 {
    return this._pos.clone();
  }
  set position(v: Vec3Like) {
    this._pos = new Vector3(v);
    this.rt.entityMovedLocally(this);
  }

  get heading(): number {
    return this._heading;
  }
  set heading(v: number) {
    this._heading = Number(v) || 0;
    this.rt.entityMovedLocally(this);
  }

  get dimension(): number {
    return this._dimension;
  }

  get model(): number {
    return this._model;
  }
  set model(v: number) {
    this._model = Number(v) >>> 0;
    this.rt.scene.updateEntity(this);
  }

  get modelName(): string {
    const fromHost = typeof this.props.modelName === 'string' ?
      this.props.modelName : undefined;

    return joaatName(this._model) ?? fromHost ?? `0x${(this._model >>> 0).toString(16)}`;
  }

  get alpha(): number {
    return this._alpha;
  }
  set alpha(v: number) {
    this._alpha = Number(v);
    this.rt.scene.updateEntity(this);
  }

  get velocity(): Vector3 {
    return this.getVelocity();
  }

  constructor(
    readonly rt: Runtime,
    readonly type: EntityType,
    readonly id: number,
    readonly remoteId: number,
    data: Record<string, unknown>,
    readonly isLocalOnly = false,
  ) {
    this.applyData(data);
  }

  /** 
   * @internal 
  */
  applyData(data: Record<string, unknown>): void {
    for (const [k, v] of Object.entries(data)) {
      switch (k) {
        case 'position':
          this._pos = new Vector3(v as number[]);
          break;
        case 'heading':
          this._heading = Number(v) || 0;
          break;
        case 'dimension':
          this._dimension = Number(v) || 0;
          break;
        case 'model':
          this._model = Number(v) || 0;
          break;
        case 'alpha':
          this._alpha = Number(v);
          break;
        default:
          this.props[k] = v;
          break;
      }
    }
  }

  getVariable(key: string): any {
    return this.vars.get(key);
  }

  setVariable(key: string | Record<string, unknown>, value?: unknown): void {
    if (typeof key === 'object' && key) {
      for (const [k, v] of Object.entries(key)) this.vars.set(k, v);
      return;
    }
    this.vars.set(String(key), value);
  }

  hasVariable(key: string): boolean {
    return this.vars.has(key);
  }

  getCoords(_alive?: boolean): Vector3 {
    return this.position;
  }

  setCoords(x: number, y: number, z: number, ..._rest: unknown[]): void {
    this.position = new Vector3(x, y, z);
  }

  setCoordsNoOffset(x: number, y: number, z: number, ..._rest: unknown[]): void {
    this.position = new Vector3(x, y, z);
  }

  getHeading(): number {
    return this._heading;
  }

  setHeading(h: number): void {
    this.heading = h;
  }

  getRotation(_order?: number): Vector3 {
    return new Vector3(0, 0, this._heading);
  }

  setRotation(_x: number, _y: number, z: number, ..._rest: unknown[]): void {
    this.heading = z;
  }

  getModel(): number {
    return this._model;
  }

  getAlpha(): number {
    return this._alpha;
  }

  setAlpha(a: number, ..._rest: unknown[]): void {
    this.alpha = a;
  }

  freezePosition(toggle: boolean): void {
    this.props.frozen = !!toggle;
  }

  isPositionFrozen(): boolean {
    return !!this.props.frozen;
  }

  dist(p: Vec3Like): number {
    return Math.sqrt(distSq(this._pos, p));
  }

  distSquared(p: Vec3Like): number {
    return distSq(this._pos, p);
  }

  doesExist(): boolean {
    return !this.destroyed;
  }

  getTypeIndex(): number {
    if (this.type === 'player' || this.type === 'ped')
      return 1;
    if (this.type === 'vehicle')
      return 2;
    if (this.type === 'object')
      return 3;

    return 0;
  }

  getVelocity(): Vector3 {
    const v = this.props.velocity;

    return Array.isArray(v) && v.length === 3 ?
      new Vector3(v as number[]) : new Vector3();
  }

  destroy(): void {
    if (!this.isLocalOnly) {
      this.rt.devlog.issue('warn', `${this.type}.destroy() on a server-created entity does nothing on the client`);
      return;
    }
    this.rt.removeEntity(this, 'destroyed');
  }
}

const COMMON_ENTITY_STUBS = {
  setInvincible: undefined,
  setCollision: undefined,
  setVisible: undefined,
  isVisible: true,
  attachTo: undefined,
  detach: undefined,
  isAttached: false,
  setLodDist: undefined,
  setDynamic: undefined,
  placeOnGroundProperly: undefined,
  isOnScreen: true,
  hasCollidedWithAnything: false,
  setNoCollision: undefined,
  getForwardVector: () => new Vector3(0, 1, 0),
};

// ---------------------------------------------------------------------------

export class ClientPlayer extends ClientEntity {
  get name(): string {
    return String(this.props.name ?? '');
  }

  get isLocal(): boolean {
    return this === this.rt.local;
  }

  get vehicle(): ClientVehicle | null {
    const id = this.props.vehicleId;
    if (id === null || id === undefined) return null;
    return this.rt.vehicles.atRemoteId(Number(id)) as ClientVehicle | null;
  }

  /** Client seat (GTA numbering): -1 driver, 0.. passengers, -2 not in a vehicle. */
  get clientSeat(): number {
    const s = this.props.seat;
    return this.vehicle && typeof s === 'number' && s >= 0 ? s - 1 : -2;
  }

  get health(): number {
    return Number(this.props.health ?? 100);
  }

  get armour(): number {
    return Number(this.props.armour ?? 0);
  }

  /** GTA ped health: RAGE server health 100 corresponds to native 200. */
  getHealth(): number {
    return this.health + 100;
  }

  setHealth(h: number): void {
    this.props.health = Math.max(0, Number(h) - 100);
    if (this.isLocal && this.props.health <= 0) this.rt.localDied(0, null);
  }

  getMaxHealth(): number {
    return 200;
  }

  getArmour(): number {
    return this.armour;
  }

  setArmour(a: number): void {
    this.props.armour = Number(a) || 0;
  }

  isDead(): boolean {
    return !!this.props.dead;
  }

  isDeadOrDying(_p?: boolean): boolean {
    return !!this.props.dead;
  }

  isFatallyInjured(): boolean {
    return !!this.props.dead;
  }

  isInAnyVehicle(_atGetIn?: boolean): boolean {
    return !!this.vehicle;
  }

  isSittingInAnyVehicle(): boolean {
    return !!this.vehicle;
  }

  isInVehicle(vehicle: ClientEntity | number, _atGetIn?: boolean): boolean {
    const v = this.vehicle;
    if (!v) return false;
    return typeof vehicle === 'number' ? v.handle === vehicle : v === vehicle;
  }

  getVehicleIsIn(_lastVehicle?: boolean): number {
    return this.vehicle?.handle ?? 0;
  }

  getVehicleIsUsing(): number {
    return this.vehicle?.handle ?? 0;
  }

  get isTypingInTextChat(): boolean {
    return this.isLocal && this.rt.chat.isTyping;
  }

  /** Speed in m/s (GTA's GET_ENTITY_SPEED): length of the velocity. */
  getSpeed(): number {
    return this.getVelocity().length();
  }

  getOwnVariable(key: string): any {
    return this.isLocal ? this.rt.ownVars.get(key) : undefined;
  }

  getBoneCoords(_bone: number, ox = 0, oy = 0, oz = 0): Vector3 {
    return new Vector3(this._pos.x + ox, this._pos.y + oy, this._pos.z + 0.7 + oz);
  }
}

ShadowRageClientEmulator.defineNativeStubs(ClientPlayer, 'player', {
  ...COMMON_ENTITY_STUBS,
  taskRevive: undefined,
  isRunning: false,
  isSprinting: false,
  isWalking: false,
  isJumping: false,
  isShooting: false,
  isAiming: false,
  isReloading: false,
  isRagdoll: false,
  isSwimming: false,
  isClimbing: false,
  isFalling: false,
  isPlayingAnim: false,
  isUsingAnyScenario: false,
  taskPlayAnim: undefined,
  stopAnimTask: undefined,
  clearTasks: undefined,
  clearTasksImmediately: undefined,
  taskEnterVehicle: undefined,
  taskLeaveVehicle: undefined,
  giveWeapon: undefined,
  removeAllWeapons: undefined,
  getSelectedWeapon: () => 2725352035,
  setCurrentWeapon: undefined,
  setComponentVariation: undefined,
  getDrawableVariation: 0,
  getTextureVariation: 0,
  setPropIndex: undefined,
  clearProp: undefined,
  setHeadBlendData: undefined,
  setFaceFeature: undefined,
  setHeadOverlay: undefined,
  setHairColor: undefined,
  setEyeColor: undefined,
  setConfigFlag: undefined,
  getConfigFlag: false,
  setCanRagdoll: undefined,
  setEnableHandcuffs: undefined,
  setMoveRateOverride: undefined,
  resetMovementClipset: undefined,
  setMovementClipset: undefined,
});

// ---------------------------------------------------------------------------

export class ClientVehicle extends ClientEntity {
  gravity = 9.8;

  get numberPlate(): string {
    return String(this.props.numberPlate ?? '');
  }

  get locked(): boolean {
    return !!this.props.locked;
  }

  get engine(): boolean {
    return !!this.props.engine;
  }

  get rotation(): Vector3 {
    return new Vector3(0, 0, this._heading);
  }

  getNumberPlateText(): string {
    return this.numberPlate;
  }

  setNumberPlateText(text: string): void {
    this.props.numberPlate = String(text);
    this.rt.scene.updateEntity(this);
  }

  occupants(): Map<number, ClientPlayer> {
    const out = new Map<number, ClientPlayer>();
    for (const p of this.rt.players.toArray()) {
      if (p.vehicle === this) out.set(p.clientSeat, p);
    }
    return out;
  }

  getPedInSeat(seat: number, ..._rest: unknown[]): number {
    return this.occupants().get(Number(seat))?.handle ?? 0;
  }

  isSeatFree(seat: number, ..._rest: unknown[]): boolean {
    return !this.occupants().has(Number(seat));
  }

  getMaxNumberOfPassengers(): number {
    return 3;
  }

  getNumberOfPassengers(): number {
    return [...this.occupants().keys()].filter((s) => s >= 0).length;
  }

  getSpeed(): number {
    return this.getVelocity().length();
  }

  getClass(): number {
    return 0;
  }

  getEngineHealth(): number {
    return Number(this.props.engineHealth ?? 1000);
  }

  getBodyHealth(): number {
    return Number(this.props.bodyHealth ?? 1000);
  }

  getPetrolTankHealth(): number {
    return 1000;
  }

  getIsEngineRunning(): boolean {
    return this.engine;
  }

  setEngineOn(on: boolean, ..._rest: unknown[]): void {
    this.props.engine = !!on;
  }

  getDoorLockStatus(): number {
    return this.locked ? 2 : 1;
  }

  setDoorsLocked(status: number): void {
    this.props.locked = Number(status) >= 2;
  }

  isDead(): boolean {
    return !!this.props.dead;
  }

  getColours(): { colorPrimary: number; colorSecondary: number } {
    const c = (this.props.color as number[]) ?? [0, 0];
    return { colorPrimary: c[0] ?? 0, colorSecondary: c[1] ?? 0 };
  }
}

ShadowRageClientEmulator.defineNativeStubs(ClientVehicle, 'vehicle', {
  ...COMMON_ENTITY_STUBS,
  setMod: undefined,
  getMod: -1,
  setLivery: undefined,
  getLivery: 0,
  setIndicatorLights: undefined,
  setLights: undefined,
  setSiren: undefined,
  isSirenOn: false,
  setUndriveable: undefined,
  setDirtLevel: undefined,
  getDirtLevel: 0,
  setFuelLevel: undefined,
  getFuelLevel: 100,
  setForwardSpeed: undefined,
  setOnGroundProperly: true,
  getHandling: 0,
  setHandling: undefined,
  setDoorOpen: undefined,
  setDoorShut: undefined,
  getDoorAngleRatio: 0,
  setWindowTint: undefined,
  rollDownWindow: undefined,
  rollUpWindow: undefined,
  isOnAllWheels: true,
  setColours: undefined,
});

export class ClientGeneric extends ClientEntity {
  get dummyType(): number {
    return Number(this.props.dummyType ?? 0);
  }

  get visible(): boolean {
    return this.props.visible !== false;
  }
  set visible(v: boolean) {
    this.props.visible = !!v;
    this.rt.scene.updateEntity(this);
  }

  get scale(): number {
    return Number(this.props.scale ?? 1);
  }
  set scale(v: number) {
    this.props.scale = Number(v);
    this.rt.scene.updateEntity(this);
  }

  get text(): string {
    return String(this.props.text ?? '');
  }
  set text(v: string) {
    this.props.text = String(v);
    this.rt.scene.updateEntity(this);
  }

  get name(): string {
    return String(this.props.name ?? '');
  }

  getColor(): number[] {
    return [...((this.props.color as number[]) ?? [255, 255, 255, 255])];
  }

  setColor(r: number, g: number, b: number, a = 255): void {
    this.props.color = [r, g, b, a];
    this.rt.scene.updateEntity(this);
  }

  getSprite(): number {
    return Number(this.props.sprite ?? 1);
  }
  setSprite(s: number): void {
    this.props.sprite = Number(s);
  }
  getColour(): number {
    return Number(this.props.color ?? 0);
  }
  setColour(c: number): void {
    this.props.color = Number(c);
  }
  setScale(s: number): void {
    this.props.scale = Number(s);
  }
  setRoute(_enabled: boolean): void {
    this.rt.devlog.native('blip.setRoute', [_enabled], false);
  }
  setAsShortRange(v: boolean): void {
    this.props.shortRange = !!v;
  }
}

const nativeFallbacks = new Map<string,
  (this: ClientEntity, ...args: unknown[]) => unknown>();

Object.setPrototypeOf(
  ClientEntity.prototype,
  new Proxy(Object.create(Object.prototype), {
    get(target, key, receiver) {
      if (typeof key === 'symbol' || key in target)
        return Reflect.get(target, key, receiver);

      const type = (receiver as ClientEntity)?.type;
      const override = type ? (receiver as ClientEntity).rt?.nativeOverrides.get(`${type}.${key}`) : undefined;

      if (override)
        return override;

      const kind = type ? ShadowNativeKKind.entity(type, key) : undefined;

      if (kind === undefined)
        return undefined;

      const cacheKey = `${type}.${key}`;
      let fn = nativeFallbacks.get(cacheKey);

      if (!fn) {
        fn = function (this: ClientEntity, ...args: unknown[]) {
          this.rt?.devlog.native(cacheKey, args, false);
          return defaultFor(kind);
        };

        nativeFallbacks.set(cacheKey, fn);
      }
      return fn;
    },
  }),
);

ShadowRageClientEmulator.defineNativeStubs(ClientGeneric, 'entity',
  { ...COMMON_ENTITY_STUBS }
);

export class ClientPool<T extends ClientEntity> implements Iterable<T> {
  private byId = new Map<number, T>();
  private byRemote = new Map<number, T>();
  new?: (...args: any[]) => T;

  get length(): number {
    return this.byId.size;
  }

  get size(): number {
    return this.byId.size;
  }

  get streamed(): T[] {
    return this.toArray().filter((e) => e.streamedIn);
  }

  [Symbol.iterator](): Iterator<T> {
    return this.toArray()[Symbol.iterator]();
  }

  constructor(readonly type: EntityType) { }

  /** 
   * @internal 
  */
  _add(e: T): void {
    this.byId.set(e.id, e);
    if (!e.isLocalOnly) this.byRemote.set(e.remoteId, e);
  }

  /** @internal */
  _delete(e: T): void {
    if (this.byId.get(e.id) === e) this.byId.delete(e.id);
    if (!e.isLocalOnly && this.byRemote.get(e.remoteId) === e) this.byRemote.delete(e.remoteId);
  }

  at(id: number): T | null {
    return this.byId.get(Number(id)) ?? null;
  }

  atRemoteId(id: number): T | null {
    return this.byRemote.get(Number(id)) ?? null;
  }

  atHandle(handle: number): T | null {
    for (const e of this.byId.values()) if (e.handle === handle) return e;
    return null;
  }

  exists(e: T | number | null | undefined): boolean {
    if (e === null || e === undefined) return false;
    if (typeof e === 'number') return this.byId.has(e);
    return this.byId.get(e.id) === e && !e.destroyed;
  }

  toArray(): T[] {
    return [...this.byId.values()];
  }

  forEach(fn: (e: T, id: number) => void): void {
    for (const e of this.toArray()) fn(e, e.id);
  }

  forEachInStreamRange(fn: (e: T, id: number) => void): void {
    for (const e of this.streamed) {
      fn(e, e.id);
    }
  }

  forEachInDimension(dim: number, fn: (e: T) => void): void {
    for (const e of this.toArray()) {
      if (e._dimension === dim)
        fn(e);
    }
  }

  forEachInRange(pos: Vec3Like, range: number, fn: (e: T) => void): void {
    const r2 = range * range;
    for (const e of this.toArray()) {
      if (distSq(e._pos, pos) <= r2)
        fn(e);
    }
  }

  getClosest(pos: Vec3Like, limit?: number): T | T[] | null {
    const sorted = this.toArray().sort((a, b) => distSq(a._pos, pos) - distSq(b._pos, pos));
    if (limit === undefined)
      return sorted[0] ?? null;

    return sorted.slice(0, limit);
  }
}
