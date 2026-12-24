import type { WebSocket } from 'ws';
import {
  GLOBAL_DIMENSION,
  Vector3,
  decodeArgs,
  encodeArgs,
  encodeValue,
  type C2S,
  type EntitySnapshot,
  type S2C,
  type Vec3,
  type WorldState,
} from '@shadow-rage/shared';
import {
  Blip,
  Checkpoint,
  Dummy,
  Colshape,
  Entity,
  GameObject,
  Label,
  Marker,
  Ped,
  Player,
  Vehicle,
} from './entities';
import { ServerEvents } from './events';
import { color, log, preview } from './log';
import { Pool, PlayerPool } from './pool';

import { isVec3 } from '@shadow-rage/shared'; 

interface ChangeOpts {
  /** Don't send the update to this player (it's the source of the change). */
  exclude?: Player;
  /** For players: the server moved them, so the client must teleport. */
  teleport?: boolean;
}

const SELF_KEYS = ['health', 'armour', 'model', 'name', 'alpha', 'dimension'];

export class World {
  readonly events = new ServerEvents();
  readonly players = new PlayerPool(this);
  readonly vehicles = new Pool<Vehicle>('vehicle');
  readonly objects = new Pool<GameObject>('object');
  readonly peds = new Pool<Ped>('ped');
  readonly markers = new Pool<Marker>('marker');
  readonly blips = new Pool<Blip>('blip');
  readonly labels = new Pool<Label>('textlabel');
  readonly checkpoints = new Pool<Checkpoint>('checkpoint');
  readonly colshapes = new Pool<Colshape>('colshape');
  readonly dummies = new Pool<Dummy>('dummy');

  readonly state: WorldState = { hour: 12, minute: 0, second: 0, weather: 'CLEAR' };

  serverName = 'Shadow Rage';

  clientFiles: () => string[] = () => [];

  private known = new Map<Player, Set<Entity>>();
  private streamedIn = new Map<Player, Set<Entity>>();

  private cprocSeq = 0;
  private cprocs = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  constructor() {
    this.events.onError = (text) => this.broadcastDevlog('error', text);
  }

  private streamablePools(): Pool<Entity>[] {
    return [
      this.players,
      this.vehicles,
      this.objects,
      this.peds,
      this.markers,
      this.blips,
      this.labels,
      this.checkpoints,
      this.dummies,
    ] as Pool<Entity>[];
  }

  poolOf(type: string): Pool<Entity> | undefined {
    switch (type) {
      case 'player':
        return this.players as Pool<Entity>;
      case 'vehicle':
        return this.vehicles as Pool<Entity>;
      case 'object':
        return this.objects as Pool<Entity>;
      case 'ped':
        return this.peds as Pool<Entity>;
      case 'marker':
        return this.markers as Pool<Entity>;
      case 'blip':
        return this.blips as Pool<Entity>;
      case 'textlabel':
        return this.labels as Pool<Entity>;
      case 'checkpoint':
        return this.checkpoints as Pool<Entity>;
      case 'colshape':
        return this.colshapes as Pool<Entity>;
      case 'dummy':
        return this.dummies as Pool<Entity>;
      default:
        return undefined;
    }
  }

  private refOf = (e: any): [string, number] | null =>
    e instanceof Entity && !e.destroyed && e.type !== 'colshape' ? [e.type, e.id] : null;

  encode(args: unknown[], ctx: string, to?: Player): unknown[] {
    return encodeArgs(args, this.refOf, (m) => this.hint(`${ctx}: ${m}`, to));
  }

  encodeOne(v: unknown, ctx: string, to?: Player): unknown {
    return encodeValue(v, this.refOf, (m) => this.hint(`${ctx}: ${m}`, to), 0);
  }

  decode(args: unknown[], from: Player): unknown[] {
    return decodeArgs(args, (type, id) => {
      const e = this.poolOf(type)?.at(id);
      if (!e || e.destroyed) {
        this.hint(`Client sent a reference to ${type}#${id}, which doesn't exist on the server (null)`, from);
        return null;
      }

      return e;
    });
  }

