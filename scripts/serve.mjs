#!/usr/bin/env node
// Minimal static file server for dist/ (no dependencies). Binds to all interfaces so the LAN can reach it.
//   PORT=4173 node scripts/serve.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createGzip } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const PORT = +(process.env.PORT || 4173);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.gz': 'application/gzip', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };

http.createServer((req, res) => {
  let url, p;
  try {
    url = new URL(req.url, 'http://x');
    p = decodeURIComponent(url.pathname);
    if (p.includes('\0')) throw new Error();
  } catch { res.writeHead(400).end(); return; }
  let f = path.join(ROOT, p);
  if (f !== ROOT && !f.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
  if (p.endsWith('/')) f = path.join(f, 'index.html');
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) {
      // Unknown page paths (e.g. a pasted link with trailing junk like "/**") fall back to the home page; missing assets stay 404.
      const ext0 = path.extname(p).toLowerCase();
      if (!TYPES[ext0] || ext0 === '.html') {
        res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache' });
        fs.createReadStream(path.join(ROOT, 'index.html')).pipe(res);
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('404'); return;
    }
    const ext = path.extname(f).toLowerCase();
    const versioned = /^\/assets\/(index-[\w-]+\.(js|css)|(?:spacecraft|details)-[a-f0-9]{16}\.gz)$/.test(p)
      || (['.webp', '.svg'].includes(ext) && /^[a-f0-9]{16}$/.test(url.searchParams.get('v')));
    const headers = { 'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'no-cache' };
    const text = ['.html', '.js', '.css', '.json', '.svg'].includes(ext);
    if (text) headers.Vary = 'Accept-Encoding';
    const gzip = text && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (gzip) headers['Content-Encoding'] = 'gzip';
    res.writeHead(200, headers);
    const stream = fs.createReadStream(f);
    (gzip ? stream.pipe(createGzip()) : stream).pipe(res);
  });
}).listen(PORT, '0.0.0.0', () => {
  const lan = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${PORT}/`);
  console.log(`Deep Space Atlas serving dist/ on http://localhost:${PORT}/  LAN: ${lan.join(' ')}`);
});
