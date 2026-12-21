// Builds the installable web app (PWA) into dist-web/.
//   npm run web:build            then   npm run web:serve
// Set EXPO_PUBLIC_SPENDI_AI_URL to allow the optional Insights API in the page's CSP.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'dist-web');

// Expo reads .env for the bundle; read it here too so the CSP can allow the Insights API.
try { process.loadEnvFile(join(root, '.env')); } catch { /* optional */ }

rmSync(out, { recursive: true, force: true });
const env = { ...process.env, EXPO_PUBLIC_SPENDI_TARGET: 'pwa', NODE_ENV: 'production' };
const exported = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', 'dist-web', '--clear'], {
  cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32',
});
if (exported.status !== 0) process.exit(exported.status ?? 1);

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const skip = new Set(['sw.js', '_headers', 'metadata.json', 'files/Manrope-LICENSE.txt']);
const files = walk(out)
  .map(path => relative(out, path).split(sep).join('/'))
  .filter(path => !skip.has(path) && !path.endsWith('.map'))
  .sort();

const hash = createHash('sha256');
for (const file of files) hash.update(file).update(readFileSync(join(out, file)));
const version = hash.digest('hex').slice(0, 12);
const precache = ['/', ...files.map(file => '/' + file)];

const sw = readFileSync(join(root, 'web', 'sw.js'), 'utf8')
  .replace('__SPENDI_VERSION__', version)
  .replace('__SPENDI_PRECACHE__', JSON.stringify(precache));
writeFileSync(join(out, 'sw.js'), sw);

let connect = '';
if (process.env.EXPO_PUBLIC_SPENDI_AI_URL) {
  try { connect = new URL(process.env.EXPO_PUBLIC_SPENDI_AI_URL).origin; }
  catch { console.warn('EXPO_PUBLIC_SPENDI_AI_URL is not a valid URL; the Insights API stays blocked.'); }
}
const headers = readFileSync(join(root, 'web', '_headers'), 'utf8').replaceAll(' __CONNECT_SRC__', connect ? ' ' + connect : '');
writeFileSync(join(out, '_headers'), headers);

const bytes = files.reduce((sum, file) => sum + statSync(join(out, file)).size, 0);
console.log(`\nSpendi web ${version}: ${files.length} files, ${(bytes / 1024 / 1024).toFixed(1)} MB precached → dist-web/`);
