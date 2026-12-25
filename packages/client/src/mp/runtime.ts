import { GtaVMap } from '../world/maps/gtavmap';
import { Terrain } from '../world/terrain';
import {
  Vector3,
  decodeArgs,
  decodeValue,
  encodeArgs,
  isPointInShape,
  type ColshapeShape,
  type DebugColshape,
  type EntitySnapshot,
  type EntityType,
  type S2C,
  type WorldState,
} from '@shadow-rage/shared';
import { Devlog } from '../core/devlog';
import { Net } from '../core/net';
import type { Devtools } from '../devtools/panel';
import { Chat } from '../ui/chat';
import { Draw2D } from '../ui/hud';
import { Notifications } from '../ui/notifications';
import { Controller } from '../world/controller';
import { Minimap } from '../world/minimap';
import { Scene } from '../world/scene';
import { buildMp } from './api';
import { BrowserManager } from './browsers';
import { ClientEntity, ClientGeneric, ClientPlayer, ClientPool, ClientVehicle } from './entities';
import { ClientEvents } from './events';
import { Input, VK_LBUTTON, VK_RBUTTON } from './keys';

import { ShadowRageClientLoader } from './loader';

export interface RuntimeElements {
  scene: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  labels: HTMLElement;
  browsers: HTMLElement;
  hud: HTMLElement;
}

export interface RuntimeHooks {
  onDisconnect: (kicked: string | null) => void;
}

const STREAM_EVENT_TYPES = new Set<EntityType>(
  ['player',
    'vehicle',
    'object',
    'ped'
  ]);

const KEY_T = 84;
const KEY_F = 70;
const KEY_F8 = 119;

function shouldPreventDefault(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) 
    return false;

  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) 
    return false;

  const k = e.keyCode;
  return k === 9 
        || k === 32 
        || (k >= 37 && k <= 40) 
        || (k >= 112 && k <= 115) 
        || (k >= 117 && k <= 121);
}

export class Runtime {
  readonly devlog = new Devlog();

  readonly players = new ClientPool<ClientPlayer>('player');
  readonly vehicles = new ClientPool<ClientVehicle>('vehicle');
  readonly objects = new ClientPool<ClientGeneric>('object');
  readonly peds = new ClientPool<ClientGeneric>('ped');
  readonly markers = new ClientPool<ClientGeneric>('marker');
  readonly blips = new ClientPool<ClientGeneric>('blip');
  readonly labels = new ClientPool<ClientGeneric>('textlabel');
  readonly checkpoints = new ClientPool<ClientGeneric>('checkpoint');
  readonly colshapes = new ClientPool<ClientGeneric>('colshape');
  readonly dummies = new ClientPool<ClientGeneric>('dummy');

  readonly ownVars = new Map<string, unknown>();
  readonly nativeOverrides = new Map<string, (...args: any[]) => unknown>();

  readonly net: Net;
  readonly events: ClientEvents;
  readonly input: Input;
  readonly scene: Scene;
  readonly draw2d: Draw2D;
  readonly notifications: Notifications;
  readonly minimap: Minimap;
  readonly chat: Chat;
  readonly browsers: BrowserManager;
  readonly controller: Controller;
  readonly mp: any;
  devtools: Devtools | null = null;

  local: ClientPlayer | null = null;
  worldState: WorldState = { hour: 12, minute: 0, second: 0, weather: 'CLEAR' };
  serverName = '';
  scriptsLoaded = false;
  cursorVisible = false;
  cursorFreeze = false;
  hudVisible = true;
  nametagsEnabled = true;
  lastDt = 0;
  debugColshapes: DebugColshape[] = [];

  private _frameEnd: Array<() => void> = [];
  private _localSeq = 0x10000;
  private _clientColshapes = new Map<ClientGeneric, { shape: ColshapeShape; inside: boolean }>();
  private _lastTime = performance.now();
  private _kicked: string | null = null;