  snapshot(e: Entity, to: Player): EntitySnapshot {
    const vars: Record<string, unknown> = {};
    for (const [k, v] of e.vars) {
      vars[k] = this.encodeOne(v, `${e.type}#${e.id}.setVariable("${k}")`, to);
    }

    return {
      type: e.type,
      id: e.id,
      data: e.snapshotData(),
      vars
    };
  }

  send(p: Player, msg: S2C): void {
    const ws = p.socket;
    if (ws && ws.readyState === 1)
      ws.send(JSON.stringify(msg));
  }

  hint(text: string, to?: Player): void {
    log.warn(text);
    if (to) {
      this.send(to, { t: 'devlog', level: 'warn', text });
    }
  }

  broadcastDevlog(level: 'info' | 'warn' | 'error', text: string): void {
    for (const p of this.players) {
      this.send(p, { t: 'devlog', level, text });
    }
  }

  broadcastWorld(): void {
    for (const p of this.players) {
      this.send(p, { t: 'world', world: { ...this.state } });
    }
  }

  broadcastReload(): void {
    for (const p of this.players) {
      this.send(p, { t: 'reload' });
    }
  }

  callClient(p: Player, name: string, args: unknown, ctx: string): void {
    if (!(p instanceof Player) || p.destroyed)
      return;

    let list: unknown[];

    if (args === undefined || args === null)
      list = [];
    else if (Array.isArray(args))
      list = args;
    else {
      this.hint(
        `${ctx}("${name}", ...) expects an ARRAY of arguments but got ${typeof args}. ` +
        `RAGE won't deliver it the way you expect. Shadow Rage wrapped it in an array.`,
        p,
      );
      list = [args];
    }
    if (!p.ready) {
      this.hint(
        `${ctx}("${name}") to ${p.name} was DROPPED! the client hasnt loaded its scripts yet ` +
        `(sent before "playerReady"). The same call is unreliable in real RAGE. Use 'playerReady' event please.`,
        p,
      );
      return;
    }
    log.event(`${color.magenta('S -> C')} ${p.name}: ${name} ${preview(list)}`);
    this.send(p, { t: 'event', name, args: this.encode(list, `${ctx}("${name}")`, p) });
  }

  callClientProcAsync(p: Player, name: string, args: unknown[]): Promise<unknown> {
    if (!p.ready)
      return Promise.reject(new Error(`player.callProc("${name}"): client not ready`));

    const id = ++this.cprocSeq;
    return new Promise((resolve, reject) => {
      this.cprocs.set(id, {
        resolve,
        reject
      });

      this.send(p, { t: 'cproc', id, name, args: this.encode(args, `player.callProc("${name}")`, p) });

      // Dehs: [TODO] set args timeout for async procedures.
      setTimeout(() => {
        if (this.cprocs.delete(id))
          reject(new Error(`player.callProc("${name}") timed out`));
      }, 15000);
    });
  }

  /** Every entity is replicated to every client's pools, as in RAGE. */
  private _replicated(p: Player, e: Entity): boolean {
    return e !== p && !e.destroyed && e.type !== 'colshape';
  }

  private _visible(p: Player, e: Entity): boolean {
    if (!this._replicated(p, e))
      return false;

    return e._dimension === p._dimension || e._dimension === GLOBAL_DIMENSION;
  }

  private _streamOut(p: Player, e: Entity, set: Set<Entity>, reason: 'destroyed' | 'streamOut' | 'quit'): void {
    set.delete(e);
    this.streamedIn.get(p)?.delete(e);
    this.send(p, { t: 'destroy', type: e.type, id: e.id, reason });
  }

