# Shadow Rage

A dev utility for **RAGE MP** projects: test your server code, client scripts and CEF
UI **without launching GTA V**.

Shadow Rage doesn't talk to `ragemp-server.exe` (its network protocol is closed). Instead it
emulates the **`mp` API on both sides**, so your unchanged code runs in it:

```
┌──────────── Shadow Rage host (Node.js) ─────────────┐
│ your packages/  ──►  emulated server `mp`        │
│                      (players, vehicles,         │
│                      colshapes, events, procs,   │
│                      shared data, dimensions…)   │
└──────────────▲───────────────────────────────────┘
               │ WebSocket (stands in for RAGE netcode)
┌──────────────┴──── browser tab = one player ─────┐
│ your client_packages/ ──► emulated client `mp`   │
│ mp.browsers.new() ──► <iframe> (real Chromium)   │
│ mp.game.* ──► emulated subset + counted stubs    │
│ Three.js greybox world · chat · minimap · F8 dev │
└──────────────────────────────────────────────────┘
```

## Quick start

Requirements: Node.js 22+ (24 recommended) and pnpm.

```bash
pnpm install
pnpm dev
```

Open <http://localhost:22080/?name=Alice>. Open a second tab with `?name=Bob` to get a
second player.

> If pnpm asks you to approve build scripts (esbuild), run `pnpm approve-builds` and
> allow it. Shadow Rage works either way.

### Run your own server

Point Shadow Rage at a RAGE server folder, meaning the one that contains `packages/` and
`client_packages/`:

```bash
pnpm dev --mod C:/path/to/ragemp-server
pnpm dev --mod ../my-server --port 3000
pnpm dev --mod ../my-server --no-watch
```

- **Server code changes** (`packages/`, `conf.json`): the host restarts automatically. The
  tabs reconnect, which fires `playerQuit` and then `playerJoin`/`playerReady`, the same as
  a real restart.
- **Client code changes** (`client_packages/`): every tab reloads.

The mod runs with its folder as the working directory, as with `ragemp-server`. If your
`client_packages/` is a build output (webpack etc.), build it first the way your project
normally does; Shadow Rage serves whatever is in `client_packages/`.

### Player identity

Each tab is one player. The name, Social Club id and serial are stable per `?name=`, so
accounts and bans keyed on them stay consistent between sessions. To act as a specific
machine (for example to match an autologin config), override them in the URL:

```
http://localhost:22080/?name=Alice&serial=E1C0...&ip=192.168.0.3&rgscId=123456
```

`incomingConnection` handlers see the same values, and so does
`mp.events.delayInitialization`: players wait in the handshake until it is cleared.

### `shadow-rage.client.js`: what the real game would return

Shadow Rage has no GTA game data, so natives that read it return neutral values (0, false,
'', an empty Vector3) typed from the native database. When your code depends on real
values (a client anticheat comparing weapon data, for example), put a
`shadow-rage.client.js` next to `packages/`. It runs before `client_packages/` and RAGE never
loads it:

```js
shadowrage.natives.override('weapon.getWeaponInfo', (weapon, param) => undefined);
shadowrage.natives.override('player.isInAir', () => false); // entity methods too
shadowrage.devlog('overrides loaded');
```

### Controls

| Key | Action |
|---|---|
| Click the scene | capture the mouse for camera look (Esc releases it) |
| W A S D, Shift | move, sprint |
| Space / C | fly up / down. While you walk, your height follows nearby peds, players and vehicles (there's no terrain), so height checks in your mod behave like on real ground. Space/C pauses that for 2 s |
| F | enter the nearest vehicle / leave it |
| T | chat (`/command` for commands) |
| F8 | toggle the Shadow Rage devtools |

Mouse input goes to the game while the RAGE cursor is hidden. It goes to your CEF pages
while `mp.gui.cursor.show(..., true)` is on, the same as in RAGE.

### World map (optional)

Shadow Rage can build a world from **your own local map images** in `assets/` (git-ignored):
`heightmap.png` (elevation) and `black_white.jpg` (road map). You then walk on real
terrain with the map as its texture, `getGroundZFor3dCoord` returns real heights, and the
minimap shows the map.

```bash
pnpm dev --mod ../my-server          # let it start, then in another terminal:
pnpm map:calibrate                   # pull your mod's peds/vehicles as known ground points
pnpm map:build                       # build assets/build (≈30 s); restart pnpm dev
```

- **Heights are calibrated against known positions** in `assets/calibration/*.txt`, one
  `[x, y, z]` per line. Add `# offset N` when the points are N m above the ground (player
  positions ≈ 1, vehicles ≈ 0.5); `# anchor` makes the following points also shape the
  height curve. `map:calibrate` writes the live ones; add your own from `/pos` in game.
  Points on roofs, in garages or tunnels are detected and ignored.
- Accuracy: about a metre near known points (houses, parking, spawned peds and vehicles);
  far from them the heightmap is coarse (21 m/px) and hills can be off by tens of metres.
  While walking you also stand at the height of nearby peds/vehicles, and Shadow Rage only
  snaps you to the terrain when you're within 15 m of it, so interiors (which sit far
  above or below the map) are unaffected.
