#!/usr/bin/env node
// Builds a standalone (no Metro) Android APK for one variant.
//   npm run build:demo   -> builds/Spendi-Demo.apk  (com.spendi.app.demo, seeded sample history + live Gmail)
//   npm run build:live   -> builds/Spendi.apk       (com.spendi.app, data only from the user)
// Options: --prebuild (regenerate android/ first), --all-abis (default arm64-v8a only).
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const variant = process.argv[2];
if (variant !== 'demo' && variant !== 'live') {
  console.error('Usage: node scripts/build-android.mjs <demo|live> [--prebuild] [--all-abis]');
  process.exit(1);
}
const flags = new Set(process.argv.slice(3));
const root = process.cwd();
const run = (cmd, cwd = root) => { console.log(`\n> ${cmd}`); execSync(cmd, { cwd, stdio: 'inherit', env: process.env }); };

const variantFile = join(root, 'src', 'variant.ts');
const original = readFileSync(variantFile, 'utf8');
const line = /export const APP_VARIANT: 'live' \| 'demo' = '(live|demo)';/;
if (!line.test(original)) throw new Error('src/variant.ts does not have the expected APP_VARIANT line');

const gradle = join(root, 'android', 'app', 'build.gradle');
if (flags.has('--prebuild') || !existsSync(gradle) || !readFileSync(gradle, 'utf8').includes('spendi-variants')) {
  run('npx expo prebuild --platform android --no-install');
}

try {
  writeFileSync(variantFile, original.replace(line, `export const APP_VARIANT: 'live' | 'demo' = '${variant}';`));
  const gradlew = `"${join(root, 'android', process.platform === 'win32' ? 'gradlew.bat' : 'gradlew')}"`;
  const abis = flags.has('--all-abis') ? '' : ' -PreactNativeArchitectures=arm64-v8a';
  run(`${gradlew} app:assembleRelease -x lint -x test --build-cache -PspendiVariant=${variant}${abis}`, join(root, 'android'));
} finally {
  writeFileSync(variantFile, original); // keep the committed default
}

const apk = join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
mkdirSync(join(root, 'builds'), { recursive: true });
const out = join(root, 'builds', variant === 'demo' ? 'Spendi-Demo.apk' : 'Spendi.apk');
copyFileSync(apk, out);
console.log(`\nBuilt ${variant} APK: ${out}`);
