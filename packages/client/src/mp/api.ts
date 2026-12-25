// Dehs: [TODO] schema emulator.

import { Vector3, toHash, type Vec3Like } from '@shadow-rage/shared';
import { createGame } from './natives';
import { defaultFor, ShadowNativeKKind, makeStub, stubReturn } from './emulator';
import { ClientEntity, ClientGeneric, ClientPlayer, ClientVehicle } from './entities';
import type { Runtime } from './runtime';

import { vec3LiketoV3 } from '@shadow-rage/shared';

type Opts = Record<string, any>;

const STORAGE_KEY = 'shadowrage.storage';

// Dehs: [TODO] migrate this util functions to reflect.ts.
function ownMethods<T extends object>(obj: T): T {
  for (let proto = Object.getPrototypeOf(obj); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const key of Object.getOwnPropertyNames(proto)) {

      if (key === 'constructor' || Object.prototype.hasOwnProperty.call(obj, key))
        continue;
      const desc = Object.getOwnPropertyDescriptor(proto, key);

      if (!desc || typeof desc.value !== 'function')
        continue;

      Object.defineProperty(obj, key, {
        value: desc.value.bind(obj),
        writable: true,
        configurable: true,
        enumerable: false
      });
    }
  }
  return obj;
}

const typeClass = (type: string) => {
  const C = function () {
    throw new TypeError(`mp.${type} is not constructible; use mp.${type}s.new()`);
  } as unknown as { prototype: unknown };
  
  C.prototype = ClientGeneric.prototype;
  Object.defineProperty(C, Symbol.hasInstance, {
    value: (v: unknown) => v instanceof ClientEntity && v.type === type,
  });
  
  return C;
};

function makeStubPool(rt: Runtime, type: string): Record<string, unknown> {
  const items = new Map<number, any>();
  let seq = 0;
  const make = (args: unknown[]) => {
    const id = seq++;
    const handle = 0x10000 + id;
    const fns = new Map<string, (...a: unknown[]) => unknown>();
    const target: Record<string, unknown> = {
      id,
      handle,
      type,
      remoteId: 65535,
      destroy: () => {
        rt.devlog.native(`${type}.destroy`, [], true);
        items.delete(id);
      },
    };
    const obj = new Proxy(target, {
      get(t, key) {
        if (typeof key === 'symbol' || key in t) return (t as any)[key];
        if (key === 'then' || key === 'toJSON') return undefined;
        let fn = fns.get(key);
        if (!fn) {
          const kind = ShadowNativeKKind.entity(type, key);
          fn = (...a: unknown[]) => {
            rt.devlog.native(`${type}.${key}`, a, false);
            return kind !== undefined ? defaultFor(kind) : stubReturn(type, key, a);
          };
          fns.set(key, fn);
        }
        return fn;
      },
    });
    items.set(id, obj);
    rt.devlog.native(`${type}s.new`, args, false);
    return obj;
  };

  return {
    new: (...args: unknown[]) => 
      make(args),
    exists: (x: any) => 
      (typeof x === 'number' ? items.has(x) : !!x && items.get(x.id) === x),
    at: (id: number) => 
      items.get(Number(id)) ?? null,
    atHandle: (h: number) => 
      [...items.values()].find((x) => x.handle === h) ?? null,
    toArray: () => 
      [...items.values()],
    forEach: (fn: (x: any, id: number) => void) => 
      [...items.values()].forEach((x) => fn(x, x.id)),
    
    get length() {
      return items.size;
    },
    get streamed() {
      return [...items.values()];
    },
  };
}
// ====