  private sync(p: Player, e: Entity, set: Set<Entity>): void {
    const streamed = this.streamedIn.get(p)!;
    if (!this._replicated(p, e)) {
      if (set.has(e))
        this._streamOut(p, e, set, 'destroyed');
      return;
    }
    const vis = this._visible(p, e);
    if (!set.has(e)) {
      set.add(e);
      if (vis)
        streamed.add(e);
      this.send(p, { t: 'create', ent: { ...this.snapshot(e, p), streamed: vis } });
    } else if (vis !== streamed.has(e)) {
      if (vis)
        streamed.add(e);
      else
        streamed.delete(e);
      this.send(p, { t: 'stream', type: e.type, id: e.id, streamed: vis });
    }
  }

  refreshPlayer(p: Player): void {
    const set = this.known.get(p);
    if (!set)
      return;

    for (const pool of this.streamablePools()) {
      for (const e of pool) {
        this.sync(p, e, set);
      }
    }
  }

  refreshEntity(e: Entity): void {
    for (const [p, set] of this.known) {
      if (p !== e)
        this.sync(p, e, set);
    }
  }

  addEntity<T extends Entity>(pool: Pool<T>, e: T): T {
    pool._add(e);
    if (e instanceof Colshape) {
      this.broadcastDebugColshapes();
      for (const p of this.players)
        this.checkZones(p);
    } else {
      this.refreshEntity(e);
    }
    if (e instanceof Checkpoint) {
      for (const p of this.players) {
        this.checkZones(p);
      }
    }

    this.events.dispatch('entityCreated', [e]);
    return e;
  }

  destroyEntity(e: Entity): void {
    if (e.destroyed)
      return;
    if (e instanceof Player)
      return;
    this.events.dispatch('entityDestroyed', [e]);
    if (e instanceof Vehicle) {
      for (const p of e.getOccupants()) {
        this.removeFromVehicle(p, false);
      }
    }
    e.destroyed = true;
    for (const [p, set] of this.known) {
      if (set.has(e)) this._streamOut(p, e, set, 'destroyed');
    }

    this.poolOf(e.type)?._delete(e);

    if (e instanceof Colshape) {
      for (const p of this.players) {
        p.colshapes.delete(e);
      }

      this.broadcastDebugColshapes();
    }
    if (e instanceof Checkpoint) {
      for (const p of this.players) {
        p.checkpoints.delete(e);
      }
    }
  }

  entityChanged(e: Entity, data: Record<string, unknown>, opts: ChangeOpts = {}): void {
    if (e.destroyed)
      return;

    const msg: S2C = { t: 'update', type: e.type, id: e.id, data };

    for (const [p, set] of this.known) {
      if (p !== opts.exclude && set.has(e))
        this.send(p, msg);
    }

    if (e instanceof Player && opts.exclude !== e) {
      const self: Record<string, unknown> = {};
      for (const k of SELF_KEYS) {
        if (k in data) self[k] = data[k];
      }

      if (Object.keys(self).length) {
        this.send(e, { t: 'self', data: self });
      }
      if (opts.teleport && ('position' in data || 'heading' in data)) {
        this.send(e, { t: 'teleport', pos: e._pos.toArray(), heading: e._heading });
      }
    }
  }

  dimensionChanged(e: Entity): void {
    if (e instanceof Colshape) {
      this.broadcastDebugColshapes();
      for (const p of this.players) {
        this.checkZones(p);
      }
      return;
    }

    this.entityChanged(e, { dimension: e._dimension });
    if (e instanceof Player) {
      this.refreshPlayer(e);
      this.checkZones(e);
    }
    this.refreshEntity(e);
    if (e instanceof Checkpoint) {
      for (const p of this.players)
        this.checkZones(p);
    }
  }

  varChanged(e: Entity, key: string, value: unknown): void {
    if (e.destroyed)
      return;
    if (e instanceof Player)
      log.event(`${color.magenta('var')} ${e.name}.${key} = ${preview([value])}`);

    for (const [p, set] of this.known) {
      if (set.has(e) || p === e) {
        this.send(p, {
          t: 'var',
          type: e.type,
          id: e.id,
          key,
          value: this.encodeOne(value, `${e.type}.setVariable("${key}")`, p),
        });
      }
    }
  }

