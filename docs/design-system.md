# Spendi design system

This system uses the structure and rhythm of the 27 reference screenshots (a finance app UX case) and dresses them in Spendi's own colours and rules from `AGENTS.md`.

- **Reference canvas:** [taste/finance-reference/index.html](../taste/finance-reference/index.html) shows the source style: peach glow, black pills, orange accent.
- [Spendi canvas](../taste/spendi-system/index.html) opens the latest version. Compare the [original](../taste/spendi-system/index.html?v=1) with [v2](../taste/spendi-system/index.html?v=2) or try [Insights](../taste/spendi-system/index.html?v=2&solo=insights) on its own.
- The app uses [shared tokens](../src/ui/theme.ts), [controls](../src/ui/kit.tsx) and [visual components](../src/ui/Visuals.tsx). The canvas remains a design reference. The web app uses sample data and resets on reload.

## Colour balance in the app

Light is the default. Use white cards on warm off-white paper. Forest green carries type, icons and primary actions. Canary lemon marks selections, progress and the sun. Keep mint in the header glow, small tiles and landscape illustrations. Home, Activity, Plan, Insights and transaction entry use light surfaces in Light mode. Keep the dark splash and account entry. Honour saved Dark and System default choices.

The versioned canvas records the earlier exploration. Follow these colour rules for the app.

## Reference decisions

| Take | Spendi version | Leave out |
| --- | --- | --- |
| A soft coloured glow across the top ≈ 20% of each screen | A hint of mint `#F6FAF6` fading to paper, with one lime sun in the top-right corner | Peach and orange |
| Big, tight amounts with greyed decimals | Manrope 800, `₦12,500.50`, kobo in muted `#536B61` | Thin-space thousands such as `2 541 021.00` |
| Pill-shaped actions and fields everywhere | Forest pills for actions; lime pills on night surfaces | Black `#000` and orange buttons |
| Pastel stat tiles in a two-column grid | Mist, lime and sage washes. Red and amber washes only when something is wrong | Pink, lilac and butter washes with no meaning |
| A hint card that guides the user | A white card with a 3D speech bubble, one finding from Insights and a lemon arrow | The reference mascot |
| Spend / Inflow / Transfer as three equal pills | Money out / Money in / Between mine. They **record** entries; they never move money | "Transfer" or "Create transfer" wording |
| Glass confirm dialogs for destructive actions | An Android bottom sheet with a pale-red destructive pill and a text Cancel | iOS-style alerts |
| A focused sheet for transaction entry | Paper in Light mode, night in Dark mode | Pure black |
| Red for spending amounts | Spending in ink, money in in green. Red only for over-limit, failed sync and delete | Red on every expense |

## Rules

The canvas header summarises the rules for the current version.

1. Paper `#FEFDFC`; cards `#FFFFFF`, radius 18, with a 1px `rgba(12,35,26,.08)` hairline. Cards in a group sit 8 apart; sections sit 24 apart.
2. The header glow is pale mint `#F6FAF6` fading to paper over the top ≈ 20% of the screen, with one lime sun (120 wide) in the top-right corner. Soft hills are optional.
3. Amounts use Manrope 800 at 34/38, tracking −0.03em, written as `₦12,500.50`. Kobo use `#536B61`. Money in is `#1C8A3A`; money out stays in ink.
4. Actions are forest `#0C231A` pills, 52 tall. Lime `#E6FF55` appears only behind forest text or as a non-text fill: selection, progress, the sun.
5. Tile washes run at 135° from mist, lime at 35% or sage `#EDF6EE` to white at 70%. Red and amber washes mean a problem.
6. A destructive confirm is a bottom sheet with radius 28 on top: a red `#A02929` label on a pale-red pill, and a text button to cancel.
7. Use 48 dp 3D icons on labelled shortcuts, the Home gist and a reached goal. The story on Insights gets an 80 dp icon. Keep transaction rows, tab icons and chart marks flat.
8. Lead Insights with a plain-language explanation of the selected period. Show the source and the figures behind it, including any exclusions.
9. Keep Plan and onboarding actions near the bottom, above the tab bar or device safe area. Let information scroll independently. When the keyboard or large text leaves little room, scroll the actions with the form.
10. Let the tab bar occupy its own space. Leave 16 dp between the last card and the bar. On Insights, place Ask Spendi inside Gist history at the end of the list and hide the floating shortcut there.

**Avoid:**
- lime text on white;
- red for ordinary spending;
- black `#000`, orange, and iOS glass alerts;
- any word that suggests Spendi holds or moves money.

## Tokens

The reference values below are implemented in `src/ui/theme.ts`. Use the shared exports in application code.

