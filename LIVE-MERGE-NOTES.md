> **Superseded (2026-12-03):** centre-floor-app is now the live app and deploys its own rules and functions (see `firebase.json` and the README). elan-fitness-app is retired — don't deploy from it.

# Live platform — what to copy into `elan-fitness-app`

`centre-floor-app` builds the Live pieces; **`elan-fitness-app` owns the production main site, Firestore rules and Netlify functions**, so deploying rules/functions from here would overwrite what's live there. Copy these over, then deploy from that app.

| Copy | From (this repo) | Why |
| --- | --- | --- |
| Firestore rules | the `liveSessions`, `liveSettings`, `liveActivity`, `liveRecordings`, `liveHealth`, `instructors` blocks and the `users/{uid}/liveNotes` rule in `firestore.rules` (plus helpers `isSuperAdmin`, `canManageLive`) | server-enforced access |
| Netlify functions | `netlify/functions/live.js`, `netlify/functions/live-scheduler.js`, `netlify/lib/liveCore.js`, `netlify/lib/liveScheduler.js` | the `live` API + 1-minute scheduler (scheduler only runs on the deployed site) |
| Member UI | `src/features/live/**`, the `/live` route + `<LiveProvider>`/`<MiniPlayer>` wiring in `src/App.jsx`, `src/lib/live.js` (keepalive option), `src/hooks/useLiveSession.js`, `src/components/Countdown.jsx`, `src/hooks/useNow.js`, `src/utils/countdown.js` | member experience |
| `/admin/live` | `src/pages/admin/LiveRedirect.jsx` | points admins at the Control Center |
| Dependencies | `livekit-client`, `livekit-server-sdk`; dev: `@firebase/rules-unit-testing@^5` | |
| Tests | `tests/live-*.test.mjs`, `firebase.rules-test.json` | |

Then in Netlify add `LIVEKIT_*` and `LIVE_RECORDING_B2_*`, and deploy rules + functions from `elan-fitness-app`.

The Control Center itself (`live/`) deploys from here: create the site once (`firebase hosting:sites:create live-centrefloor`), then `npm run deploy:live`.
Also add `live-centrefloor.web.app` under Firebase Auth → Settings → Authorized domains. Admin sign-in uses the same accounts as the main app.

## Registration & billing (added later) — also copy into `elan-fitness-app`
- Rules: the `billingPlans`, `billingSettings/public`, `billing/{uid}` (+ `ledger`), `payments`, `contactMessages` blocks.
- Functions: `netlify/functions/billing.js`, `netlify/lib/billingCore.js`, `src/features/billing/shared.js`; and the
  `chargeClass` hook in `netlify/functions/live.js` (join) plus `?limit=` in `netlify/functions/calendar.js`.
- Set `VITE_BILLING_FUNCTION_URL` for the main app build.
