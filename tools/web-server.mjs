// Static server for the RubbleSeek phone app (used behind `tailscale serve`): node web-server.mjs <root> <port>
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(process.argv[2]), port = +process.argv[3];
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm', '.data': 'application/octet-stream', '.hdr': 'application/octet-stream', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
http.createServer((q, r) => {
  let p; try { p = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { r.writeHead(400); return r.end(); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (f !== root && !f.startsWith(root + path.sep)) { r.writeHead(403); return r.end(); }
  fs.stat(f, (e, st) => {
    if (e || !st.isFile()) { r.writeHead(404, { 'Content-Type': 'text/plain' }); return r.end('404'); }
    r.writeHead(200, { 'Content-Type': T[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
    fs.createReadStream(f).pipe(r);
  });
}).listen(port, '127.0.0.1', () => console.log(new Date().toISOString(), 'serving', root, 'on 127.0.0.1:' + port));
