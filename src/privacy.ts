export const managedMail=typeof process!=='undefined'&&!!process.env.EXPO_PUBLIC_SPENDI_MAIL_URL;
export const disclosure='Google may grant Composio full Gmail access, including sending and deleting mail, and may request contacts. Spendi only checks the inbox address and reads likely transaction alerts from your selected banks. It never uses contact or mail-writing functions.';
export const processing='Composio and Spendi’s Cloudflare service process matching emails, including financial details. Composio may log requests and results for up to one year. Return here after Google consent to confirm the inbox.';
export const privacyPolicy=`Spendi privacy policy · 22 December 2026

Your records
Spendi keeps profiles, bank names and account endings, imported transactions, balances, edits and preferences locally. Local passwords and recovery codes are verified on your device. Signing in on another device does not restore your ledger. Device security settings and backups may affect who can access it.

Google sign-in
Google provides your account identifier, verified email and profile details. Signing in alone does not read Gmail. In builds using Composio, Spendi’s Cloudflare Worker exchanges a one-time code with Google to verify identity. It discards Google tokens after verification. Cloudflare D1 holds a hashed identifier and hashed session credentials. Sessions expire after 30 days. Expired rows are removed on subsequent logins. Sign-out clears the device credential and attempts server revocation.

Optional Gmail capture on Android
${disclosure} ${processing} Composio stores and renews the Gmail authorization. Spendi stores a connection identifier linked to your hashed identifier in D1 until disconnection or replacement. The initial search covers the last 30 days. Sync can continue in the background. Searches use selected bank domains and transaction terms. Sender and subject checks reduce false matches but an unrelated bank email can still be processed. Spendi ignores attachments and does not request attachment downloads. Alert text, dates, senders, amounts, references, recipients and balances can pass through these services. Spendi does not save message bodies in its ledger or D1. Legacy direct Android connections use Google Play services with read-only Gmail permission and process alerts on the device.

Optional AI
With your permission, Spendi sends relevant summaries, merchant or recipient names, recent insights and chat input through Cloudflare to OpenAI for insights, chat or categorization. These can include details derived from Gmail. Connecting Gmail does not enable AI. Avoid entering sensitive information in chat. Network providers may process IP addresses and technical logs. Processing may take place outside your country.

Your choices
Use manual entries or statement imports without Gmail. In Transaction sources, disconnect Gmail and choose whether to remove imported records. Disconnect before signing out or clearing storage. If removal fails, retry and revoke Composio or Spendi at https://myaccount.google.com/connections. Revoking Google access does not erase past logs. Clearing app data removes local records and settings, not provider connections, exports or backups. Use the support contact shown on the Spendi Google consent screen for privacy requests.

Spendi uses Google data to provide the features you choose. We do not sell it, use it for advertising or train general AI models with it. Use and transfer of Google data follow the Google API Services User Data Policy, including Limited Use requirements.
https://developers.google.com/terms/api-services-user-data-policy
https://composio.dev/privacy
https://www.cloudflare.com/privacypolicy/
https://openai.com/policies/privacy-policy/`;
