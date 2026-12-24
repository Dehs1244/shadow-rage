import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

import { PACKAGE_PATH } from '@shadow-rage/shared';

const SCRIPT_EXT = new Set(['.js', '.json']);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const BRIDGE_TAG = '<script src="/__shadowrage/cef-bridge.js"></script>';

export function listClientFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    let entries: fs.Dirent[];

    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules')
        continue;

      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(full);
      }
      else if (SCRIPT_EXT.has(path.extname(e.name).toLowerCase())) {
        out.push(path.relative(root, full).split(path.sep).join('/'));
      }
    }
  };

  walk(root);
  return out.sort();
}

// Dehs: [TODO] cute classes for middleware.
export function createPackageMiddleware(root: string) {
  const rootResolved = path.resolve(root);

  return (req: IncomingMessage, res: ServerResponse): boolean => {
    const url = req.url ?? '';
    if (!url.startsWith(PACKAGE_PATH)) {
      return false;
    }

    let rel: string;

    try {
      rel = decodeURIComponent(url.slice(PACKAGE_PATH.length).split(/[?#]/)[0]);
    } catch {
      res.writeHead(400).end('bad url');
      return true;
    }

    let file = path.resolve(rootResolved, rel);
    if (file !== rootResolved && !file.startsWith(rootResolved + path.sep)) {
      res.writeHead(403).end('forbidden');
      return true;
    }

    try {
      if (fs.statSync(file).isDirectory()) {
        file = path.join(file, 'index.html');
      }
    } catch {}

    if (!fs.existsSync(file)) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end(`Not found in client_packages: ${rel}`);
      return true;
    }

    const ext = path.extname(file).toLowerCase();
    const headers = {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    };

    if (ext === '.html' || ext === '.htm') {
      let html = rewritePackageUrls(fs.readFileSync(file, 'utf8'));
      const head = /<head[^>]*>/i.exec(html);
      html = head
        ? html.slice(0, head.index + head[0].length) + BRIDGE_TAG + html.slice(head.index + head[0].length)
        : BRIDGE_TAG + html;
      res.writeHead(200, headers).end(html);
      return true;
    }
    
    const dest = String(req.headers['sec-fetch-dest'] ?? '');
    if (ext === '.css' || (ext === '.js' && (dest === 'script' || dest === 'worker'))) {
      res.writeHead(200, headers).end(rewritePackageUrls(fs.readFileSync(file, 'utf8')));
      return true;
    }
    
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
    return true;
  };
}

export function rewritePackageUrls(text: string): string {
  return text.replace(/(?:https?:)?\/\/package\/|package:\/\//gi, PACKAGE_PATH);
}