  ownVarChanged(p: Player, key: string, value: unknown): void {
    this.send(p, {
      t: 'var',
      type: 'player',
      id: p.id,
      key,
      value: this.encodeOne(value, `player.setOwnVariable("${key}")`, p),
      own: true,
    });
  }

  broadcastDebugColshapes(): void {
    const shapes = this.colshapes.toArray().map((c) => ({ id: c.id, dimension: c._dimension, shape: c.shape }));
    for (const p of this.players) this.send(p, { t: 'debugColshapes', shapes });
  }

  checkZones(p: Player): void {
    if (p.destroyed)
      return;

    for (const c of this.colshapes) {
      const inside = !c.destroyed && c.inDimensionOf(p) && c.isPointWithin(p._pos);

      const was = p.colshapes.has(c);
      if (inside && !was) {
        p.colshapes.add(c);
        log.event(`${p.name} entered colshape #${c.id}`);
        this.events.dispatch('playerEnterColshape', [p, c]);
      } else if (!inside && was) {
        p.colshapes.delete(c);
        log.event(`${p.name} exited colshape #${c.id}`);
        this.events.dispatch('playerExitColshape', [p, c]);
      }
    }

    for (const cp of this.checkpoints) {
      const inside =
        !cp.destroyed && cp.props.visible !== false && cp.inDimensionOf(p) && cp.contains(p._pos);
      const was = p.checkpoints.has(cp);
      if (inside && !was) {
        p.checkpoints.add(cp);
        this.events.dispatch('playerEnterCheckpoint', [p, cp]);
      } else if (!inside && was) {
        p.checkpoints.delete(cp);
        this.events.dispatch('playerExitCheckpoint', [p, cp]);
      }
    }
  }


  join(socket: WebSocket, name: string, identity: { serial?: string; ip?: string; rgscId?: string } = {}): Player {
    const p = new Player(this, this.players.allocId(), name);
    p.setIdentity(identity);
    p.socket = socket;
    this.players._add(p);
    this.known.set(p, new Set());
    this.streamedIn.set(p, new Set());

    const vars: Record<string, unknown> = {};
    this.send(p, {
      t: 'welcome',
      id: p.id,
      name: p.name,
      files: this.clientFiles(),
      self: p.snapshotData(),
      vars,
      ownVars: {},
      world: { ...this.state },
      serverName: this.serverName,
    });

    this.refreshPlayer(p);
    this.refreshEntity(p);
    
    this.send(p, {
      t: 'debugColshapes',
      shapes: this.colshapes.toArray().map((c) => ({ id: c.id, dimension: c._dimension, shape: c.shape })),
    });

    log.info(`${color.green('+')} ${p.name} joined (id ${p.id})`);
    this.events.dispatch('playerJoin', [p]);
    return p;
  }

  quit(p: Player, exitType: 'disconnect' | 'timeout' | 'kicked', reason: string): void {
    if (p.destroyed) 
      return;

    log.info(`${color.red('-')} ${p.name} left (${exitType}${reason ? `: ${reason}` : ''})`);
    
    this.events.dispatch('playerQuit', [p, exitType, reason]);
    if (p.vehicle) {
      p.vehicle.occupants.delete(p.seat);
      p.vehicle = null;
      p.seat = -1;
    }

    for (const [other, set] of this.known) {
      if (other !== p && set.has(p)) 
        this._streamOut(other, p, set, 'quit');
    }

    this.known.delete(p);
    this.streamedIn.delete(p);
    p.destroyed = true;
    this.players._delete(p);
    p.socket = null;
  }

  kick(p: Player, reason: string): void {
    this.send(p, { t: 'kick', reason });
    const ws = p.socket;
    this.quit(p, 'kicked', reason);
    
    try {
      ws?.close(4000, reason.slice(0, 100));
    } catch {}
  }

