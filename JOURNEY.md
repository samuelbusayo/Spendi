# Spendi journey and ZenFi reference map

Source of truth for flow and components is the supplied 36-page PDF. Numbers below are PDF pages, ordered by task. Screenshots establish visible controls and states. Connections between them are inferred where no transition is pictured. Page 36 is a Spendi design board, not another ZenFi route. Use Spendi’s existing tokens, cards, motion, auth, Activity and five tab positions. Do not seed names, amounts, trial status or counts from the reference.

## First use

1. **36, 34** — Branded launch, then Apple, Google or email, returning login and terms/privacy. Spendi retains its animated leaf splash, local registration, password visibility, sign-in and offline recovery. The revised flow requires Gmail. Provider identity and permission to read email are distinct.
2. **33** — Identify the profile by first name, surname and phone, reveal optional referral field, show signed-in identity and offer sign-out. Name matching is described but no matching algorithm is shown.
3. **32** — Explain what leaves the device, recipient, training/advertising policy and purposes including extraction, classification, recurring merchants, summaries, questions and alerts. Accept or decline. Describe Spendi’s actual local processing here.
4. **30 → 31** — Introduce categorization, automatic alerts and charts. Start or postpone. Choose inbox, statement or skip. Back and progress remain available.
5. **28 → 29 → 35** — Gmail, Yahoo and iCloud selection, unsupported Outlook/Hotmail statement fallback. Gmail explains read-only scope, bank message filtering, revocation and provider control. Require acknowledgement before Google, with app-password alternative shown in ZenFi. External provider handles cancellation, access duration and ongoing consent. Never imitate provider approval.
6. **27 → 26 → 25** — Enable biometric unlock or defer. Show progress while finding transactions, then a spending ring with shares, total and category amounts. Continue to dashboard. Provide a usable empty result when skipped or no records were found.

## Everyday use

- **22, 23, 24** — Home greeting, add and notification badge, review queue, masked/unmasked balance, spend over observed days, account count and drilldown, learning progress to 30 days. Monthly category strip with legend and budget/daily pace link. Weekly spending, top category and comparison bars with trend link. Recent transactions and See all. Keep earned/spent first in Spendi. Only show an actual balance with recorded evidence.
- **4** — Add sheet branches to bank and account number, statement PDF/spreadsheet or inbox. Retain manual entry.
- **21** — ZenFi Spend shows count, trends, review, search, account/category filters, dated groups with net, merchant, time, category or question and signed amounts. **Excluded by request.** Keep Spendi Activity intact, including its existing filters, details and review.
- **20 → 11, 12, 15 → 10** — Empty Plan, History and Create. Choose weekly, fortnightly, monthly or custom, start and inclusive end, repeat with next cycle, expected income, allocation bar, budget and savings/investment subtotals and remainder. Add category amounts or history suggestions, add separate targets, save. Repeated captures show one form at two scroll positions.
- **19 → 14, 18** — Insights month to date, spend, highest category and share, savings/investments or none, date range, transaction count, freshness, category bars, pattern link and contextual budget action. With insufficient history explain the month requirement and offer statements. Otherwise project overall and category spending.
- **8 → 7** — Trends with account scope, this month, last month or editable custom dates. Show spent, income, net, count, labelled comparison chart, category amounts, shares, transaction and subcategory counts, previous-period change and drilldown.

## Settings

- **17, 16, 13** — One scrolling account page. Initials, edit profile, trial and invites, source status and upload. Money settings include recurring charges, categories and financial preferences. App settings include notifications, appearance, security, widget, help/feedback, logout and version.
- **2** — Manage custom categories, combine with defaults or restrict to personal categories. Rename self transfers and exclude them from income and spending.
- **3** — Five-step preference editor with close, progress, single choice and gated Next. Only the first question is pictured, with six monthly income bands split at ₦50k, ₦150k, ₦300k, ₦500k and ₦1m. Later questions are product choices.
- **5, 6, 9** — Light, dark or device appearance. Change PIN and biometric toggle. Widget masking with locked-device privacy explanation and installation guide.
- **1** — Copy/share code, progress to three paying friends, joined, pending and earned counts. ZenFi awards 30 days per three after a 14-day refund window, starting after an existing store subscription. This requires verified referrals and billing. No paid entitlement can be inferred from local sharing.


