# UX gap analysis: reference screenshots vs Spendi today

This compares the 27 reference screenshots (supplied 2026-12-21) with Spendi's current UI in `src/ui/`. It lists what the reference does that Spendi does not, and only keeps ideas that fit Spendi's rules in `AGENTS.md`, `ROADMAP.md` and `JOURNEY.md`. For the visual side, see [design-system.md](design-system.md) and the canvases in `taste/`.

**What the Spendi column means:**
- **Has:** found in the code.
- **Partial:** some of it exists.
- **Missing:** not found in `src/ui`.

These are based on reading the UI code, not on running the app.

## Priority 1: high value, fits Spendi as it is

| # | Reference shows | Spendi today | Gap and recommendation |
| --- | --- | --- | --- |
| 1 | Spend / Inflow / Transfer quick actions on Home | **Partial.** One ＋ button opens the "Add to Spendi" sheet (`Screens.tsx`, `Dashboard.tsx`) | Add three equal quick-add tiles under the Home hero: **Money out**, **Money in**, **Between mine**. Each opens `ManualEntry` already set to that type. Wording must say *record*, never *send* or *transfer money*. |
| 2 | Transactions grouped by day with that day's net; account filter; date range; ‹ › period stepper | **Partial.** Activity has Today/Week/Month, All/Income/Expenditure/Unresolved filters and search (`TransactionsScreen`) | Group rows under day headers showing the day's net. Add an account filter chip row, a custom date range and a ‹ December 2026 › stepper. Keep the existing filters, details and review exactly as they are (`JOURNEY.md`). |
| 3 | Category limits with ring progress, a /m or /w period, "₦X left" and an overdrawn state; warnings at 80% and 100% | **Partial.** Plan allocates amounts per category per cycle (`Budget.tsx`), but there are no per-category rings, no over-limit state and no 80/100% alerts | Show plan allocations as limit rings on Plan and as a short "This month's limits" strip on Home. Over the limit: red ring and red wash (feedback, so red is allowed). Add limit-warning notices to `src/notify/planner.ts`. |
| 4 | Category management: show/hide toggle, groups, drag to reorder, edit name/icon/group, delete moves payments to "Other" after a confirm | **Partial.** Categories can be added or removed by name, plus "Only my categories" and transfer renaming (`Preferences.tsx`) | Add show/hide, grouping (Food & drink, Transport, Bills, Income…), reorder, an edit sheet with icon and colour, and delete with a confirm sheet that says where the payments go. |
| 5 | Notification centre: typed rows with icon and tint, unread dot, **Read all**, plus a settings screen with one toggle per notice type | **Partial.** The inbox has per-item Mark read and Review now, and there is an "Enable device alerts" button (`Dashboard.tsx` `Inbox`) | Add Read all, a distinct look for each notice type, and a notification settings screen: limit warnings, bills coming up, payments to label, goal progress, unusual money in. Keep "Hide amounts on lock screen". |
| 6 | After connecting a source: a summary card with records imported, period covered, auto-categorised % and "27 need categorising" | **Missing as a summary.** There are sync and import flows, but no result card was found | After each Gmail sync or statement import, show: records added, duplicates skipped, dates covered and how many need a label, with buttons **Review N payments** and **Done**. This reinforces coverage, which `AGENTS.md` asks for. |
| 7 | Data export (JSON/CSV) and Delete account behind a confirm | **Missing.** Only "Reset sample data" exists (`settings/SettingsScreen.tsx`). Help says clearing app storage removes data | Add **Export my records (CSV)** and **Delete this profile's data from this phone**. Put both behind a confirm sheet that says exactly what is removed. This matters for trust and privacy. |
| 8 | Goal lifecycle: Active/Archive tabs, reached state with a green wash, a goal detail screen with its contribution history, edit, and stop with a confirm | **Partial.** Goals show saved/target and a % (`PlanScreen`). `src/engine/goals.ts` already has contributions, forecasts and statuses | Add a goal detail screen showing contributions recorded and the forecast status (on track / behind / missed). Add a reached state and an archive. Use **Record a contribution** and **Close goal**, never "transfer" or "withdraw": Spendi never holds money. |
| 9 | Same-style confirm for every destructive action (undo edit, delete transaction, delete account) | **Partial.** A mix of `Alert.alert` and the `Sheet` component | Use one confirm bottom sheet everywhere (Spendi canvas → *Sheet*). Add a confirm before discarding an edited entry; this is the "temporary edits vs saved changes" rule. |

## Priority 2: worth doing after Priority 1