  spawn(p: Player, pos: Vector3, heading: number): void {
    if (p.vehicle) 
      this.removeFromVehicle(p, false);

    p._pos = pos;
    p._heading = Number(heading) || 0;
    p.dead = false;
    p.props.health = 100;
    
    this.send(p, { t: 'self', data: { health: 100 } });
    this.send(p, { t: 'spawned', pos: pos.toArray(), heading: p._heading });
    
    this.entityChanged(
      p,
      { position: pos.toArray(), heading: p._heading, health: 100, dead: false },
      { exclude: p },
    );
    
    this.checkZones(p);
    this.events.dispatch('playerSpawn', [p]);
  }

  putIntoVehicle(p: Player, v: Vehicle, seat: number, fromClient: boolean): boolean {
    if (!(v instanceof Vehicle) || v.destroyed) {
      this.hint('putIntoVehicle: vehicle does not exist', p);
      return false;
    }
    
    const occupant = v.occupants.get(seat);
    if (occupant && occupant !== p) {
      this.hint(`Seat ${seat} of vehicle #${v.id} is taken by ${occupant.name}`, p);
      return false;
    }
    
    if (p.vehicle) 
      this.removeFromVehicle(p, false);

    if (fromClient) 
      this.events.dispatch('playerStartEnterVehicle', [p, v, seat]);
    
    v.occupants.set(seat, p);
    p.vehicle = v;
    p.seat = seat;
    p._pos = v._pos.clone();
    
    this.send(p, { t: 'vehicleSeat', vehicleId: v.id, seat });
    this.entityChanged(p, { vehicleId: v.id, seat }, { exclude: p });
    this.events.dispatch('playerEnterVehicle', [p, v, seat]);
    return true;
  }

  removeFromVehicle(p: Player, fromClient: boolean): void {
    const v = p.vehicle;
    if (!v) 
      return;

    if (fromClient) 
      this.events.dispatch('playerStartExitVehicle', [p]);
    
    v.occupants.delete(p.seat);
    p.vehicle = null;
    p.seat = -1;
    
    this.send(p, { t: 'vehicleSeat', vehicleId: null, seat: -1 });
    this.entityChanged(p, { vehicleId: null, seat: -1 }, { exclude: p });
    this.events.dispatch('playerExitVehicle', [p, v]);
  }

