import { Vector3, joaat } from '@shadow-rage/shared';

import { VK_LBUTTON, VK_RBUTTON } from './keys';
import type { Runtime } from './runtime';

import { DB, stubReturn } from './emulator';

// Dehs: [TODO] migrate to shared. too. cyka blya.
type Fn = (...args: any[]) => any;

const CONTROL_KEYS: Record<number, number> = {
  21: 0x10, // INPUT_SPRINT -> Shift
  22: 0x20, // INPUT_JUMP -> Space
  23: 0x46, // INPUT_ENTER -> F
  24: VK_LBUTTON, // INPUT_ATTACK
  25: VK_RBUTTON, // INPUT_AIM
  32: 0x57, // INPUT_MOVE_UP_ONLY -> W
  33: 0x53, // INPUT_MOVE_DOWN_ONLY -> S
  34: 0x41, // INPUT_MOVE_LEFT_ONLY -> A
  35: 0x44, // INPUT_MOVE_RIGHT_ONLY -> D
  38: 0x45, // INPUT_PICKUP -> E
  44: 0x51, // INPUT_COVER -> Q
  45: 0x52, // INPUT_RELOAD -> R
  47: 0x47, // INPUT_DETONATE -> G
  51: 0x45, // INPUT_CONTEXT -> E
  74: 0x48, // INPUT_VEH_HEADLIGHT -> H
  86: 0x45, // INPUT_VEH_HORN -> E
  200: 0x1b, // INPUT_FRONTEND_PAUSE_ALTERNATE -> Esc
  245: 0x54, // INPUT_MP_TEXT_CHAT_ALL -> T
  246: 0x59, // INPUT_MP_TEXT_CHAT_TEAM -> Y
  249: 0x4e, // INPUT_PUSH_TO_TALK -> N
  288: 0x70, // INPUT_REPLAY_START_STOP_RECORDING -> F1
  289: 0x71, // INPUT_REPLAY_START_STOP_RECORDING_SECONDARY -> F2
  170: 0x72, // INPUT_SAVE_REPLAY_CLIP -> F3
  166: 0x74, // INPUT_SELECT_CHARACTER_MICHAEL -> F5
  167: 0x75, // F6
  168: 0x76, // F7
};