  constructor(
    els: RuntimeElements,
    readonly playerName: string,
    private hooks: RuntimeHooks,
  ) {
    this.events = new ClientEvents(this);
    this.input = new Input(this);
    this.scene = new Scene(this, els.scene, els.labels);
    this.draw2d = new Draw2D(els.overlay, (p) => this.scene.project(p));
    this.notifications = new Notifications(els.hud);
    this.minimap = new Minimap(this, els.hud);
    this.chat = new Chat(this, els.hud);
    this.browsers = new BrowserManager(this, els.browsers);
    this.controller = new Controller(this, els.scene);

    void this.scene.maps.registerAsync(GtaVMap.loadDefinitionAsync());
    
    void Terrain.load()
      .then((t) => {
        if (!t) return;
        this.scene.setTerrain(t);
        this.devlog.issue('info', `Map terrain loaded (${t.meta.cols}x${t.meta.rows} @ ${t.meta.cell} m)`);
      })
      .catch((e) => this.devlog.issue('warn', `Map terrain failed to load: ${String(e)}`));

    this.mp = buildMp(this);
    (window as any).mp = this.mp;

    this.net = new Net(() =>
      this.hooks.onDisconnect(this._kicked));
    this.net.onMessage((m) => this._handle(m));

    const q = new URLSearchParams(location.search);
    this.net.send({
      t: 'hello',
      name: playerName,
      serial: q.get('serial') ?? undefined,
      ip: q.get('ip') ?? undefined,
      rgscId: q.get('rgscId') ?? undefined,
    });

    this._installInput(els.scene);
    requestAnimationFrame(this._frame);
  }

  onFrameEnd(fn: () => void): void {
    this._frameEnd.push(fn);
  }

  poolOf(type: string): ClientPool<ClientEntity> | undefined {
    switch (type) {
      case 'player':
        return this.players as ClientPool<ClientEntity>;
      case 'vehicle':
        return this.vehicles as ClientPool<ClientEntity>;
      case 'object':
        return this.objects as ClientPool<ClientEntity>;
      case 'ped':
        return this.peds as ClientPool<ClientEntity>;
      case 'marker':
        return this.markers as ClientPool<ClientEntity>;
      case 'blip':
        return this.blips as ClientPool<ClientEntity>;
      case 'textlabel':
        return this.labels as ClientPool<ClientEntity>;
      case 'checkpoint':
        return this.checkpoints as ClientPool<ClientEntity>;
      case 'colshape':
        return this.colshapes as ClientPool<ClientEntity>;
      case 'dummy':
        return this.dummies as ClientPool<ClientEntity>;
      default:
        return undefined;
    }
  }

  private _refOf = (v: any): [string, number] | null =>
    v instanceof ClientEntity && !v.isLocalOnly && !v.destroyed ? [v.type, v.remoteId] : null;

  encode(args: unknown[], ctx: string): unknown[] {
    return encodeArgs(args, this._refOf, (m) => this.devlog.issue('warn', `${ctx}: ${m}`));
  }

  private _resolveRef = (type: string, id: number): unknown => {
    const e = this.poolOf(type)?.atRemoteId(id);
    if (!e) {
      this.devlog.issue(
        'warn',
        `Received a reference to ${type}#${id}, which this client doesn't have (destroyed?) — it arrives as null.`,
      );
      return null;
    }
    return e;
  };

  decode(args: unknown[]): unknown[] {
    return decodeArgs(args ?? [], this._resolveRef);
  }

  decodeOne(v: unknown): unknown {
    return decodeValue(v, this._resolveRef);
  }

  invoke(ctx: string, fn: (...a: any[]) => unknown, args: unknown[]): unknown {
    try {
      const r = fn(...args);

      if (r && typeof (r as Promise<unknown>).then === 'function') {
        (r as Promise<unknown>).catch((e) => this.reportError(ctx, e));
      }

      return r;
    } catch (e) {
      this.reportError(ctx, e);
      return undefined;
    }
  }