## Spendi implementation and preview

- The revised onboarding supersedes the optional routes pictured above. After the splash, register or sign in with email or Google. Review the editable names from registration, Google or a saved profile. Both names are required. Review data use and add at least one bank. A single light permission page requests Gmail read access for the selected Google identity. Email-only users choose their inbox on first authorization. After the first successful sync, choose notification preferences, protect the ledger and review the spending summary. Profiles, consent, statement selection, transactions, widget masking and device security are simulated in memory on web. Reload resets the sample.
- Android stores separate device-local profiles for password and Google identities, with Gmail as the sole automated channel. Google consent grants mailbox access only. SMS is disabled without dropping history. PDF and CSV imports are deliberate manual actions. Exact source keys remain idempotent. Do not import periods already captured by Gmail, since separate records are never merged by similarity or bank reference.
- The four additional preference questions cover cycle length, financial focus, opening Home period and repeat choice. These are Spendi decisions. Spending estimates use month-to-date pace after 30 calendar days since the earliest recorded entry. Gaps may affect results.
- A device PIN backs optional biometrics. The Android home widget starts masked. Appearance changes the dashboard and new flows while preserving the existing Activity layout and account-entry styling.
- Spendi does not provide Apple login, paid subscriptions, verified referral attribution or a reward service. Sharing an invitation does not grant an entitlement. Category drilldown lists ledger transactions directly because the ledger has one category per transaction.

## Bank onboarding reference update

The nine follow-up images show the Spendi account form and ZenFi entry, optional notification prompt, introduction, registered accounts, searchable bank sheet, selected bank, account number and success state. Spendi adds a confirmation step before success. Only the bank and last four digits are kept for alert matching. The displayed owner comes from the profile. A format or checksum check cannot confirm a live account or its owner.

Bank code search uses [SecurePay’s bank directory](https://docs.getsecurepay.ai/) and [Spendprofile’s NIP directory](https://banks.spendprofile.app/). For supported banks with a three-digit institution code, number validation follows the [CBN NUBAN standard](https://www.cbn.gov.ng/out/2020/psmd/revised%20standards%20on%20nigeria%20uniform%20bank%20account%20number%20%28nuban%29%20for%20banks%20and%20other%20financial%20institutions%20.pdf#page=4). Wallets without a configured institution code receive a length and format check only. A NIP code is a search alias.

Only Gmail alerts from selected bank domains with a matching four-digit ending and NGN currency are saved. A different or missing ending is excluded. Reusing an ending at the same bank is blocked. Changing the bank selection resets the scan cursor and keeps saved records. Web consent, numbers, accounts and data are simulated.

## Story-led Insights

Insights opens with a gist: a short story about the selected week, month, 3 months or year, in Pidgin-and-English or plain English. Charts (money in and out, category split, monthly trend, weekday rhythm, regular spots, plan progress) appear as chapters, followed by money personalities, tips, a comparison with the last gist, coverage and gist history. An "Ask Spendi" button opens a chat about the page.

All figures come from a fact sheet built on the device (src/insights/facts.ts). Offline gists are written from templates. AI stories are opt-in: the app sends only the fact sheet to the Spendi Insights server (server/), which holds the OpenAI key and asks OpenAI not to store requests (store: false). No descriptions, references, account details or individual transactions are sent. Any sentence quoting an amount or percentage missing from the facts is dropped, on the server and again in the app. Gists are saved on the device (insight_briefs) with their metrics so later gists can compare. Chat history is not saved. The web preview stores gists in memory, so they reset on reload.
