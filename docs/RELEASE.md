# Releasing the Spendi Android app

GitHub Actions (`.github/workflows/android-release.yml`) builds the **live** app (never the demo)
on every push to `main` or `android-demo-live-builds`, or on demand from the Actions tab, and
publishes it as a GitHub Release.

**Permanent download link** (always the newest build):
https://github.com/samuelbusayo/Spendi/releases/latest/download/Spendi.apk

![Scan to download Spendi](download-qr.png)

`download-qr.png` / `download-qr.svg` point to that link, so the QR code never needs regenerating.

## One-time setup

Gmail sign-in only works when the APK is signed with the key whose SHA-1 is registered in the
Google Cloud Android OAuth client for `com.spendi.app`. The workflow refuses to build without it.

1. Base64-encode that keystore (`base64 -w0 debug.keystore`).
2. GitHub → **Settings → Secrets and variables → Actions → New repository secret**.
3. Name `ANDROID_KEYSTORE_BASE64`, paste the value, **Add secret**.
4. Optional: variable `SPENDI_AI_URL` to point the app at a different Insights server.

Then **Actions → Android release → Run workflow** (or push a commit).

## Installing

Open the link or scan the QR code on an Android 7.0+ phone, download `Spendi.apk`, open it and
allow **Install unknown apps** if asked. Updates install over the previous version.

For the split Google login and Composio flow, configure the Worker and Android variables in [COMPOSIO.md](COMPOSIO.md). Test login and Gmail authorization separately. Legacy direct Gmail builds in Google testing mode need authorized test accounts.