  reportError(ctx: string, e: unknown): void {
    let msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    if (/is not a function|Cannot read propert/i.test(msg)) {
      msg += ' - if this works in RAGE, it may be an API Shadow Rage does not emulate yet :(';
    }

    this.devlog.issue('error', `Error in ${ctx}: ${msg}`);
    console.error(e);
  }

  movementAllowed(): boolean {
    return this.gameInputAllowed() && !!this.local && !this.local.props.dead;
  }

  gameInputAllowed(): boolean {
    if (this.chat.isTyping)
      return false;
    if (this.cursorVisible && this.cursorFreeze)
      return false;

    const a = document.activeElement;
    if (a && a.closest('#devtools'))
      return false;

    return true;
  }

  setCursor(freeze: boolean, visible: boolean): void {
    this.cursorVisible = !!visible;
    this.cursorFreeze = !!freeze;

    document.body.classList.toggle('cursor-visible', this.cursorVisible);
    if (this.cursorVisible)
      this.controller.releasePointer();

    this.browsers.setCursor(this.cursorVisible);
  }

  entityMovedLocally(e: ClientEntity): void {
    if (e === this.local)
      this.controller.resetMotion();
  }

  localDied(reason: number, killer: ClientPlayer | null): void {
    const lp = this.local;
    if (!lp || lp.props.dead)
      return;

    lp.props.dead = true;
    lp.props.health = 0;
    this.scene.updateEntity(lp);
    this.devlog.event('local', 'playerDeath', [reason]);

    if (this.scriptsLoaded)
      this.events._dispatch('playerDeath', [lp, reason, killer ?? undefined]);

    this.net.send({ t: 'death', reason, killerId: killer ? killer.remoteId : null });
  }

  private _makeEntity(
    type: EntityType,
    id: number,
    remoteId: number,
    data: Record<string, unknown>,
    localOnly: boolean,
  ): ClientEntity {
    if (type === 'player')
      return new ClientPlayer(this, type, id, remoteId, data, localOnly);
    if (type === 'vehicle')
      return new ClientVehicle(this, type, id, remoteId, data, localOnly);

    return new ClientGeneric(this, type, id, remoteId, data, localOnly);
  }

  private _createFromSnapshot(snap: EntitySnapshot): void {
    const pool = this.poolOf(snap.type);
    if (!pool)
      return;

    const existing = pool.atRemoteId(snap.id);
    if (existing)
      this.removeEntity(existing, 'streamOut');

    const e = this._makeEntity(snap.type, snap.id, snap.id, snap.data, false);
    for (const [k, v] of Object.entries(snap.vars ?? {})) {
      e.vars.set(k, this.decodeOne(v));
    }

    e.streamedIn = snap.streamed !== false;
    pool._add(e);

    if (e.streamedIn) 
      this._streamIn(e);
  }

  private _streamIn(e: ClientEntity): void {
    e.streamedIn = true;
    this.scene.addEntity(e);
    if (this.scriptsLoaded && STREAM_EVENT_TYPES.has(e.type)) 
      this.events._dispatch('entityStreamIn', [e]);
  }

  private _streamOut(e: ClientEntity): void {
    e.streamedIn = false;
    if (this.scriptsLoaded && STREAM_EVENT_TYPES.has(e.type)) 
      this.events._dispatch('entityStreamOut', [e]);
    this.scene.removeEntity(e);
  }

  createLocal(type: EntityType, data: Record<string, unknown>): any {
    const pool = this.poolOf(type)!;
    const e = this._makeEntity(type, this._localSeq++, 65535, data, true);
    pool._add(e);
    this.scene.addEntity(e);
    return e;
  }

  createLocalColshape(shape: ColshapeShape, dimension: number): ClientGeneric {
    const e = this.createLocal('colshape', { dimension, shapeType: shape.kind }) as ClientGeneric;
    this._clientColshapes.set(e, { shape, inside: false });
    (e as any).isPointWithin = (p: { x: number; y: number; z: number }) => isPointInShape(shape, p);
    return e;
  }

