import { PACKAGE_PATH } from '@shadow-rage/shared';
import type { Runtime } from './runtime'

import { ShadowRagePaths } from '../utils/path';

type CachedModule = { exports: any };
type Cache = Map<string, CachedModule>;

type Sources = Map<string, string>;

function resolve(specification: string, fromDir: string, sources: Sources) {
  const s = specification
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^client_packages\//, '');

  const bases = [ShadowRagePaths.normalize(s), ShadowRagePaths.normalize(`${fromDir}/${s}`)];

  for (const base of bases) {
    for (const suffix of ['', '.js', '/index.js', '.json']) {
      if (sources.has(base + suffix)) return base + suffix;
    }
  }

  return null;
}

function run(file: string, cache: Cache, sources: Sources, rt: Runtime) {
  const cached = cache.get(file);

  if (cached)
    return cached.exports;

  const module: CachedModule = { exports: {} as any };
  cache.set(file, module);

  const src = sources.get(file)!;
  if (file.endsWith('.json')) {
    module.exports = JSON.parse(src);
    return module.exports;
  }

  const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';

  const initial = module.exports;
  let reassigned: any = initial;
  const capture = (v: any) => {
    reassigned = v;
  };

  // Dehs: eslint-disable-next-line @typescript-eslint/no-implied-eval.
  const fn = new Function(
    'exports',
    'require',
    'module',
    '__filename',
    '__dirname',
    'mp',
    '__shadowrageCaptureExports',
    `${src}\n;__shadowrageCaptureExports(exports);\n//# sourceURL=client_packages/${file}`,
  );

  fn.call(initial, initial, require, module, file, dir, rt.mp, capture);
  if (module.exports === initial && reassigned !== initial) module.exports = reassigned;
  return module.exports;
}

function require(specification: string, dir: string, sources: Sources, moduleCache: Cache, rt: Runtime) {
  const resolved = resolve(String(specification), dir, sources);

  if (!resolved)
    throw new Error(`Cannot find module '${specification}' (required from client_packages/${specification})`);

  return run(resolved, moduleCache, sources, rt);
}

export namespace ShadowRageClientLoader {
  export async function loadClientPackagesAsync(rt: Runtime, files: string[]): Promise<boolean> {
    const sources: Sources = new Map<string, string>();

    await Promise.all(
      files.map(async (f) => {
        try {
          const url = PACKAGE_PATH + f.split('/').map(encodeURIComponent).join('/');
          const res = await fetch(url, { cache: 'no-store' });

          if (res.ok) 
            sources.set(f, await res.text());
          else 
            rt.devlog.issue('error', `Could not download client_packages/${f} (HTTP ${res.status})`);
        } catch (e) {
          rt.devlog.issue('error', `Could not download client_packages/${f}: ${String(e)}`);
        }
      }),
    );

    if (!sources.has('index.js')) {
      rt.devlog.issue('error', 'client_packages/index.js not found — no client scripts were run');
      return false;
    }

    const cache: Cache = new Map<string, { exports: any }>();

    const g = globalThis as any;
    if (g.global === undefined) 
      g.global = globalThis;

    g.mp = rt.mp;
    g.require = (spec: string) => {
      const resolved = resolve(String(spec), '', sources);
      if (!resolved)
        throw new Error(`Cannot find module '${spec}' (global require)`);

      return run(resolved, cache, sources, rt);
    };

    await runModOverrides(rt);

    try {
      run('index.js', cache, sources, rt);
    } catch (e) {
      rt.reportError('client_packages (script load)', e);
    }
    return true;
  }

  async function runModOverrides(rt: Runtime): Promise<void> {
    let src: string;

    try {
      // Dehs: [TODO] migrate __shadowrage to api client.
      const res = await fetch('/__shadowrage/mod-overrides.js', { cache: 'no-store' });
      if (res.status !== 200) return;
      src = await res.text();
    } catch {
      return;
    }

    const api = {
      natives: {
        override(name: string, fn: (...args: any[]) => unknown) {
          if (typeof fn !== 'function') throw new TypeError(`shadowrage.natives.override("${name}"): not a function`);
          rt.nativeOverrides.set(String(name), fn);
        },
      },
      mp: rt.mp,
      devlog: (text: string) => rt.devlog.issue('info', `[shadow-rage.client.js] ${text}`),
    };
    
    try {
      // Dehs: eslint-disable-next-line @typescript-eslint/no-implied-eval.
      new Function('shadowrage', 'ragelab', 'mp', `${src}
      //# sourceURL=shadow-rage.client.js`)(api, api, rt.mp);
      rt.devlog.issue('info', `shadow-rage.client.js loaded (${rt.nativeOverrides.size} native override(s))`);
    } catch (e) {
      rt.reportError('shadow-rage.client.js', e);
    }
  }
}