// Serves dist-web/ with the same headers as production (from dist-web/_headers).
//   npm run web:serve            → http://localhost:8090
//   npm run web:serve -- --host  → also on your network (service workers and storage
//                                  need HTTPS there; use an HTTPS tunnel or a deploy for iPhone)
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist-web', import.meta.url));
if (!existsSync(join(root, 'index.html'))) {
  console.error('dist-web is missing. Run npm run web:build first.');
  process.exit(1);
}
const port = Number(process.env.PORT) || 8090;
const host = process.argv.includes('--host') ? '0.0.0.0' : '127.0.0.1';

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
};

// Minimal _headers parser: a path pattern line, then indented "Name: value" lines.
const rules = [];
for (const line of readFileSync(join(root, '_headers'), 'utf8').split(/\r?\n/)) {
  if (!line.trim() || line.trimStart().startsWith('#')) continue;
  if (!/^\s/.test(line)) { rules.push({ pattern: line.trim(), headers: [] }); continue; }
  const at = line.indexOf(':');
  rules.at(-1)?.headers.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
}
const matches = (pattern, path) => pattern.endsWith('*') ? path.startsWith(pattern.slice(0, -1)) : pattern === path;

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  let file = normalize(join(root, path));
  if (!file.startsWith(root + sep) && file !== root) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html'); // single-page app
  const served = '/' + file.slice(root.length + 1).split(sep).join('/');
  res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
  for (const rule of rules) {
    if (matches(rule.pattern, path) || matches(rule.pattern, served)) for (const [name, value] of rule.headers) res.setHeader(name, value);
  }
  res.removeHeader('Strict-Transport-Security'); // plain HTTP locally
  res.end(readFileSync(file));
}).listen(port, host, () => console.log(`Spendi web → http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`));
