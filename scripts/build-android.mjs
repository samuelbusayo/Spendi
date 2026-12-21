#!/usr/bin/env node
// Builds a standalone (no Metro) Android APK for one variant.
//   npm run build:demo   -> builds/Spendi-Demo.apk  (com.spendi.app.demo, seeded sample history + live Gmail)
//   npm run build:live   -> builds/Spendi.apk       (com.spendi.app, data only from the user)
// Options: --prebuild (regenerate android/ first), --abis=a,b or --all-abis (default arm64-v8a only).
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
const fontFamily = join(root, 'android', 'app', 'src', 'main', 'res', 'font', 'xml_manrope.xml');
if (flags.has('--prebuild') || !existsSync(fontFamily) || !existsSync(gradle) || !readFileSync(gradle, 'utf8').includes('spendi-variants')) {
  run('npx expo prebuild --platform android --no-install');
}

try {
  writeFileSync(variantFile, original.replace(line, `export const APP_VARIANT: 'live' | 'demo' = '${variant}';`));
  const gradlew = `"${join(root, 'android', process.platform === 'win32' ? 'gradlew.bat' : 'gradlew')}"`;
  // --abis=arm64-v8a,armeabi-v7a picks CPU types; --all-abis builds every one; default arm64 only.
  const chosen = process.argv.slice(3).find(arg => arg.startsWith('--abis='))?.slice(7);
  if (chosen && !/^[a-z0-9_-]+(,[a-z0-9_-]+)*$/.test(chosen)) throw new Error('Invalid --abis list');
  const abis = flags.has('--all-abis') ? '' : ` -PreactNativeArchitectures=${chosen ?? 'arm64-v8a'}`;
  // These sideload builds need Room's reflectively created WorkDatabase_Impl constructor.
  // Override the Expo template's R8 setting for both variants, including after prebuild.
  const packaging = '-Pandroid.enableMinifyInReleaseBuilds=false -Pandroid.enableShrinkResourcesInReleaseBuilds=false';
  run(`${gradlew} app:assembleRelease -x lint -x test --build-cache ${packaging} -PspendiVariant=${variant}${abis}`, join(root, 'android'));
} finally {
  writeFileSync(variantFile, original); // keep the committed default
}

const apk = join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
mkdirSync(join(root, 'builds'), { recursive: true });
const out = join(root, 'builds', variant === 'demo' ? 'Spendi-Demo.apk' : 'Spendi.apk');
copyFileSync(apk, out);
console.log(`\nBuilt ${variant} APK: ${out}`);
