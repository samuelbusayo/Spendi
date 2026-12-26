# Spendi on the web (installable PWA)

The web build runs the same app as Android, so iPhone, iPad and desktop users can use Spendi from a browser and add it to their Home Screen. The ledger is stored privately in the browser (SQLite as WebAssembly on the Origin Private File System). Nothing is uploaded.

## Build and try it

```sh
npm run web:build      # exports to dist-web/ with the service worker and _headers
npm run web:serve      # http://localhost:8090 with production headers
```

`npm run web` still opens the **design preview** (sample data, simulated sign-in). The installable app is selected at build time with `EXPO_PUBLIC_SPENDI_TARGET=pwa`, which `web:build` sets.

To test on an iPhone, the page must be served over **HTTPS**: service workers, Home Screen install and private storage need a secure context. Use a deployment or an HTTPS tunnel. `npm run web:serve -- --host` exposes plain HTTP on your network, which is only good for layout checks.

## Deploying

Host `dist-web/` on any static host that can send response headers. `dist-web/_headers` (Cloudflare Pages and Netlify format) sets:

- `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. The browser ledger needs these (SharedArrayBuffer). Safari supports `require-corp`, not `credentialless`.
- A Content Security Policy. If `EXPO_PUBLIC_SPENDI_AI_URL` is set (in `.env` or the shell) at build time, its origin is added to `connect-src` for the optional Insights API. Add the web origin to the API's CORS origins in `server/wrangler.toml`.
- `no-cache` on `index.html`, `sw.js` and the manifest, and long caching on hashed bundles.

Cloudflare Pages example (run it yourself; it publishes the site): `npx wrangler@4 pages deploy dist-web --project-name spendi`.

If a host cannot send headers (for example GitHub Pages), the service worker adds the isolation headers and the page reloads once. Prefer real headers.

## What differs from Android

| Feature | Web |
| --- | --- |
| Email account, recovery code, guest | Yes, stored in this browser |
| Manual entries, review, budgets, Insights | Yes |
| Statement import (PDF/CSV) | Yes, read in the browser |
| Offline | Yes, after the first visit |
| App lock | Six-digit PIN. No biometrics |
| Google sign-in, Gmail alert capture | No. Shown as Android-only |
| Device notifications, background checks, widget, Home Screen cards | No |

## iPhone and iPad notes

- Install: Share → **Add to Home Screen** → keep **Open as Web App** on. Settings → **Install app** shows the steps, and a one-time sheet suggests it on first visit.
- A Home Screen web app has **its own storage**, separate from Safari. Records made in a Safari tab do not move into the installed app, so the app asks people to install before they add records.
- Safari may clear storage for websites that have not been opened for 7 days. Home Screen apps are exempt. The app also asks for persistent storage.
- Requires iOS/iPadOS 16.4 or later (OPFS sync access in workers). Private Browsing may block storage; the app then explains how to continue.
- Only one tab or window can hold the ledger at a time. A second tab shows "Spendi is open elsewhere".

## Files

- `App.web.tsx` picks the preview or the installable app.
- `src/root/SpendiApp.tsx` is the shared app root (Android `App.tsx` re-exports it).
- `src/web/` contains the storage gate, install guidance and browser helpers.
- `public/index.html`, `public/manifest.webmanifest` and `public/icons/` hold the web shell. The icons are generated from `assets/icon.png`.
- `web/sw.js` and `web/_headers` are templates. `scripts/build-web.mjs` fills in the file list, version and API origin.
