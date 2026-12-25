import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer, type ViteDevServer } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';
import { WS_PATH, type C2S } from '@shadow-rage/shared';
import { createPackageMiddleware, listClientFiles } from './client-packages';
import { color, log, warnOnce } from './log';
import { createServerMp } from './mp';
import { World } from './world';
import { type Player } from './entities';
import * as serverEmulator from './emulator';

export interface HostOptions {
  modDir: string;
  port: number;
}

const CLIENT_ROOT = fileURLToPath(new URL('../../client', import.meta.url));

// Dehs: in WIP. assets for map and etc.
const MAP_DIR = fileURLToPath(new URL('../../../assets/build', import.meta.url));
const MAP_FILES: Record<string, string> = {
  'terrain.json': 'application/json',
  'terrain.f32': 'application/octet-stream',
  'water.u8': 'application/octet-stream',
  'map.webp': 'image/webp',
};

function readConfig(modDir: string): Record<string, unknown> {
  const defaults = {
    name: 'Shadow Rage',
    gamemode: 'freeroam',
    maxplayers: 100,
    'stream-distance': 500,
    port: 22005,
  };

  const file = path.join(modDir, 'conf.json');
  if (!fs.existsSync(file))
    return defaults;

  try {
    return { ...defaults, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    log.warn(`Could not parse conf.json: ${(e as Error).message}`);
    return defaults;
  }
}

function loadServerPackages(modDir: string, world: World): void {
  const pkgRoot = path.join(modDir, 'packages');

  if (!fs.existsSync(pkgRoot)) {
    log.warn(`No packages/ folder in ${modDir}; running without server code`);
    return;
  }

  const require = createRequire(import.meta.url);
  for (const name of fs.readdirSync(pkgRoot).sort()) {

    const dir = path.join(pkgRoot, name);
    if (!fs.statSync(dir).isDirectory())
      continue;

    const entry = ['index.js', 'index.cjs', 'index.mjs', 'index.ts']
      .map((f) => path.join(dir, f))
      .find((f) => fs.existsSync(f));

    if (!entry) {
      log.warn(`packages/${name} has no index.js; skipped`);
      continue;
    }

    try {
      require(entry);
      log.info(`Loaded server package ${color.bold(name)}`);
    } catch (e) {
      log.error(`Failed to load server package "${name}":`, e);
    }
  }

  world.events.dispatch('packagesLoaded', []);
}

export async function startHost(opts: HostOptions): Promise<void> {
  const modDir = path.resolve(opts.modDir);
  const clientPackagesDir = path.join(modDir, 'client_packages');
  const config = readConfig(modDir);

  process.chdir(modDir);

  process.on('uncaughtException', (e) =>
    log.error('Uncaught exception in server code:', e));
  process.on('unhandledRejection', (e) =>
    log.error('Unhandled rejection in server code:', e));

  const realExit = process.exit.bind(process);

  process.exit = ((code?: number) => {
    const where = (new Error().stack ?? '').split('\n').slice(2, 8).join('\n');
    log.error(`Server code called process.exit(${code ?? ''}):\n${where}`);
    process.stdout.write('', () => process.stderr.write('', () => realExit(code)));
    return undefined as never;
  }) as typeof process.exit;

  const world = new World();
  world.serverName = String(config.name ?? 'Shadow Rage');
  world.clientFiles = () =>
    listClientFiles(clientPackagesDir);

  (globalThis as any).mp =
    createServerMp(world, config);

  log.info(`Mod folder: ${modDir}`);
  loadServerPackages(modDir, world);

  const servePackage = createPackageMiddleware(clientPackagesDir);
  let vite: ViteDevServer | undefined;

  // Dehs: [TODO] add separate api for shadowrage.
  const server = http.createServer((req, res) => {
    if (req.url === '/__shadowrage/positions') {
      const pick = (pool: Iterable<{ _pos: { x: number; y: number; z: number }; _dimension: number }>) =>
        [...pool]
          .filter((e) => e._dimension === 0 || e._dimension === 4294967295)
          .map((e) => [+e._pos.x.toFixed(2), +e._pos.y.toFixed(2), +e._pos.z.toFixed(2)]);
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(
        JSON.stringify({ peds: pick(world.peds), vehicles: pick(world.vehicles), players: pick(world.players) }),
      );
      return;
    }
    if (req.url?.startsWith('/__shadowrage/map/')) {
      const name = req.url.slice('/__shadowrage/map/'.length).split(/[?#]/)[0];
      const file = path.join(MAP_DIR, name);
      //Dehs: [TODO] refactor that.
      const resource = /^city\/[a-f0-9-]{36}\/[a-z][a-z0-9_-]*(?:_-?\d+_-?\d+\.bin|\.webp)$/.test(name);
      const type = name === 'city/manifest.json' ? 'application/json'
        : resource ? (name.endsWith('.webp') ? 'image/webp' : 'application/octet-stream')
        : Object.hasOwn(MAP_FILES, name) ? MAP_FILES[name] : undefined;
      if (!type || !fs.existsSync(file)) {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('Map asset not found');
        return;
      }
      res.writeHead(200, { 'content-type': type, 'cache-control': resource ? 'private, max-age=31536000, immutable' : 'no-cache' });
      fs.createReadStream(file).pipe(res);
      return;
    }
    if (req.url?.startsWith('/__shadowrage/mod-overrides.js')) {
      // ragelab.client.js is the file's name from before the rename; still accepted.
      const file = [path.join(modDir, 'shadow-rage.client.js'), path.join(modDir, 'ragelab.client.js')].find((f) =>
        fs.existsSync(f),
      );
      if (file?.endsWith('ragelab.client.js')) {
        warnOnce('ragelab.client.js', 'ragelab.client.js is the old name; rename it to shadow-rage.client.js');
      }
      if (!file) res.writeHead(204, { 'cache-control': 'no-store' }).end();
      else
        res
          .writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
          .end(fs.readFileSync(file, 'utf8'));
      return;
    }
    if (req.url === '/__shadowrage/ping') {
      res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end('ok');
      return;
    }
    if (servePackage(req, res)) return;
    if (vite) vite.middlewares(req, res);
    else res.writeHead(503).end('starting');
  });
  //===.

  vite = await createViteServer({
    configFile: false,
    root: CLIENT_ROOT,
    appType: 'spa',
    logLevel: 'warn',
    clearScreen: false,
    server: { middlewareMode: true, hmr: { server } },
    esbuild: { 
      jsx: 'automatic' 
    },
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if ((req.url ?? '').split('?')[0] !== WS_PATH)
      return;

    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws));
  });

  function onConnection(ws: WebSocket): void {
    let player: Player | null = null;
    let joining = false;
    const pending: C2S[] = [];

    ws.on('message', (raw) => {
      let msg: C2S;

      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      if (!player) {
        if (msg.t === 'hello' && !joining) {
          joining = true;
          const name = String(msg.name ?? '').replace(/[^\w\- .]/g, '').slice(0, 32) || 'Player';
          world.events.whenInitialized(() => {
            if (ws.readyState !== ws.OPEN) return;
            const base = serverEmulator.playerIdentity(name);
            const identity = {
              serial: typeof msg.serial === 'string' && msg.serial ? msg.serial : base.serial,
              ip: typeof msg.ip === 'string' && msg.ip ? msg.ip : '127.0.0.1',
              rgscId: typeof msg.rgscId === 'string' && msg.rgscId ? msg.rgscId : base.rgscId,
            };

            if (world.events.rejectsConnection([identity.ip, identity.serial, name, Number(identity.rgscId), 'gta5'])) {
              log.info(`Connection from ${name} rejected by incomingConnection`);
              ws.send(JSON.stringify({ t: 'kick', reason: 'Connection rejected by the server (incomingConnection)' }));
              ws.close();
              return;
            }

            player = world.join(ws, name, identity);
            for (const m of pending.splice(0)) world.handle(player, m);
          });
        }
        if (msg.t !== 'hello')
          pending.push(msg);

        return;
      }
      world.handle(player, msg);
    });
    ws.on('close', () => {
      if (player && !player.destroyed) world.quit(player, 'disconnect', '');
    });
    ws.on('error', () => {
    });
  }

  if (fs.existsSync(clientPackagesDir)) {
    let timer: NodeJS.Timeout | undefined;
    try {
      const seen = new Map<string, string>();
      const stamp = (file: string) => {
        try {
          const st = fs.statSync(file);
          return `${st.mtimeMs}:${st.size}`;
        } catch {
          return 'missing';
        }
      };

      const changed = new Set<string>();
      fs.watch(clientPackagesDir, { recursive: true }, (_event, filename) => {
        if (!filename)
          return;

        const rel = String(filename);
        const now = stamp(path.join(clientPackagesDir, rel));
        const before = seen.get(rel);

        seen.set(rel, now);

        if (before === undefined && now !== 'missing') {
          const mtime = Number(now.split(':')[0]);
          if (mtime < watchStartedAt) return;
        } else if (before === now) 
          return;

        changed.add(rel.split(path.sep).join('/'));
        clearTimeout(timer);
        timer = setTimeout(() => {
          const list = [...changed];
          changed.clear();
          log.info(`client_packages changed (${list.slice(0, 3).join(', ')}${list.length > 3 ? ', ...' : ''}). Reloading clients...`);
          world.broadcastReload();
        }, 250);
      });

      const watchStartedAt = Date.now();
    } catch (e) {
      log.warn(`Could not watch client_packages: ${(e as Error).message}`);
    }
  } else {
    log.warn(`No client_packages/ folder in ${modDir}`);
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, () => resolve());
  });

  const url = `http://localhost:${opts.port}`;
  log.info(color.green(`Shadow Rage is running = ${color.bold(url)}`));

  if (fs.existsSync(path.join(MAP_DIR, 'terrain.json'))) 
    log.info('Map terrain: assets/build (pnpm map:build)');
  
  log.info(`Open several tabs to get several players, e.g. ${url}/?name=Alice and ${url}/?name=Bob`);
}
