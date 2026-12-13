// Expo config plugin: survives `expo prebuild` so the two Android builds stay buildable.
// - Gradle property `spendiVariant=demo` gives the demo build its own app id
//   (com.spendi.app.demo) and launcher name ("Spendi Demo"), so both can be
//   installed side by side. `live` (default) keeps com.spendi.app / "Spendi".
// - Copies the developer's debug keystore (the one whose SHA-1 is registered
//   with Google for Gmail) over the template keystore Expo generates.
// - Writes android/local.properties when the Android SDK is in its usual place.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { withAppBuildGradle, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const MARK = '// spendi-variants';
const PACKAGING_MARK = '// spendi-packaging';

function withVariantGradle(config) {
  return withAppBuildGradle(config, cfg => {
    let src = cfg.modResults.contents;
    if (!src.includes(PACKAGING_MARK)) {
      // Google auth/api-client jars each ship these files; Android packaging rejects duplicates.
      src = src.replace(/(\nandroid\s*\{)/, `$1\n    ${PACKAGING_MARK}\n    packaging { resources { excludes += ['META-INF/INDEX.LIST', 'META-INF/DEPENDENCIES'] } }`);
    }
    cfg.modResults.contents = src;
    if (src.includes(MARK)) return cfg;
    src = src.replace(/(\n\s*defaultConfig\s*\{)/, `\n${MARK}\ndef spendiVariant = (findProperty('spendiVariant') ?: 'live').toString()\nif (!['live', 'demo'].contains(spendiVariant)) throw new GradleException("spendiVariant must be live or demo")\n$1`);
    src = src.replace(/(\n(\s*)versionName [^\n]+\n)/, `$1$2manifestPlaceholders = [spendiAppName: spendiVariant == 'demo' ? 'Spendi Demo' : 'Spendi']\n$2if (spendiVariant == 'demo') applicationIdSuffix '.demo'\n`);
    if (!src.includes('spendiAppName')) throw new Error('withSpendiVariants: could not patch defaultConfig');
    cfg.modResults.contents = src;
    return cfg;
  });
}

function withVariantLabel(config) {
  return withAndroidManifest(config, cfg => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app) app.$['android:label'] = '${spendiAppName}';
    return cfg;
  });
}

function sdkDir() {
  const candidates = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    path.join(os.homedir(), 'Library', 'Android', 'sdk'), path.join(os.homedir(), 'Android', 'Sdk')];
  return candidates.find(dir => dir && fs.existsSync(dir));
}

function withLocalFiles(config) {
  return withDangerousMod(config, ['android', async cfg => {
    const root = cfg.modRequest.platformProjectRoot;
    const keystore = process.env.SPENDI_KEYSTORE || path.join(os.homedir(), '.android', 'debug.keystore');
    if (fs.existsSync(keystore)) fs.copyFileSync(keystore, path.join(root, 'app', 'debug.keystore'));
    else console.warn(`withSpendiVariants: ${keystore} not found; Gmail sign-in needs the registered keystore.`);
    const props = path.join(root, 'local.properties');
    const sdk = sdkDir();
    if (!fs.existsSync(props) && sdk) fs.writeFileSync(props, `sdk.dir=${sdk.replace(/\\/g, '\\\\').replace(/:/g, '\\:')}\n`);
    return cfg;
  }]);
}

module.exports = config => withLocalFiles(withVariantLabel(withVariantGradle(config)));