export function buildMp(rt: Runtime): Record<string, unknown> {
  rt.vehicles.new = (model: number | string, position: Vec3Like, o: Opts = {}) =>
    rt.createLocal('vehicle', {
      model: toHash(model),
      position: vec3LiketoV3(position),
      heading: Number(o.heading ?? 0),
      dimension: Number(o.dimension ?? 0),
      numberPlate: o.numberPlate ?? '',
      color: Array.isArray(o.color) && typeof o.color[0] === 'number' ? o.color : [0, 0],
      colorRGB: Array.isArray(o.color) && Array.isArray(o.color[0]) ? o.color : null,
      locked: !!o.locked,
      engine: !!o.engine,
    });

  rt.objects.new = (model: number | string, position: Vec3Like, o: Opts = {}) =>
    rt.createLocal('object', {
      model: toHash(model),
      position: vec3LiketoV3(position),
      heading: o.rotation ? Number(o.rotation.z ?? 0) : 0,
      rotation: o.rotation ? vec3LiketoV3(o.rotation) : [0, 0, 0],
      alpha: Number(o.alpha ?? 255),
      dimension: Number(o.dimension ?? 0),
    });

  rt.peds.new = (model: number | string, position: Vec3Like, heading = 0, dimension = 0) =>
    rt.createLocal('ped', {
      model: toHash(model),
      position: vec3LiketoV3(position),
      heading: Number(heading),
      dimension: Number(dimension),
    });

  rt.markers.new = (type: number, position: Vec3Like, scale: number, o: Opts = {}) =>
    rt.createLocal('marker', {
      markerType: Number(type),
      position: vec3LiketoV3(position),
      scale: Number(scale) || 1,
      color: Array.isArray(o.color) ? o.color : [255, 255, 255, 255],
      visible: o.visible !== undefined ? !!o.visible : true,
      direction: o.direction ? vec3LiketoV3(o.direction) : [0, 0, 0],
      rotation: o.rotation ? vec3LiketoV3(o.rotation) : [0, 0, 0],
      dimension: Number(o.dimension ?? 0),
    });

  rt.blips.new = (sprite: number, position: Vec3Like, o: Opts = {}) =>
    rt.createLocal('blip', {
      sprite: Number(sprite),
      position: vec3LiketoV3(position),
      name: o.name ?? '',
      color: Number(o.color ?? 0),
      scale: Number(o.scale ?? 1),
      shortRange: !!o.shortRange,
      alpha: Number(o.alpha ?? 255),
      dimension: Number(o.dimension ?? 0),
    });

  rt.labels.new = (text: string, position: Vec3Like, o: Opts = {}) =>
    rt.createLocal('textlabel', {
      text: String(text),
      position: vec3LiketoV3(position),
      color: Array.isArray(o.color) ? o.color : [255, 255, 255, 255],
      drawDistance: Number(o.drawDistance ?? 20),
      font: Number(o.font ?? 0),
      los: !!o.los,
      dimension: Number(o.dimension ?? 0),
    });

  rt.checkpoints.new = (type: number, position: Vec3Like, radius: number, o: Opts = {}) =>
    rt.createLocal('checkpoint', {
      checkpointType: Number(type),
      position: vec3LiketoV3(position),
      radius: Number(radius) || 1,
      color: Array.isArray(o.color) ? o.color : [255, 255, 0, 160],
      visible: o.visible !== undefined ? !!o.visible : true,
      direction: o.direction ? vec3LiketoV3(o.direction) : [0, 0, 0],
      dimension: Number(o.dimension ?? 0),
    });

  const colshapes = Object.assign(rt.colshapes, {
    newSphere: (x: number, y: number, z: number, range: number, dimension = 0) =>
      rt.createLocalColshape({ kind: 'sphere', center: [x, y, z], radius: range }, dimension),
    newCircle: (x: number, y: number, range: number, dimension = 0) =>
      rt.createLocalColshape({ kind: 'circle', center: [x, y], radius: range }, dimension),
    newTube: (x: number, y: number, z: number, range: number, height: number, dimension = 0) =>
      rt.createLocalColshape({ kind: 'tube', center: [x, y, z], radius: range, height }, dimension),
    newRectangle: (x: number, y: number, width: number, height: number, dimension = 0) =>
      rt.createLocalColshape({ kind: 'rectangle', center: [x, y], width, height }, dimension),
    newCuboid: (x: number, y: number, z: number, width: number, depth: number, height: number, dimension = 0) =>
      rt.createLocalColshape({ kind: 'cuboid', center: [x, y, z], width, depth, height }, dimension),
  });

  Object.defineProperty(rt.players, 'local', {
    get: () => rt.local,
    enumerable: true,
  });

  const cursor = {
    get visible() {
      return rt.cursorVisible;
    },
    set visible(v: boolean) {
      rt.setCursor(rt.cursorFreeze || !!v, !!v);
    },
    show(freezeControls: boolean, state: boolean) {
      rt.devlog.event('local', 'cursor.show', [freezeControls, state]);
      rt.setCursor(!!freezeControls, !!state);
    },
  };

  const chat = {
    push: (text: string) => rt.chat.push(String(text)),
    show: (v: boolean) => rt.chat.show(v),
    activate: (v: boolean) => rt.chat.activate(v),
    clear: () => rt.chat.clear(),
    colors: true,
    safeMode: false,
  };

  const gui = {
    chat,
    cursor,
    execute: (code: string) => {
      rt.devlog.issue('warn', 'mp.gui.execute is deprecated in RAGE. Use a browser and browser.execute');

      try {
        (0, eval)(String(code));
      } catch (e) {
        rt.reportError('mp.gui.execute', e);
      }

    },
    takeScreenshot: (..._a: unknown[]) =>
      rt.devlog.native('gui.takeScreenshot', _a, false),
  };

  let storageData: Record<string, unknown> = {};
  try {
    storageData = JSON.parse((localStorage.getItem(STORAGE_KEY)) ?? '{}') ?? {};
  } catch {
    storageData = {};
  }

  const storage = {
    data: storageData,
    sessionData: {} as Record<string, unknown>,
    flush() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(storage.data));
      } catch (e) {
        rt.devlog.issue('warn', `mp.storage.flush failed: ${String(e)}`);
      }
    },
  };

  const consoleApi = {
    logInfo: (t: unknown) => console.info('[mp.console]', t),
    logWarning: (t: unknown) => {
      console.warn('[mp.console]', t);
      rt.devlog.issue('warn', `mp.console: ${String(t)}`);
    },
    logError: (t: unknown) => {
      console.error('[mp.console]', t);
      rt.devlog.issue('error', `mp.console: ${String(t)}`);
    },
    logFatal: (t: unknown) => {
      console.error('[mp.console:fatal]', t);
      rt.devlog.issue('error', `mp.console (fatal): ${String(t)}`);
    },
    clear: () =>
      console.clear(),
    reset: () =>
      console.clear(),
    verbosity: 'info',
  };

  const nametags = {
    get enabled() {
      return rt.nametagsEnabled;
    },
    set enabled(v: boolean) {
      rt.nametagsEnabled = !!v;
    },
    set: (..._a: unknown[]) => rt.devlog.native('nametags.set', _a, false),
    update: (..._a: unknown[]) => rt.devlog.native('nametags.update', _a, false),
  };

  const raycasting = {
    testPointToPoint: (...a: unknown[]) => {
      rt.devlog.native('raycasting.testPointToPoint', a, false);
      return undefined;
    },
    testCapsule: (...a: unknown[]) => {
      rt.devlog.native('raycasting.testCapsule', a, false);
      return undefined;
    },
  };

  const system = {
    get isFocused() {
      return document.hasFocus();
    },
    get isFullscreen() {
      return !!document.fullscreenElement;
    },
    notify: (..._a: unknown[]) => rt.devlog.native('system.notify', _a, false),
  };

  // Dehs: [TODO] in devtools display discord status.
  const discord = {
    update: (details: string, state: string) =>
      rt.devlog.native('discord.update', [details, state], true),
  };

  const keys = {
    bind: (k: number, down: boolean, fn: () => unknown) =>
      rt.input.bind(k, down, fn),
    unbind: (k: number, down: boolean, fn?: () => unknown) =>
      rt.input.unbind(k, down, fn),
    isDown: (k: number) =>
      rt.input.isDown(k),
    isUp: (k: number) =>
      rt.input.isUp(k),
  };

  const game = createGame(rt);

  return {
    Vector3,
    Entity: ClientEntity,
    Player: ClientPlayer,
    Vehicle: ClientVehicle,
    Object: typeClass('object'),
    Ped: typeClass('ped'),
    Marker: typeClass('marker'),
    Blip: typeClass('blip'),
    TextLabel: typeClass('textlabel'),
    Checkpoint: typeClass('checkpoint'),
    Colshape: typeClass('colshape'),
    DummyEntity: typeClass('dummy'),
    Pickup: typeClass('pickup'),
    events: ownMethods(rt.events),
    _events: rt.events,
    players: rt.players,
    vehicles: rt.vehicles,
    objects: rt.objects,
    peds: rt.peds,
    markers: rt.markers,
    blips: rt.blips,
    labels: rt.labels,
    checkpoints: rt.checkpoints,
    colshapes,
    browsers: rt.browsers,
    gui,
    keys,
    game,
    game1: game,
    storage,
    console: consoleApi,
    nametags,
    raycasting,
    system,
    discord,
    cameras: makeStubPool(rt, 'camera'),
    pickups: makeStub(rt, 'pickups'),
    dummies: Object.assign(rt.dummies, {
      forEachByType: (dummyType: number, fn: (e: unknown, id: number) => void) => {
        for (const d of rt.dummies.toArray()) if (d.dummyType === Number(dummyType)) fn(d, d.id);
      },
    }),
    voiceChat: makeStub(rt, 'voiceChat'),
    user: makeStub(rt, 'user'),
  };
}
