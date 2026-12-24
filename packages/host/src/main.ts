import { execSync, fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { color, log } from './log';
import { startHost } from './server';

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    mod: { 
      type: 'string', 
      short: 'm' 
    },

    port: { 
      type: 'string', 
      short: 'p' 
    },

    'no-watch': { 
      type: 'boolean' 
    },

    'no-prebuild': { 
      type: 'boolean' 
    },

    help: { 
      type: 'boolean', 
      short: 'h' 
    },
  },

  allowPositionals: true,
  strict: false,
});

if (values.help) {
  console.log(`
Shadow Rage - RAGE MP emulator

Usage: pnpm dev [--mod <server-folder>] [--port <port>] [--no-watch] [--no-prebuild]

  --mod, -m     RAGE server folder containing packages/ and client_packages/.
                (default: examples/test-mod)

  --port, -p    HTTP port for the browser client (default: 22080).
  
  --no-watch    don't restart the host when server packages change.
  
  --no-prebuild skip the mod's "prebuild" command from shadow-rage.json.
`);
  process.exit(0);
}

const modDir = path.resolve(
  process.cwd(),
  typeof values.mod === 'string' ? values.mod : path.join(REPO_ROOT, 'examples', 'test-mod'),
);

const port = Number(values.port ?? 22080) || 22080;

if (!fs.existsSync(modDir)) {
  log.error(`Mod folder not found: ${modDir}`);
  process.exit(1);
}

if (!process.env.SHADOWRAGE_CHILD && !values['no-prebuild']) 
  runPrebuild(modDir);

if (process.env.SHADOWRAGE_CHILD || values['no-watch']) {
  startHost({ modDir, port }).catch((e) => {
    log.error(e);
    process.exit(1);
  });
} else {
  supervise();
}

function supervise(): void {
  let child: ChildProcess | null = null;
  let restarting = false;

  const start = () => {
    child = fork(fileURLToPath(import.meta.url), process.argv.slice(2), {
      env: { ...process.env, SHADOWRAGE_CHILD: '1' },
      execArgv: process.execArgv,
      stdio: 'inherit',
    });

    const startedAt = Date.now();
    child.on('exit', (code) => {
      child = null;
      if (restarting) {
        restarting = false;
        start();
      } else if (code === 0) {
        quickExits = Date.now() - startedAt < 15000 ? quickExits + 1 : 0;
        if (quickExits >= 3) {
          log.error('Server code exited 3 times right after starting. Waiting for file changes…');
          quickExits = 0;
          return;
        }
        log.info(color.yellow('Server code exited (code 0); restarting like a server restart wrapper…'));
        setTimeout(start, 1000);
      } else {
        log.error(`Host exited with code ${code}. Waiting for file changes…`);
      }
    });
  };

  let quickExits = 0;

  const restart = () => {
    log.info(color.yellow('Server code changed; restarting host...'));
    if (child) {
      restarting = true;
      child.kill();
    } else {
      start();
    }
  };

  let timer: NodeJS.Timeout | undefined;
  const watchTargets = [path.join(modDir, 'packages'), path.join(modDir, 'conf.json')];
  for (const target of watchTargets) {
    if (!fs.existsSync(target)) continue;
    try {
      fs.watch(target, { recursive: true }, (_ev, file) => {
        const f = String(file ?? '');
        if (f.includes('node_modules') || f.includes('.git')) return;
        clearTimeout(timer);
        timer = setTimeout(restart, 300);
      });
    } catch (e) {
      log.warn(`Could not watch ${target}: ${(e as Error).message}`);
    }
  }

  const shutdown = () => {
    child?.kill();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  start();
}

//Dehs: [TODO] separate to file with configuration.
function runPrebuild(dir: string): void {
  const file = path.join(dir, 'shadow-rage.json');

  if (!fs.existsSync(file)) 
    return;

  let cmd: unknown;
  try {
    cmd = JSON.parse(fs.readFileSync(file, 'utf8')).prebuild;
  } catch (e) {
    log.warn(`shadow-rage.json is not valid JSON: ${(e as Error).message}`);
    return;
  }

  if (typeof cmd !== 'string' || !cmd.trim()) 
    return;

  log.info(`Prebuild (shadow-rage.json): ${color.bold(cmd)}`);
  
  const t0 = Date.now();
  try {
    execSync(cmd, { cwd: dir, stdio: 'inherit' });
    log.info(color.green(`Prebuild done in ${((Date.now() - t0) / 1000).toFixed(1)} s`));
  } catch {
    log.error('Prebuild failed (see output above). Starting anyway with the current client_packages; use --no-prebuild to skip it.');
  }
}