  removeEntity(e: ClientEntity, reason: 'destroyed' | 'streamOut' | 'quit'): void {
    const pool = this.poolOf(e.type);
    if (!pool) 
      return;

    if (this.scriptsLoaded) {
      if (e.streamedIn && STREAM_EVENT_TYPES.has(e.type)) 
        this.events._dispatch('entityStreamOut', [e]);
      if (e.type === 'player' && reason === 'quit') 
        this.events._dispatch('playerQuit', [e]);
    }

    e.destroyed = true;
    pool._delete(e);
    this.scene.removeEntity(e);
    if (e instanceof ClientGeneric) 
      this._clientColshapes.delete(e);

    const lp = this.local;
    if (lp && e.type === 'vehicle' && lp.props.vehicleId === e.remoteId && !e.isLocalOnly) {
      lp.props.vehicleId = null;
      lp.props.seat = -1;
    }
  }

  private _checkClientColshapes(): void {
    const lp = this.local;
    if (!lp || !this.scriptsLoaded) 
      return;

    for (const [e, st] of this._clientColshapes) {
      const inside = e._dimension === lp._dimension && isPointInShape(st.shape, lp._pos);
      if (inside !== st.inside) {
        st.inside = inside;
        this.events._dispatch(inside ? 'playerEnterColshape' : 'playerExitColshape', [e]);
      }
    }
  }

  private _handle(msg: S2C): void {
    switch (msg.t) {
      case 'welcome':
        void this.onWelcome(msg);
        return;

      case 'event': {
        const args = this.decode(msg.args);
        this.devlog.event('S -> C', msg.name, args);

        if (!this.scriptsLoaded) {
          this.devlog.issue('warn', `Server event "${msg.name}" arrived before client scripts loaded. drop it.`);
          return;
        }

        if (this.events._dispatch(msg.name, args) === 0) {
          this.devlog.issue('warn', `Server called client event "${msg.name}" but no client handler is registered`);
        }

        return;
      }

      case 'procResult':
        this.events.resolveProc(msg.id, msg.ok, this.decodeOne(msg.value), msg.error);
        return;

      case 'cproc':
        void this.events.runProcAsync(msg.id, msg.name, this.decode(msg.args));
        return;

      case 'create':
        this._createFromSnapshot(msg.ent);
        return;

      case 'update': {
        const e = this.poolOf(msg.type)?.atRemoteId(msg.id);
        if (!e) 
          return;

        e.applyData(msg.data);
        this.scene.updateEntity(e);
        const lp = this.local;

        if (lp && e.type === 'vehicle' && lp.props.vehicleId === e.remoteId && 'position' in msg.data) {
          this.controller.resetMotion();
        }
        return;
      }

      case 'destroy': {
        const e = this.poolOf(msg.type)?.atRemoteId(msg.id);

        if (e) 
          this.removeEntity(e, msg.reason);
        return;
      }

      case 'stream': {
        const e = this.poolOf(msg.type)?.atRemoteId(msg.id);

        if (!e || e.streamedIn === msg.streamed) 
          return;
        if (msg.streamed) 
          this._streamIn(e);
        else 
          this._streamOut(e);
        return;
      }

      case 'var': {
        if (msg.own) {
          this.ownVars.set(msg.key, this.decodeOne(msg.value));
          this.devlog.event('S -> C', `setOwnVariable "${msg.key}"`, [msg.value]);
          return;
        }

        const e = this.poolOf(msg.type)?.atRemoteId(msg.id);
        if (!e) 
          return;

        const value = this.decodeOne(msg.value);
        const old = e.vars.get(msg.key);

        e.vars.set(msg.key, value);
        this.devlog.event('S -> C', `setVariable "${msg.type}#${msg.id}.${msg.key}"`, [value]);
        if (this.scriptsLoaded) 
          this.events.fireDataHandlers(e, msg.key, value, old);

        return;
      }

      case 'self': {
        const lp = this.local;
        if (!lp) 
          return;

        const prevDim = lp._dimension;
        lp.applyData(msg.data);

        this.scene.updateEntity(lp);
        if ('dimension' in msg.data && prevDim !== lp._dimension) {
          this.devlog.event('S -> C', 'dimension', [lp._dimension]);
        }

        if ('health' in msg.data && Number(msg.data.health) <= 0) 
          this.localDied(0, null);

        return;
      }

      case 'teleport': {
        const lp = this.local;
        if (!lp) 
          return;

        lp._pos = new Vector3(msg.pos);
        if (typeof msg.heading === 'number') 
          lp._heading = msg.heading;

        this.controller.resetMotion();
        return;
      }

      case 'spawned': {
        const lp = this.local;
        if (!lp) 
          return;

        lp._pos = new Vector3(msg.pos);
        lp._heading = msg.heading;
        lp.props.dead = false;
        lp.props.health = 100;
        lp.props.vehicleId = null;
        lp.props.seat = -1;

        this.controller.resetMotion();
        this.scene.updateEntity(lp);
        this.devlog.event('S -> C', 'spawn', [msg.pos]);

        if (this.scriptsLoaded) 
          this.events._dispatch('playerSpawn', [lp]);
        
        return;
      }

      case 'vehicleSeat':
        this.onVehicleSeat(msg.vehicleId, msg.seat);
        return;

      case 'chat':
        this.chat.push(msg.text);
        return;

      case 'notify':
        this.notifications.push(msg.text);
        return;

      case 'kick':
        this._kicked = msg.reason || 'no reason given';
        return;

      case 'debugColshapes':
        this.debugColshapes = msg.shapes;
        this.scene.setDebugColshapes(msg.shapes);
        return;

      case 'world':
        this.worldState = msg.world;
        this.scene.setTimeOfDay(msg.world.hour + msg.world.minute / 60);
        return;

      case 'devlog':
        this.devlog.issue(msg.level, `[server] ${msg.text}`);
        return;

      case 'reload':
        location.reload();
        return;
    }
  }

