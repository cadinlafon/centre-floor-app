# Élan

Backend: Firebase (Firestore + Auth + Storage + Hosting), Backblaze B2 for
videos and chat files, and a Cloudflare Worker (`workers/notifications` + `server/`) for
everything that needs a server: joining, billing, file links, live classes, the calendar and push notifications.
Supabase is fully decommissioned — nothing in this app talks to it
(the old schema/migrations are kept for reference under `_backup/supabase-era/`).

## Live classes

There are two sites, sharing the same Firestore and server:

| Part | Where | Who |
| --- | --- | --- |
| **Élan Admin** — every admin tool. *App:* overview, users, access approval, analytics, videos, video stats, billing, notices, popups. *Live* (`/live/…`): studio, classes, viewers, analytics, recordings, infrastructure, doctor, activity, settings | `admin/` → <https://app.elanfitnessmethod.com/studio/> (inside the member app) and <https://admin-elanfitness.web.app> | admins (the Live section also needs live-manager access) |
| **Member app** (incl. the live player, chat, polls, notes, mini player, diagnostics…) | `src/` → <https://centerfloorfitness.web.app> | members |

The App pages are the files in `src/pages/admin/`, imported into `admin/` through the `@shared` alias. Every `/admin/…`
path in the member app redirects to the same page on Élan Admin (`components/AdminRedirect.jsx`, `lib/adminSite.js`), and
the old <https://live-centrefloor.web.app> redirects to `admin-elanfitness.web.app/live`.

**One installed app for admins.** `npm run build` also builds Élan Admin into `dist/studio/`, so the installed member app
can open it without Safari's bars or a second sign-in. Admins are asked “Member App or Admin?” when they open the app after
closing it or after 30 minutes away (`lib/appChooser.js`); a tapped notification skips the question and opens its page, and
the ⇄ button in either top bar brings the question back. An admin-only change to `admin/` therefore needs `deploy:main` too.

