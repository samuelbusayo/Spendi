# Spendi — Android implementation guide

Follow the six stages in [ROADMAP.md](ROADMAP.md). Start with A1 and A2. Once the ledger accepts manual entries, models can work in parallel. A owns the app and calculations, B owns imports and matching, C owns accounts, coaching and notifications.

## Shared interfaces

- Each source emits JSON with a source key, account, date, direction, positive integer kobo amount, currency, status, reference, narration, purpose and category. Leave unknown fields null. Use Africa/Lagos dates.
- `saveBatch(profileId, candidates)` reconciles and writes atomically. Return added, matched, review and rejected counts. Advance sync only after commit.
- `getSummary(profileId, asOf)` returns totals, unresolved amounts, categories, goal forecasts, daily allowance, freshness and supporting transaction IDs. Refresh after edits, imports and plan changes.

Keep records on-device, tokens in secure storage and raw messages out of storage and logs. No Mono, bank login or money movement.

## 1. Local ledger

- **A1** Set up Expo, React Native and TypeScript. Register Home, Transactions, Plan, AI Chat and Settings.
- **A2** Create SQLite tables for profiles, accounts, sources, transactions, reviews, bills, goals, contributions and preferences. Save manual entries through the shared interface.
- **C1** Support offline guests and optional email registration, sign-in and sign-out. Verify entries survive restart and stay isolated by profile.

## 2. Capture alerts

- **B3** Request Android SMS access when enabled. Read recent and incoming alerts, then resume from the last successful sync.
- **B4** Connect Gmail separately through read-only OAuth. Filter senders, page through messages and handle expired consent.
- **C6** Show source status, last sync, retry, disconnect and sample reset. Revocation stops reads.

Both adapters check sender, body, amount and completion wording even with a blank subject. Ignore OTPs and promotions. Exclude failed and pending activity from totals. Queue uncertain direction for review.

## 3. Import and reconcile

- **B1** Validate CSV columns and amounts. Preview before saving.
- **B5** Accept shared or selected PDFs. Parse one supported text layout, verify balances and offer CSV for scans.
- **B2** Deduplicate source keys. Match across sources using account, reference, currency, amount and direction. Link evidence to one transaction. Review weak matches. Preserve distinct repeated purchases and user edits.

## 4. Review transactions

- **A4** Flag missing narration in Transactions. Let users add a description, confirm purpose and category, or postpone. Keep unresolved movements visible outside category analysis.
- **C5** Prompt once for a new missing narration. Group historical items in the inbox. Link reminders to the relevant entry, hide lock-screen amounts and retain in-app notices when permission is denied.

## 5. Show spending habits

- **A3** Apply user corrections before merchant and keyword rules. Separate direction from purpose. Count posted income, expenses and fees. Apply linked refunds and reversals once. Separate own transfers, loan principal and savings.
- **A4** Display balances, daily allowance, review count and top categories on Home. Compare equivalent periods, flag incomplete coverage and link trends to transactions.

## 6. Coach toward goals

- **A5** Offer a recurring goal after a confirmed rent payment. Let users edit the target, saved amount, deadline and schedule. Divide the remaining gap by actual remaining dates. If none remain, show completion or a missed schedule. Forecast the shortfall from affordable contributions after essentials and the buffer.
- **A6** Project confirmed liquid funds by day. Protect bills, reserves and the buffer once. Limit daily spending to what each date can support before payday. Request fresh balances when needed.
- **C3** Recalculate after purchases, withdrawals, missed contributions and plan edits. Explain worsening gaps and suggest an affordable adjustment. A reserve never counts as a deposit.
- **C5** Send monthly saved-versus-expected progress and the next required contribution. Alert only when risk materially changes.
- **C4** Answer questions from the shared summary using offline templates. Keep calculations and classification deterministic.
- **C2** For optional AI explanations, authenticate the cloud endpoint, protect provider keys and send only consented synthetic summaries. Keep preference sync opt-in.

## Handoff

Run [demo checks](DEMO-CHECKS.md) separately from live Android tests. Keep sample amounts, dates and IDs out of app logic. Report completed task IDs, changed files, test results and blocked connections. Label simulations explicitly.