- The placement of both images is stored in `assets/map.config.json`. The defaults were
  fitted for the images Shadow Rage was developed with; re-fit if you use other images.
- These images are fan-made derivatives of Rockstar's map: keep them and the build local.

### Model previews (optional)

Off by default. Turn on **2D preview sprites** for peds, objects and vehicles in
devtools → Tools, or with `?thumbs=1` in the URL. Each nearby entity whose model name is
known (created via `mp.joaat('name')`) is drawn as an image billboard instead of a
greybox shape.

- Images load **on demand**, only for models within ~60 m, and Shadow Rage stores nothing.
- The default source is gtahash.com's public thumbnails
  (`https://cdn.gtahash.com/{kind}/thumbs/{name}.webp`, where `{kind}` is
  `peds`/`objects`/`vehicles`). That's a third-party site with no stated licence, so
  treat it as a convenience for local testing. For anything shared, point the template at
  your own images: `?thumbs=http://localhost:8000/{kind}/{name}.png`, or edit it in Tools.
- Unknown models (raw hashes) and missing images keep the greybox shape.

## Devtools (F8)

- **Events**: a live timeline of every event: `C→S` (callRemote), `S→C` (player.call),
  `CEF→C` (mp.trigger), `C→CEF` (browser.call/execute), procs, data changes, with their arguments.