  private async onWelcome(msg: Extract<S2C, { t: 'welcome' }>): Promise<void> {
    // Dehs: [TODO] add starting map from server selection.
    this.serverName = msg.serverName;
    this.worldState = msg.world;

    this.scene.setTimeOfDay(msg.world.hour + msg.world.minute / 60);
    document.title = `${msg.name} <${msg.serverName}> | Shadow Rage`;

    const lp = new ClientPlayer(this, 'player', msg.id, msg.id, msg.self);
    this.local = lp;
    this.players._add(lp);
    this.scene.addEntity(lp);
    
    for (const [k, v] of Object.entries(msg.vars ?? {})) {
      lp.vars.set(k, this.decodeOne(v));
    }
    
    for (const [k, v] of Object.entries(msg.ownVars ?? {})) {
      this.ownVars.set(k, this.decodeOne(v));
    }
    
    this.devlog.issue('info', `Connected as ${msg.name} (id ${msg.id}). Loading ${msg.files.length} client file(s)…`);
    
    // Dehs: [TODO] while client loading a gamemode packages - fade i think. 
    await ShadowRageClientLoader.loadClientPackagesAsync(this, msg.files);

    this.scriptsLoaded = true;
    this.devlog.event('local', 'guiReady', []);
    this.events._dispatch('guiReady', []);
    this.devlog.event('local', 'playerReady', []);
    this.events._dispatch('playerReady', []);
    this.net.send({ t: 'ready' });
  }