export function createGame(rt: Runtime): any {
  const disabled = new Set<number>();

  rt.onFrameEnd(() => 
    disabled.clear());

  const keyOf = (control: number) => 
    CONTROL_KEYS[Number(control)];

  const pressed = (c: number) => {
    const k = keyOf(c);
    return k !== undefined && rt.input.isDown(k) && rt.gameInputAllowed();
  };

  const justPressed = (c: number) => {
    const k = keyOf(c);
    return k !== undefined && rt.input.justPressed(k) && rt.gameInputAllowed();
  };

  const justReleased = (c: number) => {
    const k = keyOf(c);
    return k !== undefined && rt.input.justReleased(k);
  };

  const resolution = () => 
    ({ x: rt.scene.width, y: rt.scene.height });

  const groundZ = (x?: number, y?: number) => 
    rt.scene.groundZ(x, y);

  const minimapComponent = { 
    alignX: 'L', 
    alignY: 'B', 
    posX: -0.0045, 
    posY: 0.002, 
    sizeX: 0.15, 
    sizeY: 0.188888 
  };

  const ui: Record<string, Fn> = {
    displayRadar: (v: boolean) => {
      rt.minimap.visible = !!v;
    },
    displayHud: (v: boolean) => {
      rt.hudVisible = !!v;
    },
    isPauseMenuActive: () => false,
    getMinimapComponentValues: () => ({ 
      ...minimapComponent 
    }),
    setMinimapComponentValues: (
      _name: string,
      alignX: string,
      alignY: string,
      posX: number,
      posY: number,
      sizeX: number,
      sizeY: number,
    ) => {
      if (_name === 'minimap') Object.assign(minimapComponent, { alignX, alignY, posX, posY, sizeX, sizeY });
    },
    setNewWaypoint: (x: number, y: number) => {
      rt.minimap.waypoint = [x, y];
    },
    isWaypointActive: () => !!rt.minimap.waypoint,
  };

  const graphics: Record<string, Fn> = {
    notify: (text: string) => rt.notifications.push(String(text)),
    drawText: (text: string, pos: number[], opts?: any) => rt.draw2d.text(String(text), pos, opts),
    drawRect: (x: number, y: number, w: number, h: number, r: number, g: number, b: number, a: number) =>
      rt.draw2d.rect(x, y, w, h, r, g, b, a),
    getScreenActiveResolution: resolution,
    getActiveScreenResolution: resolution,
    getScreenResolution: resolution,
    world3dToScreen2d: (x: number | Vector3, y?: number, z?: number) => {
      const v = typeof x === 'object' ? x : new Vector3(x, y ?? 0, z ?? 0);
      const p = rt.scene.project(v);
      return p ? { x: p.x / rt.scene.width, y: p.y / rt.scene.height } : undefined;
    },
    getScreenCoordFromWorldCoord: (x: number, y: number, z: number) => {
      const p = rt.scene.project(new Vector3(x, y, z));
      return p
        ? { result: true, x: p.x / rt.scene.width, y: p.y / rt.scene.height }
        : { result: false, x: 0, y: 0 };
    },
    transitionToBlurred: () => { },
    transitionFromBlurred: () => { },
  };

  const controls: Record<string, Fn> = {
    isControlPressed: (_g: number, c: number) => !disabled.has(c) && pressed(c),
    isControlJustPressed: (_g: number, c: number) => !disabled.has(c) && justPressed(c),
    isControlJustReleased: (_g: number, c: number) => !disabled.has(c) && justReleased(c),
    isDisabledControlPressed: (_g: number, c: number) => pressed(c),
    isDisabledControlJustPressed: (_g: number, c: number) => justPressed(c),
    isDisabledControlJustReleased: (_g: number, c: number) => justReleased(c),
    isControlEnabled: (_g: number, c: number) => !disabled.has(c),
    disableControlAction: (_g: number, c: number, disable = true) => {
      if (disable) disabled.add(Number(c));
    },
    enableControlAction: (_g: number, c: number) => disabled.delete(Number(c)),
    disableAllControlActions: (_g: number) => {
      for (const c of Object.keys(CONTROL_KEYS)) disabled.add(Number(c));
    },
    enableAllControlActions: () => disabled.clear(),
  };

  const byHandle = (h: number) => {
    for (const pool of [rt.players, rt.vehicles, rt.objects, rt.peds]) {
      const e = pool.atHandle(Number(h));
      if (e) return e;
    }
    return null;
  };

  const posOf = (h: number) => byHandle(h)?.position ?? new Vector3();

  const entity: Record<string, Fn> = {
    getEntityCoords: (h: number) => posOf(h),
    getCoords: (h: number) => posOf(h),
    getBonePosition2: (h: number) => posOf(h),
    getWorldPositionOfEntityBone: (h: number) => posOf(h),
    getWorldPositionOfBone: (h: number) => posOf(h),
    doesEntityExist: (h: number) => byHandle(h) !== null,
    doesExist: (h: number) => byHandle(h) !== null,
  };

  const ped: Record<string, Fn> = {
    getPedBoneCoords: (h: number) => posOf(h),
    getBoneCoords: (h: number) => posOf(h),
  };

  const gameplay: Record<string, any> = {
    get isGen9() {
      return new URLSearchParams(location.search).get('gen9') === '1';
    },
    getGravityLevel: () => 9.8,
    getHashKey: (s: string) => joaat(s),
    getGroundZFor3dCoord: (x: number, y: number) => groundZ(x, y),
    getGroundZFor3dCoord2: (x: number, y: number) => groundZ(x, y),
    getDistanceBetweenCoords: (
      x1: number,
      y1: number,
      z1: number,
      x2: number,
      y2: number,
      z2: number,
      useZ = true,
    ) => Math.hypot(x1 - x2, y1 - y2, useZ ? z1 - z2 : 0),
    getGameTimer: () => Math.floor(performance.now()),
    getFrameTime: () => rt.lastDt,
  };

  const fade = createScreenFade();
  const cam: Record<string, Fn> = {
    doScreenFadeOut: (ms: number) => fade.to(1, ms),
    doScreenFadeIn: (ms: number) => fade.to(0, ms),
    isScreenFadedOut: () => fade.state() === 'out',
    isScreenFadedIn: () => fade.state() === 'in',
    isScreenFadingOut: () => fade.state() === 'fadingOut',
    isScreenFadingIn: () => fade.state() === 'fadingIn',
  };

  const clock: Record<string, Fn> = {
    getClockHours: () => rt.worldState.hour,
    getClockMinutes: () => rt.worldState.minute,
    getClockSeconds: () => rt.worldState.second,
  };

  const time: Record<string, any> = {
    get serverTickCount() {
      return Math.floor(performance.now());
    },
  };

  const namespaces: Record<string, Record<string, any>> = {
    time,
    entity,
    ped,
    cam,
    ui,
    hud: ui,
    graphics,
    controls,
    pad: controls, // Dehs: 1.1 name.
    gameplay,
    misc: gameplay, // Dehs: 1.1 name.
    clock,
  };

  const nsCache = new Map<string, any>();

  const makeNamespace = (ns: string) => {
    const impl = namespaces[ns] ?? {};
    const fnCache = new Map<string, Fn>();
    return new Proxy(
      {},
      {
        get(_t, key) {
          if (typeof key === 'symbol' || key === 'then') 
            return undefined;

          const prop = Object.getOwnPropertyDescriptor(impl, key);

          if (prop?.get) 
            return prop.get.call(impl);

          let fn = fnCache.get(key);

          if (!fn) {
            const name = `${ns}.${key}`;
            const canonical = `${DB.aliases[ns] ?? ns}.${key}`;
            const override = rt.nativeOverrides.get(name) ?? rt.nativeOverrides.get(canonical);

            if (override) {
              const ov = override;
              fn = (...args: unknown[]) => {
                rt.devlog.native(name, args, true);
                return ov(...args);
              };
              fnCache.set(key, fn);
              return fn;
            }
            const real = impl[key];
            fn = real
              ? (...args: unknown[]) => {
                rt.devlog.native(name, args, true);
                return real(...args);
              }
              : (...args: unknown[]) => {
                rt.devlog.native(name, args, false);
                return stubReturn(ns, key, args);
              };
            fnCache.set(key, fn);
          }

          return fn;
        },
      },
    );
  };

  const base: Record<string, any> = {
    joaat: (s: string | string[]) => 
      (Array.isArray(s) ? s.map((x) => joaat(x)) : joaat(s)),

    wait: (_ms: number) => { },

    waitAsync: (ms: number) => new Promise((r) => setTimeout(r, ms)),

    waitForAsync: (condition: () => unknown, timeout = 0) =>
      new Promise<boolean>((resolve) => {
        const start = performance.now();
        const tick = () => {
          let ok = false;
          try {
            ok = !!condition();
          } catch (e) {
            rt.reportError('mp.game.waitForAsync condition', e);
          }
          if (ok) 
            return resolve(true);
          if (timeout > 0 && performance.now() - start >= timeout) 
            return resolve(false);

          requestAnimationFrame(tick);
        };
        tick();
      }),
    invoke: (hash: string, ...args: unknown[]) => {
      rt.devlog.native(`invoke(${hash})`, args, false);
      return 0;
    },
    invokeFloat: (hash: string, ...args: unknown[]) => {
      rt.devlog.native(`invokeFloat(${hash})`, args, false);
      return 0;
    },
    invokeString: (hash: string, ...args: unknown[]) => {
      rt.devlog.native(`invokeString(${hash})`, args, false);
      return '';
    },
    invokeVector3: (hash: string, ...args: unknown[]) => {
      rt.devlog.native(`invokeVector3(${hash})`, args, false);
      return new Vector3();
    },
  };

  return new Proxy(base, {
    get(t, key) {
      if (typeof key === 'symbol') return undefined;
      if (key in t) 
        return t[key];

      if (!(key in DB.game) && !(key in DB.aliases) && !(key in namespaces)) {
        const name = `game.${key}`;
        const stub = (...args: unknown[]) => {
          rt.devlog.native(name, args, false);
          return undefined;
        };
        t[key] = stub;
        return stub;
      }
      let ns = nsCache.get(key);
      if (!ns) {
        ns = makeNamespace(key);
        nsCache.set(key, ns);
      }

      return ns;
    },
  });
}

