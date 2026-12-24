# Android sign-in and Gmail bank alerts

Use separate test and production credentials. No Composio credentials, Google secrets or provider tokens belong in the app. The PWA and the design preview do not connect.

## Worker

1. In the Google identity project register the Android package and signing SHA-1 and create a Web OAuth client for the server exchange. Configure only openid, email and profile. Keep the existing Android client registration and signing keys consistent. Check Google client registration conflicts before moving projects.
2. In a dedicated Composio project create a private Gmail OAuth configuration. Request gmail.readonly alone where supported. Inspect actual consent with a disposable test inbox. If a managed app requires broader grants, the Worker still issues only Gmail GET requests. The credential itself remains broader. Disable unrelated integrations, triggers and agent access. Review logging and retention before using customer mail.
3. Create D1 with `npx wrangler d1 create spendi-mail`. Add the returned database ID to server/wrangler.toml.

```toml
[[d1_databases]]
binding = "MAIL_DB"
database_name = "spendi-mail"
database_id = "<returned database ID>"
```

4. Run `npx wrangler d1 execute spendi-mail --remote --file server/mail.sql --config server/wrangler.toml`. Set each of GOOGLE_CLIENT_ID (Web client), GOOGLE_CLIENT_SECRET, COMPOSIO_API_KEY and GMAIL_AUTH_CONFIG using `npx wrangler secret put NAME --config server/wrangler.toml`. The last value is the Gmail auth configuration ID. Use `npm run worker:deploy` when ready. Keep request bodies, authorization headers and provider responses out of logs.
5. Confirm GET /privacy is publicly accessible, review the policy against the actual plan and provider terms, configure a monitored support contact and link the policy on the product site and Google consent screen. The existing Node insights development server does not serve these routes.

## Android

Set EXPO_PUBLIC_SPENDI_MAIL_URL to the HTTPS Worker origin, without /mail, and EXPO_PUBLIC_GOOGLE_CLIENT_ID to the same Web client ID. For Android release automation use repository variables SPENDI_MAIL_URL and GOOGLE_CLIENT_ID. Rebuild native code. An unset mail URL preserves the legacy direct integration. A configured build never falls back to direct Gmail after an error.

Existing Google profiles retain the Google subject key. Sign out and back in to establish the server session, then connect Gmail explicitly. Revoke obsolete direct permissions at Google. Password and guest profiles remain local and cannot authorize the Worker. No automatic email-based linking. One Composio inbox per Google identity. Starting another connection removes the old connection, even when the new attempt is cancelled. Return to Spendi within three minutes and confirm the address. Other devices must reconnect if the binding changes. Disconnect before clearing local data. Check Google connections separately.

## Acceptance

- Test both a returning and new Google identity, cancellation, offline entry, expired sessions and Google Workspace restrictions. Confirm login does not request Gmail.
- Confirm a different inbox, deny consent, cancel confirmation, revoke at Google and retry. Check the disconnected state on another device. Test signing out during sync.
- Check actual Composio requests using synthetic mail. Expect only Gmail profile, list and message GETs. The Worker owns the search and checks a metadata response before reading each candidate body. No arbitrary tool, message lookup, attachment download or Gmail mutation is exposed.
- Test blank subjects, marketing messages, OTPs, wrong domains, account endings, pagination, rate limits and duplicate replay. Search terms, the 30-day window and attachment exclusion can miss alerts. The device applies existing registered-account matching. A search match can include unrelated bank content before filtering. Keep manual entry and statement imports available.
- Confirm the Composio project supports the v3.1 connected account link and proxy endpoints, the Gmail profile call and Google consent scope. Test removal and provider log retention. Do not use live bank mail for initial testing.
