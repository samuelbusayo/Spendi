# Spendi

## Download

[Download Spendi for Android](https://github.com/samuelbusayo/Spendi/releases/latest/download/Spendi.apk) · scan:

<img src="docs/download-qr.png" width="180" alt="QR code to download Spendi">

Built by GitHub Actions; see [docs/RELEASE.md](docs/RELEASE.md).

**iPhone, iPad and desktop:** Spendi also runs as an installable web app (PWA). Build with `npm run web:build`; see [docs/WEB.md](docs/WEB.md).


An Android-first, offline Expo / React Native / TypeScript app. A1 and A2 provide the navigation shell and local ledger. No sample financial records are seeded.

## Run

Use Node 22.14+ and npm. Install dependencies with `npm ci`, then `npm start`. Open the project in an Expo Go version compatible with the SDK in package.json, or use an Android development build. `npm run android` opens a connected emulator/device. The database is native SQLite; a web preview is not a substitute for Android storage testing.

`npm run check` runs strict TypeScript checks and integration tests. `npx expo export --platform android` verifies the Metro bundle without requiring an Android SDK.

## AI stories (optional)

Insights works offline. For AI gists and chat, run the Insights API, which holds the OpenAI key so it never ships in the app:

1. Copy `server/.env.example` to `server/.env` and set `OPENAI_API_KEY` (and optionally `OPENAI_MODEL`, `OPENAI_CHAT_MODEL`, `OPENAI_REASONING_EFFORT`).
2. Run `npm run server` (port 8787).
3. Start the app with `EXPO_PUBLIC_SPENDI_AI_URL` set: `http://10.0.2.2:8787` for the Android emulator, `http://localhost:8787` for the web preview, or your HTTPS deployment. Plain HTTP is only accepted for localhost and LAN addresses. If you set `SPENDI_APP_KEY` on the server, set the same value in `EXPO_PUBLIC_SPENDI_APP_KEY`.
4. In Insights, turn on "AI stories and chat".

### Hosting on Cloudflare Workers

`server/worker.ts` runs the same handler on Workers. It stores nothing; the key is a Cloudflare secret.

1. `npx wrangler@4 login`, then `npx wrangler@4 secret put OPENAI_API_KEY --config server/wrangler.toml` (and `SPENDI_APP_KEY` if used).
2. `npm run worker:deploy`. The URL is printed, e.g. `https://spendi-insights.<subdomain>.workers.dev`.
3. Build the app with `EXPO_PUBLIC_SPENDI_AI_URL` set to that URL.
4. Optional auto-deploy: add `CLOUDFLARE_API_TOKEN` (template "Edit Cloudflare Workers") and `CLOUDFLARE_ACCOUNT_ID` as GitHub Actions secrets. `.github/workflows/deploy-worker.yml` then runs `npm run check` and deploys on pushes to `main` that touch `server/` or `src/insights/`.

Models, CORS origins and limits are `[vars]` in `server/wrangler.toml`. Local testing: put `OPENAI_API_KEY=...` in `server/.dev.vars` (git-ignored) and run `npm run worker:dev` (port 8787).

## App foundation

- `App.tsx`: typed Home, Transactions, Plan, AI Chat and Settings tabs. Plan and Chat describe their upcoming functionality.
- `src/domain/types.ts`: shared JSON candidate, stored record, result and ledger interfaces.
- `src/db/migrations.ts`: ordered, transactional migrations using SQLite `user_version`. Newer schemas fail safely; no destructive reset.
- `src/db/connection.ts`: one serialized SQLite connection, including reads, to prevent unrelated queries from entering a batch transaction. Foreign keys remain enabled on the same connection.
- `src/db/ledger.ts`: profile-scoped writes, account creation and queries. The guest and manual source are created once and recovered at startup.
- `src/ui/ManualEntry.tsx`: decimal amount validation, account selection/creation, Lagos date, direction, purpose, optional narration/category/reference, guarded submission and visible errors.

SQLite stores profiles, accounts, sources, transactions, transaction source evidence, reviews, bills, goals, contributions and preferences. WAL and foreign keys are enabled. The A1/A2 ledger needs no network access at runtime. App storage survives process restarts; clearing app data or uninstalling removes it. Android backup is disabled. The ledger stores no tokens, raw messages, bank credentials or API keys.

## Shared save boundary

Use the singleton `LocalSession.ledger` returned by `openLocalSession()`:

```ts
const result = await ledger.saveBatch(profileId, candidates);
```

`LocalSession.db` exposes the same serialized connection for source, preference and planning repositories. Use its `transactionAsync(tx => ...)` method for atomic operations, and run every query in that callback through `tx`. Do not open a second connection or call the outer queued connection inside its transaction callback.

Screens can use `useLedgerData()` from `src/ui/LedgerContext.ts` for the active session, current entries/accounts, manual-entry action and refresh/error state. Call `refresh()` after successful edits or imports so mounted screens update together.

Every candidate has `sourceId`, `sourceKey`, `accountId`, `date`, `direction`, `amountKobo`, `currency`, `status`, `reference`, `narration`, `purpose` and `category`. Unknown optional information is explicitly `null`. `amountKobo` must be a positive safe integer. Currency is a three-letter uppercase code. Dates are valid `YYYY-MM-DD` Lagos dates or ISO instants with explicit offsets, converted to Africa/Lagos dates. Sources and accounts must belong to the supplied profile; account currency must agree.

`saveBatch` resolves only after commit. It returns `added`, `matched`, `review`, `rejected`, supporting transaction IDs and indexed rejection reasons. `review` is a subset of added records, not an extra transaction count. Invalid candidates are rejected individually; all accepted writes and their evidence/reviews commit together. A database failure rolls back the entire call and throws. An empty batch returns zero counts for an existing profile. Callers must advance source sync cursors only after this promise succeeds and handle rejected rows before advancing past them.

The `(profileId, sourceId, sourceKey)` key is idempotent. Replays return the saved ID and preserve corrections. Distinct source keys remain distinct even for identical amounts and dates. **Cross-source matching and uncertain-match reconciliation are B2**, not implemented in A2. Source keys must be stable, unique within a source and free of raw message bodies. Only canonical fields are persisted; arbitrary adapter payload fields are not stored.

Missing narration, direction, status, purpose or account creates unresolved review reasons. Review editing is A4. Home currently shows exact posted credit/debit activity, grouped by currency, with incomplete-coverage wording. Pending, failed, reversed and unknown-status entries remain visible but are excluded from those activity totals. These are not classified spending totals, balances or safe-to-spend calculations; `getSummary` and A3–A6 remain future work.

## Validation boundaries

A1/A2 verification on 12 December 2026: `npm run check` passed strict workspace TypeScript checking and all 13 SQLite tests. `npx expo install --check` passed. `npx expo export --platform android` produced the Android Hermes bundle. Android device/lifecycle checks remain unverified; no live SMS/Gmail connection is claimed by this foundation work.

Tests use real temporary SQLite files through Node's SQLite driver and exercise the production connection queue, migrations and repository. This verifies persistence across database close/reopen, deduplication, foreign keys, isolation, review creation, exact money/date handling and rollback. It does not verify the Expo native bridge or Android lifecycle.

Device acceptance: open offline, add an entry, force-stop and reopen; confirm one saved record. Repeat the same source key through the API; confirm one record. Add two identical manual purchases; confirm two records. Check all five tabs, keyboard and hardware-back behavior, and verify airplane-mode entry. Live Android SMS/Gmail/imports are outside A1/A2 and are not connected. The later financial scenarios in DEMO-CHECKS.md require B1/B2 and A3–A6 and have not been claimed as passing.

## Google sign-in and Gmail permission on Android

For Google identity and optional bank-alert capture via Composio, follow [the setup guide](docs/COMPOSIO.md). The Worker serves the same privacy policy shown in the app at `/privacy`.

### Legacy direct mode (no mail Worker URL)


Register Android OAuth clients for both package names (`com.spendi.app` and `com.spendi.app.demo`) with the signing certificate in the same Google Cloud project. Enable the Gmail API and add test accounts while the project is in testing. The Android flows require Google Play services. Neither needs a Web client ID or client secret.

For local sign-in, the Android module requests account selection with OpenID, email and profile scopes. It fetches [Google UserInfo](https://developer.android.com/identity/authorization) using the token from Play services and requires a verified email and subject. Only profile details go to JavaScript. Google profiles are keyed by subject and stay separate from password accounts with the same address. Gmail read access is requested separately after bank setup. Verify cancellation, a returning user, multiple Google accounts, denied permission and first sync on a signed Android build. The local web preview uses sample data and no Google services.