**Admin lock** (`admin/src/lock/`). Opening Élan Admin asks for Face ID / Touch ID, the account password or an optional PIN,
and it locks again after 5 minutes without activity (uploads, data deletion and broadcasting don't count). **Admin → Advanced**
sets up your own Face ID and PIN; a superadmin can turn the lock off, turn methods on or off, and change or disable the
timeout. Like the PF app's, it locks the app on the device — Firestore rules still decide what an account may do. Face ID is
set up per web address, so the separate admin site needs its own.

**Recordings.** Classes record automatically while live (`recordingMode: 'auto'`, started by the once-a-minute job
once video is flowing). When the class ends the recording appears in **Live → Recordings**. From there, or from
**Videos → Add video → Live Studio recording** (no upload), it's added to the member library; the file stays owned by the
recording, so deleting the library video sends it back to Recordings. **Merge** joins 2–10 recordings in the order you set;
nothing is re-encoded — the merged recording lists its parts, and `components/PartsPlayer.jsx` plays them back to back with a
"Merging…" screen between parts (watch stats treat it as one video).

Video travels over LiveKit Cloud (WebRTC). The server’s `live` endpoint decides who may broadcast or watch,
and Firestore rules decide who may read/write inside a class (only people the server recorded as joined).

Shared logic (limits, health scoring, moderation filter, summaries) lives in `src/features/live/shared/` and is imported by both apps.

### Commands
```bash
npm run dev:admin       # Élan Admin on port 5191 (`npm run local` also serves it at <member>/studio/)
npm run build:admin     # → admin/dist
npm run deploy:admin    # build + firebase deploy --only hosting:admin,hosting:live (live = the old URL, redirecting)
npm run test:live-all   # shared logic + Firestore rules (emulator) + backend handler tests
```

### Environment
Server-side (Cloudflare Worker secrets): `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, and for recordings
`LIVE_RECORDING_B2_KEY_ID` / `LIVE_RECORDING_B2_APP_KEY` (a Backblaze key restricted to the `recordings/` folder — never the main key).
Browser: `VITE_SERVER_URL` (only to use a different server), `VITE_MEMBER_SITE_URL` (Élan Admin "Member app" link),
`VITE_ADMIN_URL` (the separate admin site; its old notification links open `/studio` instead).

### Local end-to-end testing (no camera needed)
`VITE_USE_EMULATORS=1` points either app at the Firebase Auth (9099) + Firestore (8085) emulators (override with `VITE_AUTH_EMULATOR_PORT` / `VITE_FIRESTORE_EMULATOR_PORT`), and
`VITE_TEST_MEDIA=1` makes Élan Admin broadcast a synthetic camera and tone. Neither flag exists in production builds.

### What can't be done over WebRTC
Chromecast / AirPlay hand-off (the Cast button explains screen mirroring instead), and server-side HLS/CPU/RAM gauges (LiveKit Cloud runs the media servers — the Infrastructure page shows what LiveKit exposes).

## Registration, access & billing

Signed-out visitors land on `/` (what the app is, pricing, Register / Log in / Contact).

**Joining** (`server/functions/access.js`): Register → *Studio* (pick a class) or *Online only* → name + email →
6-digit email code (EmailJS) → an `accessRequests` doc. An admin approves it in **Admin → Access Approval**; the server
creates a one-time link (`/join/<token>`: 256-bit token, stored only as a SHA-256 hash in `signupInvites`, tied to that
email, single use, 72 h) and the admin's browser emails it with the EmailJS invite template. On the Join page the person
sets a password — online members also pick a plan and pay — and the server creates the account. Browsers can never create
an approved profile themselves (Firestore rules), and the older `/set-password/<token>` invites still work.

**Billing** (`server/functions/billing.js`): online members are paid **by the session** — prices are set in
**Admin → Billing → Plans**; each live class an online member joins uses one session (`billingCore.js#chargeClass`).
Members see `/billing` and `/subscription`. **Payments are simulated (test mode)** until Stripe is connected: the
browser validates the card and sends only a fake token (brand + last 4); `charge()` in `billingCore.js` is where Stripe
plugs in. Test cards: `4242 4242 4242 4242` succeeds, `4000 0000 0000 0002` is declined; test mode also offers "Skip payment".

## Notices, popups & install prompt

Ported from the Palouse Fellowship app (`src/features/messaging/`): **Admin → Notices** (cards on Home with rich text,
buttons, colors, polls/forms, pinning, stats) and **Admin → Popups** (popup / banner / corner alert / bottom sheet /
full screen; opened by links/buttons or automatically). Members have no separate notices page. A built-in
"Add to Home Screen" walkthrough (`components/InstallPrompt.jsx`) shows once on phone browsers; admins can turn it off on
the Popups page, and members can reopen it from the profile menu.

## Class chat toolbar

Board (admins pin messages; a "… pinned a message to the board" line appears in the chat; a red dot until opened),
Threads (replaces Reply; admins can hide or delete threads — hidden threads are unreadable to members), and Shared
(admin-only files and links, stored in Backblaze like chat files). See `components/chat/ChatPanels.jsx`.

## Stats

`lib/watchStats.js` records how much of each video a member actually watches (`videoViews`). Admins see it in
**Admin → Video Stats**; members see their own on **Stats** in the profile menu (videos, live classes, chat).

Tests: `npm run test:all` (live, billing, access, user/feature rules — all on the emulators).

## Notifications
Push (FCM) and an in-app list (profile → Notifications), sent only by the Cloudflare Worker in
`workers/notifications` — chat, thread replies, notices, live reminders / "we're live", class
cancellations, admin-only alerts, and admin sends from Élan Admin → Notifications. Setup, data model,
costs and the test checklist: **[NOTIFICATIONS.md](NOTIFICATIONS.md)**.

## iOS keyboard handling

On iOS/iPadOS (feature-detected via `-webkit-touch-callout`, no UA sniffing) the whole app runs inside
`<ViewportShell>` (`src/components/ViewportShell.jsx`), which mounts [`viewport-lock`](https://github.com/jmmoser/viewport-lock)
once at the root: the shell is kept exactly as tall as the area above the keyboard, the page scrolls inside it, and fixed
bars/modals are laid out inside it. Supporting logic is in `src/lib/viewport.js`; read keyboard state with
`useKeyboardOpen()` — don't add other `visualViewport` listeners. Portals should render into `getOverlayRoot()`.
Text fields are forced to 16px on iOS only (prevents auto-zoom); pinch-zoom stays enabled.
Android and desktop keep normal document scrolling. To try the shell in a desktop browser during `npm run dev`,
run `localStorage.setItem('viewport-lock:force', '1')` and reload (dev builds only).
`viewport-lock` is pinned to an exact version on purpose — `createFilteredTarget` relies on how 0.0.1 attaches its listener.

## Deployment

```bash
npm run deploy:rules    # Firestore rules and indexes
npm run deploy:notify   # the server (Cloudflare Worker): API, once-a-minute job, notifications
npm run deploy:main     # member app
npm run deploy:admin    # Élan Admin
```

Storage must be enabled once for the project via Firebase Console → Build →
Storage → Get Started before `storage:rules` can deploy or profile-photo
upload will work.

### The server
`workers/notifications` serves `https://api.elanfitnessmethod.com` (and its `workers.dev` address). The code for
`/api/<name>` is in `server/`; `workers/notifications/src/compat/` stands in for the Node-only libraries, and the
`server` tests run against both (`npm run test:worker-backend`).

**Daily limit.** Cloudflare's free plan allows 100,000 requests a day (resetting at midnight UTC, 5 pm in Arizona).
Admins get a push at 80,000, new registrations pause at 92,000 with a "daily limit" popup, and if it is used up
entirely the server stops until the reset.

### Required environment variables
Server secrets (`cd workers/notifications && npx wrangler secret put NAME` — never prefix with `VITE_`):
- `FIREBASE_SERVICE_ACCOUNT` — the full service-account key JSON (Console → Project Settings → Service Accounts). Grants full database access — never commit the key file, never put it in the client bundle.
- `B2_KEY_ID`, `B2_APPLICATION_KEY`, `B2_BUCKET_NAME`, `B2_S3_ENDPOINT` — Backblaze B2 (videos and class-chat files)
- `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVE_RECORDING_B2_KEY_ID`, `LIVE_RECORDING_B2_APP_KEY`

Set these in the frontend env file (`.env`, safe to expose client-side — Firebase web config values are not secrets):
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