  handle(p: Player, msg: C2S): void {
    if (p.destroyed) 
      return;

    switch (msg.t) {
      case 'ready':
        if (p.ready) 
          return;

        p.ready = true;
        log.info(`${p.name} is ready (client scripts loaded)`);
        this.events.dispatch('playerReady', [p]);
        return;

      case 'remote': {
        const args = this.decode(msg.args ?? [], p);
        log.event(`${color.blue('C -> S')} ${p.name}: ${msg.name} ${preview(args)}`);
        const n = this.events.dispatch(msg.name, [p, ...args]);
        if (n === 0) {
          this.hint(`No server handler for remote event "${msg.name}" (mp.events.callRemote from ${p.name})`, p);
        }

        return;
      }

      case 'proc':
        void this._handleProcAsync(p, msg.id, msg.name, this.decode(msg.args ?? [], p));
        return;

      case 'cprocResult': {
        const pending = this.cprocs.get(msg.id);
        if (!pending) 
          return;

        this.cprocs.delete(msg.id);
        if (msg.ok) 
          pending.resolve(this.decode([msg.value], p)[0]);
        else 
          pending.reject(new Error(msg.error ?? 'client proc failed'));
        return;
      }

      case 'sync': {
        if (!isVec3(msg.pos) || !Number.isFinite(msg.heading)) 
          return;

        const now = Date.now();
        
        p._vel = syncedVelocity(p, msg.pos, msg.vel, now);
        p._pos = new Vector3(msg.pos);
        p._heading = msg.heading;
        p._syncedAt = now;
        
        this.entityChanged(p, { position: msg.pos, heading: msg.heading, velocity: p._vel.toArray() }, { exclude: p });
        const v = p.vehicle;
        if (v && p.seat === 0 && msg.vehPos && isVec3(msg.vehPos)) {
          v._vel = syncedVelocity(v, msg.vehPos, msg.vehVel, now);
          v._pos = new Vector3(msg.vehPos);
          v._heading = Number(msg.vehHeading) || 0;
          v._syncedAt = now;
          this.entityChanged(v, { position: msg.vehPos, heading: v._heading, velocity: v._vel.toArray() }, { exclude: p });
          for (const other of v.getOccupants()) {
            if (other === p) continue;
            other._pos = v._pos.clone();
            other._vel = v._vel.clone();
          }
        }
        
        this.checkZones(p);
        return;
      }

      case 'chat': {
        const text = String(msg.text ?? '').slice(0, 512);
        
        log.event(`${p.name} chat: ${text}`);
        if (this.events.dispatch('playerChat', [p, text]) === 0) {
          this.hint('No "playerChat" handler on the server. Shadow Rage does not broadcast chat by itself', p);
        }
        return;
      }

      case 'command':
        this._handleCommand(p, String(msg.text ?? ''));
        return;

      case 'enterVehicle': {
        const v = this.vehicles.at(msg.id);
        if (!v || v.destroyed || !v.inDimensionOf(p)) return;
        this.putIntoVehicle(p, v, (Number(msg.seat) || 0) + 1, true);
        return;
      }

      case 'exitVehicle':
        this.removeFromVehicle(p, true);
        return;

      case 'death': {
        if (p.dead) return;
        p.dead = true;
        p.props.health = 0;

        const killer = msg.killerId === null ? undefined : (this.players.at(msg.killerId) ?? undefined);
        this.entityChanged(p, { health: 0, dead: true }, { exclude: p });
        log.event(`${p.name} died`);
        this.events.dispatch('playerDeath', [p, msg.reason, killer]);
        return;
      }

      default:
        return;
    }
  }

  private async _handleProcAsync(p: Player, id: number, name: string, args: unknown[]): Promise<void> {
    log.event(`${color.blue('C-> S Async proc')} ${p.name}: ${name} ${preview(args)}`);
    
    const fn = this.events.getProc(name);
    if (!fn) {
      this.hint(`No server async proc "${name}" (mp.events.callRemoteProc from ${p.name}). Register it with mp.events.addProc`, p);
      this.send(p, { t: 'procResult', id, ok: false, error: `No server proc "${name}"` });
      return;
    }

    try {
      const value = await fn(p, ...args);
      this.send(p, { t: 'procResult', id, ok: true, value: this.encodeOne(value, `proc "${name}" result`, p) });
    } catch (e) {
      this.events.report(`proc "${name}"`, e);
      this.send(p, { t: 'procResult', id, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  private _handleCommand(p: Player, raw: string): void {
    const text = raw.trim();
    if (!text) 
      return;

    const [name, ...args] = text.split(/\s+/);
    const fullText = text.slice(name.length).trim();
    log.event(`${p.name} command: /${text}`);

    const fn = this.events.getCommand(name);
    if (fn) {
      this.events.invoke(`command "/${name}"`, fn, [p, fullText, ...args]);
      return;
    }

    if (this.events.dispatch('playerCommand', [p, text]) === 0) {
      this.hint(`Unknown command "/${name}" (no mp.events.addCommand and no "playerCommand" handler)`, p);
    }
  }
}

function syncedVelocity(e: Entity, pos: Vec3, sent: unknown, now: number): Vector3 {
  if (isVec3(sent)) 
    return new Vector3(sent);

  const dt = (now - e._syncedAt) / 1000;
  if (!e._syncedAt || dt <= 0 || dt > 2) return new Vector3();
  return new Vector3((pos[0] - e._pos.x) / dt, (pos[1] - e._pos.y) / dt, (pos[2] - e._pos.z) / dt);
}