```ts
export const colors = {
  // existing
  lime: '#E6FF55', mist: '#E5F3E8', ink: '#0C231A', muted: '#536B61', green: '#0C231A',
  paper: '#FEFDFC', line: '#DCE4D9', amber: '#8B5B14',
  // new
  card: '#FFFFFF',
  hairline: 'rgba(12,35,26,0.08)',
  fieldLine: 'rgba(12,35,26,0.14)',
  good: '#1C8A3A',          // money in, synced, reached
  bad: '#A02929',           // over limit, failed sync, delete
  softPill: '#F5F7F4',      // secondary pill, locked field
  washLime: '#F6FFD0',
  washSage: '#EDF6EE',
  washRed: '#F8E3E1',       // only for problems
  washAmber: '#FBEFD9',     // only for warnings
  night: '#07140E',
  nightSurface: '#173427',
  nightField: '#0F2219',
  nightLine: '#24453A',
  nightMuted: '#8FA89B',
};

export const radius = { field: 999, pill: 999, card: 18, hero: 22, sheet: 28, tile: 18 };
export const space = { tight: 8, group: 12, section: 24, screen: 20 };   // screen padding 20 on 360 dp phones
export const size = { touch: 48, action: 52, iconButton: 44, avatar: 40 };

export const type = {
  hero:     { fontFamily: 'Manrope', fontWeight: '800', fontSize: 34, lineHeight: 38, letterSpacing: -1 },
  title:    { fontFamily: 'Manrope', fontWeight: '700', fontSize: 32, lineHeight: 38, letterSpacing: -1 },
  headline: { fontFamily: 'Manrope', fontWeight: '700', fontSize: 24, lineHeight: 30, letterSpacing: -0.5 },
  section:  { fontFamily: 'Manrope', fontWeight: '700', fontSize: 18, lineHeight: 24, letterSpacing: -0.2 },
  row:      { fontFamily: 'Manrope', fontWeight: '600', fontSize: 15, lineHeight: 20 },
  body:     { fontFamily: 'Manrope', fontWeight: '500', fontSize: 15, lineHeight: 23 },
  meta:     { fontFamily: 'Manrope', fontWeight: '500', fontSize: 12, lineHeight: 16 },
  eyebrow:  { fontFamily: 'Manrope', fontWeight: '800', fontSize: 11, lineHeight: 14, letterSpacing: 1.5, textTransform: 'uppercase' },
} as const;

export const motion = { quick: 160, toggle: 180, sheet: 260, easing: 'cubic-bezier(.2,.8,.2,1)' };
```

**Implementation notes:**
- Android embeds Manrope weights 500–800 through `expo-font` in `app.json`. The web preview loads the local variable font through `preview.css`.
- **Text sizes:** keep `allowFontScaling` on. Size containers with `minHeight`, never a fixed `height`, so larger text still fits.
- **Kobo:** render amounts as two `Text` runs (naira, then kobo in `muted`). Keep building the string with the existing `amount()` in `src/ui/Money.tsx` and `money()` in `src/domain/display.ts`, then split it at the decimal point. Apply the kobo colour only when the value has a decimal part.

## Components

Each component has a matching piece on the Spendi canvas. The last column lists the existing Spendi code each one replaces or extends.

