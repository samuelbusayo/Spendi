# Spendi UI

Use the shared tokens in src/ui/theme.ts. Canary lime #E6FF55 highlights selections, progress and the sun. Use dark forest #0C231A for type, icons and primary actions, off-white #FEFDFC for the canvas. Use pale green tints for landscapes and quiet surfaces. Keep lime behind dark text. Reserve red and amber for meaningful feedback.

Design for small Android phones first. Use bold, tightly spaced amounts, soft hills, simple tree silhouettes, rounded paper cards and pill actions. Keep text scalable, support scrolling and aim for 48 dp touch targets. Pair icons and colours with labels.

- Account entry follows the latest supplied references. Use a dark forest and near-black canvas, subtle lime glow, the supplied logo in assets/spendi-logo.jpg, outlined fields and lime pill actions. Include registration, sign-in, password visibility, a Google option and guest access. Keep provider and recovery availability truthful. Never invent reviews, ratings or results.
- Splash is dark (#07140E) with lime arcs, the lime leaf mark plus "spendi" wordmark, a two-line tagline (second line lime) and pill page dots. Forgot password uses the offline recovery code, never an emailed link.
- Home leads with what the user earned and spent over the same selectable week or month in Lagos. Format naira as ₦12,500 or ₦12,500.50. Keep currencies separate. Show coverage and unresolved activity. Never imply Spendi holds funds or can send money.
- Review uses a focused card stack with progress, account, date, amount, editable description, purpose, category and a way to defer. Keep sensitive details inside the app. Distinguish temporary edits from saved changes.
- Use existing ledger and account interfaces. Keep UI tasks out of storage, auth logic and financial engines. Check empty, long amount, offline and error states. Run npm run check.

- Local web design preview uses App.web.tsx with in-memory mock data. Do not connect database, authentication or source services for this preview. Sign-in actions are simulated and sample changes reset on reload.
- The installable web app (PWA for iPhone, iPad and desktop) is the EXPO_PUBLIC_SPENDI_TARGET=pwa build of App.web.tsx: the real app from src/root/SpendiApp.tsx plus src/web. Build with npm run web:build, test with npm run web:serve. See docs/WEB.md. Keep Android-only features (Google sign-in, Gmail capture, notifications, biometrics, widget) visibly unavailable on web, never simulated.
- Browser support for the PWA: iOS/iPadOS 16.4+ Safari and current Chrome, Edge and Firefox. Use the modern-web-guidance skill for web platform work.