| # | Reference shows | Spendi today | Gap and recommendation |
| --- | --- | --- | --- |
| 10 | Account detail: mini stats (count, average, received, spent, biggest) and its own transaction list | **Partial.** The Accounts panel lists name, currency, entry count and balance only where there is evidence | Make each account tappable and open a detail screen with stat tiles and that account's activity. Show a balance only when there is recorded evidence (`JOURNEY.md`). |
| 11 | Edit account with fields locked when synced, plus a note explaining why | **Missing** | For Gmail-tracked accounts, lock the bank and last-4 fields, give the reason in one line, and let the user change the display name and colour. |
| 12 | Manual account types: Cash, Savings, Debt (I owe / I lent, with a person's name), with colour and "Excluded from total" | **Missing.** Accounts are bank + last 4 digits for alert matching (`BankAccounts.tsx`) | Add a **Cash wallet** first, for cash spending people log by hand, then Debt (I owe / I lent) and Savings. A starting balance the user enters must be labelled "You entered" so it is never mistaken for bank evidence. |
| 13 | Statistics: All time / Year / Month / Week / custom range; account scope; spent/received switch; tappable chart point showing the exact amount; "interesting numbers" tiles (count, average, biggest, top by amount, top by count, active-day streak) | **Partial.** Insights has a story for week, month, 3 months and year, charts as chapters, and Trends | Add the number tiles and a tappable chart tooltip to Insights. Add an account scope. Keep the story-led layout first. |
| 14 | Per-category screen: total, limit bar, count, average, transactions | **Partial.** Category drilldown lists ledger transactions (`JOURNEY.md`) | Put the stat tiles and limit bar above the existing drilldown list. |
| 15 | Entry form: repeat schedule, memo, picture, delete, inline error that blocks saving | **Partial.** `ManualEntry` has amount, account, date, description and category | Add Repeat (none / weekly / monthly), Note, and Delete with a confirm. Show inline field errors (Spendi canvas → *Input*). A receipt photo can come later. Skip the exchange-rate field: currencies stay separate. |
| 16 | Repeated transactions as their own section at the top of the transaction list | **Partial.** Recurring charges are detected but sit under Settings (`Preferences.tsx` `Recurring`) | Also show "Repeat charges" as a collapsible section at the top of Activity. |
| 17 | Home shows Limits and Savings sections, each with "View all" | **Partial.** Home has the highlights carousel, review button, insight, HomeExtras and recent activity | Add short "This month's limits" and "Goals" strips after the insight, each with **View all**. |

## Priority 3: polish

| # | Reference shows | Spendi today | Gap and recommendation |
| --- | --- | --- | --- |
| 18 | Dismissible "Key insight" hint card with a guide character | **Partial.** An "Insight for you" card exists | Make it dismissible (×) and restyle it as the dashed lime hint card. Use the leaf mark, not a mascot. |
| 19 | Illustrated permission steps (biometrics, notifications) with a clear **Later** | **Partial.** These steps exist in onboarding | Give every permission step the same layout: illustration (hills, sun, leaf), title, one sentence, a forest pill, and a soft **Later** pill. |
| 20 | Settings grouped into a profile card (with "member since"), money settings, app settings and support; in-app Privacy, Terms and About | **Partial.** One long flat list | Group the list into Money, App, Privacy & data, and Support. Add in-app **Privacy** and **About** pages written from what Spendi actually does. |
| 21 | Search on category and bank lists | **Partial.** Bank search exists | Add search to Categories once there are more than about 12. |
| 22 | Profile picture (optional) | **Missing.** An initial is shown | Optional, low priority. An initial avatar is enough on small phones. |

## Do not adopt: conflicts with Spendi's rules

| Reference pattern | Why not | Spendi alternative |
| --- | --- | --- |
| Email one-time-code sign-in and "Change email" with a code | `AGENTS.md`: recovery uses the offline recovery code, never an emailed link. Spendi has no mail-sending service | Keep password + Google + guest. One idea is safe to borrow: a single email field that detects whether a local profile exists and switches between sign-in and register. |
| Apple sign-in | Android-first; `JOURNEY.md` says Spendi does not provide Apple login | Google only |
| Direct bank connections ("BankID", sync status per bank API, Reconnect) | `ROADMAP.md`: no Mono or direct bank integrations | Show Gmail source status per bank domain instead: last checked, ✓ Up to date / ! Needs sign-in. |
| "Total balance" as the Home headline | Home leads with earned and spent; show a balance only with recorded evidence | Earned and spent tiles with a coverage line (Spendi canvas → *Signature*) |
| "Create transfer", "Stop & transfer money", "Money cannot be withdrawn from the target" | Spendi never holds funds or moves money | Record contributions; close a goal |
| Converting every account into one "main currency" with live exchange rates | Keep currencies separate | Per-currency totals, as `activityByCurrency` already does |
| "Rate us on App Store" on the About page | Android only. Never invent ratings or reviews | A Help & feedback link |
| The orange 3D mascot | Someone else's character | The leaf mark, drawn hills and the lime sun |

## Suggested order of work

Each step is small enough for one change. Run `npm run check` after each one.

1. Tokens and base components: add the `theme.ts` additions from `design-system.md`, then update `kit.tsx` (`Button`, `Field`, `Toggle`, `Sheet`).
2. Home: quick-add tiles (#1), hero restyle with a coverage line, limit and goal strips (#3, #17).
3. Activity: day grouping and account filter (#2).
4. Plan: limit rings, goal detail and archive (#3, #8).
5. Categories: management and per-category screen (#4, #14).
6. Notifications: types, Read all and settings (#5).
7. Data: export and delete (#7); sync summary card (#6).
8. Accounts: detail screen, Cash wallet and Debt (#10–#12).
9. Insights: number tiles and chart tooltip (#13).