| Component | Spec | Canvas piece | Replaces or extends |
| --- | --- | --- | --- |
| **Primary button** | Forest pill, 52 tall, Manrope 700 15, paper text. Press scales to 0.97 over 160 ms. Focus: 2px forest outline plus a 6px lime halo. Disabled: `#E9EEE7` with ink at 40% | Button | `kit.tsx` `Button` variant `primary`; `styles.button` |
| **Soft button** | `#F5F7F4` pill with a 1px inset `rgba(12,35,26,.1)` | Button | `Button` variant `secondary` |
| **Lime button** | Lime pill with forest text, on night surfaces and the Ask Spendi action | Button | Account-entry actions |
| **Danger button** | `#F8E3E1` pill with a `#A02929` label | Button, Sheet | `Button` variant `danger` |
| **Period chips** | 44 tall. Selected: lime fill with a 1.5px forest inset. Optional ‹ December 2026 › stepper below | Segmented control | `PeriodToggle`, `Chips` |
| **Two-way switch** | One white pill track with two segments; the selected one is lemon with forest text | Segmented control | Activity In/Out filter |
| **Field** | 52 tall pill, 1px `rgba(12,35,26,.14)`, leading 16px icon. Focus: 2px forest ring plus a 6px lime halo. Error: 2px red ring with a ⚠ hint | Input | `kit.tsx` `Field`, `Journey.tsx` `Field`, `styles.input` |
| **Locked field** | Soft-pill fill, muted value, "From Gmail" tag and a one-line reason | Input | Source-owned amounts in review |
| **Stat tile** | Radius 18, 135° wash, white 28 icon disc, Manrope 800 16 value, 11/14 caption | Progress | New: Insights and account detail |
| **Activity row** | 56 min height, 40 round icon, 600 15 title, 500 12 meta (category · account •• last 4 · time), 800 amount with kobo muted. Rows grouped by day, with that day's net on the right | List row | `TxRow`, `Details` |
| **Reminder row** | Lime wash, forest disc with a lime glyph, unread dot in forest with a lime ring | List row | Notifications inbox |
| **Home Screen card** | Android overlay in both themes: forest `#0C231A`, radius 28, lime sun and hills, lime icon disc, pale title and body, one lime pill and a text Later. Label turns `#FFA9A9` over a limit and `#FFD18B` near one. Sits 104 dp above the bottom so the dock stays reachable. Amounts are hidden unless the user turns them on | None | `SpendiOverlayModule.kt`, rules in `src/notify/overlay.ts` |
| **Goal bar** | 10 tall mist track, lime fill with a 1.5px forest inset. When reached: green fill, green wash and a ✓ Reached pill | Progress | `PlanScreen` goal cards, `Journey.tsx` `Bar` |
| **Limit ring** | 44 conic ring, forest on mist, percentage in the centre. Over the limit: red ring and red wash | Progress | New: category limits |
| **Toggle** | 52×32 track, forest when on with a 24 lime knob. Off: 2px `#93A49D` outline with a 16 grey knob | Toggle | `kit.tsx` `Toggle` |
| **Confirm sheet** | Bottom sheet, radius 28, 4px grab bar, title 700 18, body 500 14/21, danger pill then a text cancel | Sheet | `Alert.alert` confirmations in `SettingsScreen.tsx` |
| **Review card** | Card stack (two ghost cards behind), progress "2 of 5", account · date, 800 amount, focused description field, purpose and category chips, an amber "Draft · not saved" line, and Later / Save | Review card | Review flow in `Money.tsx` |
| **Status banner** | Amber wash for offline or stale data, with the reason and what still works | Application | `Banner` |
| **Source row** | Source name, "Last checked …", then a ✓ Up to date or ! Needs sign-in pill | Application | `sources/SourceCard.tsx` |
| **Empty state** | Mist-to-white card, drawn hills and lime sun, one sentence and one forest pill | Application | Every "No … yet" text block |
| **Home hero** | All highlights share a forest green card with pale text, lemon headings and active dot, and subtle rings around the eye control. Use dark forest text on solid lemon Earned and mint Spent tiles. Keep the dates, posted count and unlabelled count below the tiles. | Signature | `Highlights` in `Screens.tsx` |
| **Quick add** | A shopping bag for Money out, a wallet for Money in and paired cards for Between mine. Each opens a draft record | Signature | Home ＋ button, `ManualEntry` |
| **Money gist** | A short finding on Home leads to a forest green story card in both themes. Use a 28 dp radius, white headline, pale mint text and source badge, and subtle lime rings behind the 3D icon. Keep Fresh gist, English and Pidgin controls, and Ask Spendi. | Signature and Insights | `insights/InsightsScreen.tsx` and `insights/GistChat.tsx` |
| **Entry sheet** | Use the active theme, lemon selection, account chips, a bold amount, pill fields and a draft label. Save is forest in Light mode and lemon in Dark mode. Keep Discard visible. | Signature | `ManualEntry.tsx` |
| **Tab bar** | Floating white pill bar, radius 26; the active tab is a lime pill with a forest icon and label | Signature | `NavigationBar` |

## Insights and the 3D icons

The [interactive gist](../taste/spendi-system/v2.html?solo=insights) uses invented naira amounts stored in kobo. Change the period to update the explanation, category bars and three follow-up answers together. Fresh gist gives a second reading of the same figures. The AI and offline examples simulate the two sources locally. They never send data or change a profile.

In the app, keep the existing full chat, history, charts, tips and consent controls. Show the source of the displayed story even when connectivity changes. A saved AI gist can remain visible while new answers come from the device. Keep the existing stale notice and refresh action when records change. The preview's source switch only demonstrates the states. Real AI requires explicit opt-in, a configured endpoint and connectivity.

The [Blender source](../taste/spendi-system/icons/render.py) draws the five original models and produces transparent 320 px PNGs. Run `blender --background --python taste/spendi-system/icons/render.py` from the project root to rebuild them with Blender 5.3. Copy the resulting PNGs into `assets/objects/` for the app. The canvas names each icon once in its CSS variables. Keep the accompanying label visible and hide decorative artwork from screen readers.

## States every screen needs

`AGENTS.md` asks every screen to handle these states; the matching patterns are on the canvas.

| State | Pattern |
| --- | --- |
| **Empty** | The empty-state card: say what will appear, and give one action. |
| **Long amount** | The hero uses `adjustsFontSizeToFit` with one line. Rows wrap the meta text, never the amount. |
| **Offline** | The amber status banner. Totals stay visible, and the banner says when Gmail will refresh. |
| **Stale or failed source** | A source row with a red "Needs sign-in" pill, plus the "Covers …" coverage line on Home. |
| **Error** | Field-level red ring and hint. A screen-level error uses the red wash, never an alert. |
| **Draft vs saved** | An amber "Draft · not saved" line until Save. After saving, a short "Saved" confirmation. |