let fadeSingleton: ReturnType<typeof makeScreenFade> | null = null;
function createScreenFade() {
  return (fadeSingleton ??= makeScreenFade());
}

function makeScreenFade() {
  const el = document.createElement('div');

  el.id = 'screen-fade';
  el.style.cssText = `
  position:absolute;
  inset:0;
  background:#000;
  opacity:0;
  pointer-events:none;
  z-index:1`;

  (document.getElementById('labels') ?? document.body).after(el);

  let from = 0;
  let target = 0;
  let start = 0;
  let duration = 0;
  const level = () => {
    if (duration <= 0) 
      return target;
    const k = Math.min(1, (performance.now() - start) / duration);
    return from + (target - from) * k;
  };

  const render = () => {
    el.style.opacity = String(level());
    if (level() !== target) requestAnimationFrame(render);
  };

  return {
    to(value: number, ms: number) {
      from = level();
      target = value;
      start = performance.now();
      duration = Math.max(0, Number(ms) || 0);
      requestAnimationFrame(render);
      render();
    },
    state(): 'in' | 'out' | 'fadingIn' | 'fadingOut' {
      const v = level();
      if (v === target) 
        return target >= 1 ? 'out' : 'in';
      
      return target >= 1 ? 'fadingOut' : 'fadingIn';
    },
  };
}