- **Issues**: script errors plus **RAGE gotchas** Shadow Rage detects, for example:
  - `player.call()` before `playerReady` (dropped, because client scripts aren't loaded yet)
  - `player.call(name, notAnArray)`
  - a remote event, proc or client event with no handler on the other side
  - `browser.call` / `execute` before `browserDomReady`
  - objects passed through `mp.trigger` from CEF
  - entity arguments that aren't streamed in for the receiver (they arrive as `null`)
  - functions, `Map`s or `Set`s passed as event arguments
- **Entities**: everything streamed to this client, with props and shared variables.
- **Natives**: every `mp.game.*` call, marked *emulated* or *stub*. If a feature
  misbehaves, check here first.
- **Tools**: fire any client, server or CEF event with JSON args, teleport, "kill me",
  toggle the cursor, copy the position as `new mp.Vector3(...)`.

## What's emulated

**Server `mp`**
- `events`: `add`, `remove`, `call`, `addCommand`, `addProc`, `getAllOf`,
  `delayInitialization`, and the internal `mp._events`
- `incomingConnection` (return `true` to reject), `mp.dummies`, `mp.network.tickCount`,
  `mp.streamDist`, and the entity classes (`mp.Player`, `mp.Vehicle`, `mp.Object`, … for
  `instanceof` and prototype extension)
- Shared data can carry binary values (`ArrayBuffer`, typed arrays, `Buffer`).
- `players`, `vehicles`, `objects`, `peds`, `markers`, `blips`, `labels`, `checkpoints`,
  `colshapes`: pools with `at`, `exists`, `forEach*`, `toArray`, `getClosest`, `length` and
  `new`. Ids are reused lowest-first, as in RAGE.
- Entities: `position` (returns a copy), `heading`, `velocity` (m/s, synced from the
  controlling client like in RAGE: the driver for vehicles), `dimension`, `model`, `alpha`,
  `setVariable`/`getVariable`/`data`, `destroy`.
- Player: `call`, `callProc`, `outputChatBox`, `notify`, `kick`, `spawn`, `health`,
  `armour`, `putIntoVehicle`, `removeFromVehicle`, `setOwnVariable`, …. Appearance and
  weapon methods are no-ops that log once.
- Events: `playerJoin`, `playerReady`, `playerQuit`, `playerChat`, `playerCommand`,
  `playerSpawn`, `playerDeath`, `playerEnter/ExitVehicle` (+ `Start…`),
  `playerEnter/ExitColshape`, `playerEnter/ExitCheckpoint`, `entityCreated`,
  `entityDestroyed`, `packagesLoaded`.
- Colshapes: sphere, circle, tube, rectangle, cuboid.
- `mp.world` (time and weather) and `mp.config` (from `conf.json`).

**Client `mp`**
- `events`: `add`, `remove`, `call`, `callRemote`, `callRemoteProc`, `addDataHandler`,
  `addProc`.
- `browsers` (CEF): `new`, `execute`, `call`, `destroy`, `reload`, `url`, `active`,
  `markAsChat`. `package://` and `http://package/` URLs map to `client_packages/`.
- Inside CEF pages: `mp.trigger`, `mp.events.add`, `mp.invoke('focus' | 'chatMessage' |
  'command')`. `http://package/...` and `package://...` URLs inside pages (including ones
  built at runtime) load from `client_packages`, and `data:text/html,...` browsers are
  same-origin, so `execute()` works on them.
- Several full-screen browsers can be stacked: as in RAGE, the mouse passes through the
  transparent parts of upper browsers to the ones below (HUD over a login page).
- Script globals like RAGE: `global`, `global.require`, and `exports = {...}`
  reassignment.
- `gui.chat` (push, show, activate, `!{#hex}` colours, custom chat via `chatAPI`),
  `gui.cursor`.
- `keys.bind`/`unbind`/`isDown`. Binds still fire while CEF has focus, as in RAGE.
- `players.local` with `getHealth()` (GTA scale: 200 = full), `vehicle`,
  `isTypingInTextChat`, `getVariable`, ….
- Pools mirror the server, and client-created entities work too. `entity.setVariable` on the
  client sets a local value; `mp.dummies.forEachByType(type, fn)`.
- Client events: `render`, `guiReady`, `playerReady` (client side, right after `guiReady`), `playerSpawn`, `playerDeath`, `playerQuit`,
  `entityStreamIn/Out`, `playerEnter/LeaveVehicle`, `browserCreated`/`DomReady`/
  `LoadingFailed`, `click`, `playerChat`, `playerCommand`.
- `game.graphics.drawText`/`drawRect`/`notify`/`world3dToScreen2d`, `game.ui.displayRadar`,
  `game.controls.*` (common controls are mapped to keys), `game.joaat`, `storage`,
  `console`, `nametags`.
- `mp.game.gameplay.getGravityLevel()` and `vehicle.gravity` are GTA's 9.8. Bone and
  coordinate natives return the entity position (there are no skeletons).
- `mp.game.waitForAsync(condition, timeout)`; screen fades (`mp.game.cam.doScreenFadeOut/In`,
  `isScreenFadedOut/In`, …) darken the 3D view under CEF, like GTA;
  `mp.game.gameplay.isGen9` (`false`, or `?gen9=1` in the URL). Unknown `mp.game.*`
  functions are callable counted stubs.
- `mp.cameras` tracks created cameras (`new`, `exists`, `at`); their methods are stubs.
- `mp.game1` (the legacy natives namespace), `mp.game.time.serverTickCount`,
  `mp.game.hud.getMinimapComponentValues()`.
- Every other native is a counted stub. Its return value is typed from a native database
  generated from the community RAGE typings (`pnpm gen:natives`), so `getLabelText()`
  returns `''`, `getRot()` returns a `Vector3` and `isInAir()` returns `false`. Real
  entity natives like `player.getPropIndex()` exist on entities; custom fields your
  gamemode sets (such as `player.isAdmin`) are never mistaken for natives.

## Limitations (by design)

Shadow Rage tests **your mod's logic and UI**, not GTA or RAGE internals.

- **No GTA assets.** Without a built map (see *World map*) the world is a flat greybox
  plane under your feet. With one, it's terrain without buildings, bridges or interiors:
  fly with Space/C to reach rooftops and interiors.
- **No GTA physics, animations, weapons, peds AI or native side effects.** Natives that
  aren't emulated return `0`.
- **Streaming is by dimension only.** As in RAGE, every entity is in every client's pools
  (`mp.objects.atRemoteId(...)` works across dimensions). Entities in your dimension (or
  the global one) are *streamed in* (rendered, in `.streamed`, `entityStreamIn/Out`)
  regardless of distance.
- **No real netcode.** There's no latency or packet loss, and there are no sync quirks.
- **CEF pages from external dev servers** (`http://localhost:5173`, …) load, but the `mp`
  bridge can't be injected cross-origin. Serve the built UI from `client_packages` for the
  full emulation.
- Colshape semantics that RAGE doesn't document are **assumptions**, documented in
  `packages/shared/src/geometry.ts`. Adjust them if your mod relies on something else.
- C# server packages aren't supported yet (JS/TS only).

Always do a final check in the real game before releasing.

## Project layout

```
packages/
  shared/   protocol, Vector3, joaat, colshape geometry, arg (de)serialisation
  host/     Node: server `mp` emulation, client_packages server, Vite, WebSocket
  client/   browser: client `mp`, CEF iframes, Three.js world, chat, HUD, devtools
examples/
  test-mod/ a small RAGE mod (shop zone + CEF inventory) that exercises the emulator
```

## Roadmap

- Headless bots and scripted tests in Node for CI
- Distance-based streaming and simulated latency
- `mp.cameras`, `mp.raycasting` against greybox geometry
- Proxy for external CEF dev servers, with bridge injection
- C# server shim
