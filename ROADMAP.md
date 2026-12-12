# Spendi — One-day Android roadmap

**Your money. One story.** Help users see where money goes, what they can spend today and whether they are on track for their next big bill.

Build the local ledger first. Then develop imports and planning in parallel against the same records. Spendi never moves money. No Mono or direct bank integrations.

## Build order

| Step | What to build | Ready when |
|---|---|---|
| 1. Local ledger | Set up Expo, TypeScript and SQLite. Convert each source to a common JSON record with account, amount in kobo, currency, direction, date, status, reference, narration and source ID. Store queryable fields. | An offline guest can add an expense, restart and see it once. |
| 2. Capture alerts | Request Android SMS permission and read-only Gmail OAuth separately. Scan recent alerts, then resume from the last sync. Inspect sender, body, transaction wording and amount even when the subject is blank. | A subjectless payment is detected. OTPs, promotions and failed payments never affect totals. |
| 3. Import and reconcile | Accept shared PDFs, file uploads and CSV. Preview one supported text layout. Match across sources by account, reference, currency, amount and direction. Queue uncertain matches. | One payment from three sources counts once. Two genuine identical payments survive. |
| 4. Review transactions | Flag missing narration. Show a popup for new alerts and group older items in the review inbox. Let users add a description and confirm purpose and category. | Unexplained movements stay visible outside category analysis. Corrections refresh totals and survive reimport. |
| 5. Show spending habits | Use local rules to classify income and expenses. Separate own-account transfers, loans and savings. Apply linked refunds and reversals once. Show top categories, trends and supporting transactions on Home. | Users can trace each insight to its entries and see incomplete coverage. |
| 6. Coach toward goals | Build editable goals, recurring bills, monthly progress reminders and daily safe-to-spend. Recalculate after each expense, contribution or plan change. | A new purchase updates the forecast and explains any increased risk. |

## Core experience — annual rent

When a user confirms a February rent payment, offer a goal for the next due date. Let them edit the target, confirmed savings and contribution schedule.

- **Monthly update** — Show saved versus expected, remaining amount and required contribution per remaining scheduled date. Flag an overdue goal when no dates remain.
- **Early warning** — Forecast affordable contributions after essentials and the safety buffer. If a gap grows, show its cause and a realistic adjustment. Account for missed deposits, withdrawals, irregular income and rent changes. Never count suggested savings as deposited.
- **Daily allowance** — Protect unpaid bills, planned contributions and the buffer. Count each commitment once. Check each day before payday so future income cannot cover today’s spending. Ask for confirmation when balances are stale or missing.

## Connect and verify

Keep guest access, optional email sign-in, source controls and private notifications. AI Chat explains locally computed results using offline templates. An optional cloud function protects the AI key for consented synthetic summaries. Classification and calculations stay deterministic.

Test offline use, revoked access, repeated imports and changed goal dates. Keep demo values in tests only. Use [IMPLEMENTATION.md](IMPLEMENTATION.md) for task IDs and [Tobi-November.csv](Tobi-November.csv) for synthetic checks. Verify live sources on Android and label simulated events.