  private onVehicleSeat(vehicleId: number | null, seat: number): void {
    const lp = this.local;
    if (!lp) 
      return;

    const prev = lp.vehicle;
    const prevSeat = lp.clientSeat;

    lp.props.vehicleId = vehicleId;
    lp.props.seat = seat;
    this.controller.resetMotion();

    if (vehicleId !== null) {
      const v = lp.vehicle;
      if (v) {
        lp._pos = v._pos.clone();
        this.devlog.event('local', 'playerEnterVehicle', [`vehicle#${v.remoteId}`, seat - 1]);

        if (this.scriptsLoaded) 
          this.events._dispatch('playerEnterVehicle', [v, seat - 1]);
      }
    } else if (prev) {
      const h = (prev._heading * Math.PI) / 180;
      lp._pos = new Vector3(prev._pos.x - Math.cos(h) * 2.2, prev._pos.y - Math.sin(h) * 2.2, prev._pos.z + 0.4);

      this.devlog.event('local', 'playerLeaveVehicle', [`vehicle#${prev.remoteId}`, prevSeat]);

      if (this.scriptsLoaded) 
        this.events._dispatch('playerLeaveVehicle', [prev, prevSeat]);
    }

    this.scene.updateEntity(lp);
  }

  handleKeyDown(keyCode: number, repeat: boolean, fromCef: boolean): boolean {
    this.input.press(keyCode, repeat);

    if (repeat || fromCef || this.chat.isTyping) 
      return false;

    if (keyCode === KEY_T && !this.cursorVisible) {
      this.chat.open();
      return true;
    }

    if (keyCode === KEY_F && this.movementAllowed() && !this.cursorVisible) {
      this.controller.toggleVehicle();
    }
    return false;
  }

  private _isIndevtools(t: EventTarget | null): boolean {
    return t instanceof Element && !!t.closest('#devtools');
  }

  private _installInput(canvas: HTMLCanvasElement): void {
    window.addEventListener('keydown', (e) => {
      if (e.keyCode === KEY_F8) {
        e.preventDefault();
        this.devtools?.toggle();
        return;
      }

      if (this._isIndevtools(e.target)) 
        return;

      const consumed = this.handleKeyDown(e.keyCode, e.repeat, false);
      if (consumed || shouldPreventDefault(e)) 
        e.preventDefault();
    });

    window.addEventListener('keyup', (e) => {
      if (this._isIndevtools(e.target)) 
        return;

      this.input.release(e.keyCode);
    });

    window.addEventListener('blur', () => this.input.releaseAll());

    const button = (b: number) => 
      (b === 2 ? VK_RBUTTON : b === 0 ? VK_LBUTTON : 0x04);

    canvas.addEventListener('mousedown', (e) => {
      this.input.press(button(e.button));
      if (this.cursorVisible && this.scriptsLoaded) 
        this._fireClick(e, 'down');
    });

    window.addEventListener('mouseup', (e) => {
      if (this.input.isDown(button(e.button)) && this.cursorVisible && this.scriptsLoaded && e.target === canvas) {
        this._fireClick(e, 'up');
      }
      this.input.release(button(e.button));
    });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private _fireClick(e: MouseEvent, upOrDown: 'up' | 'down'): void {
    const leftOrRight = e.button === 2 ? 'right' : 'left';
    const rect = (e.target as HTMLElement).getBoundingClientRect();

    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const relX = x / rect.width;
    const relY = y / rect.height;

    const lp = this.local;
    const world = lp ? new Vector3(lp._pos.x, lp._pos.y, this.scene.groundZ()) : new Vector3();
    this.events._dispatch('click', [x, y, upOrDown, leftOrRight, relX, relY, world, 0]);
  }

  private _frame = (now: number): void => {
    const dt = Math.min(0.1, Math.max(0, (now - this._lastTime) / 1000));
    this._lastTime = now;
    this.lastDt = dt;

    this.draw2d.begin();
    this.controller.update(dt);

    this._checkClientColshapes();

    if (this.scriptsLoaded)
      this.events._dispatch('render', []);

    this.scene.frame(dt);
    this.minimap.draw();
    this.devtools?.frame();

    for (const fn of this._frameEnd) {
      fn();
    }

    this.input.endFrame();
    requestAnimationFrame(this._frame);
  };
}
