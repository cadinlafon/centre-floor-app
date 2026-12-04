# Push & in-app notifications

FCM (delivery) + Firestore (records) + a Cloudflare Worker (`workers/notifications`, the only
thing that sends). No Firebase Cloud Functions, no paid push provider.

```
app action ──► Worker (verifies Firebase ID token, reads users/{uid}.role) ──► picks recipients
                 │   claims notificationEvents/<hash(eventId)>  (exists → duplicate, stop)
                 ├─► notifications/{uid}/items/*      in-app list (bell / /notifications)
                 └─► FCM HTTP v1 → phone/browser       (respecting each person's preferences)
cron (every minute) ─► live reminders + "we're live" backstop, server-queued events,
                       new access requests / contact messages (every 5 min), push outbox
```

**Live:** Worker `elan-notifications` → https://elan-notifications.cadinlafon.workers.dev (cron every minute; logs: `cd workers/notifications && npx wrangler tail`).
The member app lives at **app.elanfitnessmethod.com** (also centerfloorfitness.web.app). Any new address the app is served from must be added to `ALLOWED_ORIGINS` in `workers/notifications/wrangler.toml` (and `MEMBER_ORIGINS` in `src/lib/adminSite.js` + `public/push-handler.js`), or the browser blocks the calls (Safari shows “Load failed”).

## What sends what

| Event | Triggered by | Who gets it | Category |
|---|---|---|---|
| Chat message | sender's app → `/chat-message` (Worker re-reads the message: must be theirs, < 10 min old) | every member except the sender (push only; chat has its own unread badges) | `chat` |
| Thread reply | `/thread-reply` | thread starter, original author, earlier repliers − sender. Hidden threads: admins only | `thread` |
| Notice goes live | Admin → Notices (new & active, or switched on) → `/notice-published` | notice audience. **Once per notice, ever** — edits never re-send | `notice` / `class` |
| Live "starting soon" | cron, at the configured minutes (default 30 and 10) | the class's `visibleTo` audience | `liveSoon` |
| "We're live!" | Élan Admin start → `/live-started`; cron backstop | class audience, once per start | `liveStarted` |
| Class cancelled | `live` function → queue → cron | class audience (if the class is within a week) | `class` |
| Admin alerts | access requests & contact form (cron scan), invite approved / accepted / expired / failed (`access` function → queue), bug reports & suggestions (author → `/admin-event`) | **admins only**, role re-checked at send time | `admin` |
| Admin send | Élan Admin → Notifications (preview first) | chosen audience | any |

## Data (Firestore)

| Collection | Who can touch it (rules) |
|---|---|
| `notifications/{uid}/items/{id}` | owner reads, marks read, deletes; server creates |
| `notificationPrefs/{uid}` | owner reads; written only via the Worker (whitelisted) |
| `notificationDevices/{sha256(token)}` | server only (uid, token, deviceId, platform, browser, standalone, active, enabled, isAdmin, timestamps) |
| `notificationEvents/{id}` | admins read (delivery history: sent / failed / pending / removed) — chat text is never stored |
| `notificationSettings/config` | admins edit `liveReminderMinutes`, `studioTimeZone`; server keeps cursors/flags |
| `notificationQueue`, `notificationOutbox` | server only |

## One-time setup (needs you)

1. **Firebase console → Project settings → Cloud Messaging**
   - Make sure *Firebase Cloud Messaging API (V1)* is **Enabled**.
   - *Web Push certificates* → **Generate key pair** → copy the public key into `.env` as `VITE_FIREBASE_VAPID_KEY`.
   - Check `.env` has `VITE_FIREBASE_MESSAGING_SENDER_ID` (from the web app config).
2. **Cloudflare Worker**
   ```bash
   cd workers/notifications
   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT    # paste the service-account JSON (same one Netlify uses)
   npx wrangler deploy                                  # prints https://elan-notifications.<subdomain>.workers.dev
   ```
   The service account needs **Cloud Datastore User** and **Firebase Cloud Messaging API Admin**
   (the default `firebase-adminsdk` account already has both).
3. Put that URL in `.env` as `VITE_NOTIFY_URL`, then deploy the apps and rules:
   ```bash
   npx firebase deploy --only firestore:rules,firestore:indexes
   npm run build && npm run build:admin && npx firebase deploy --only hosting:main,hosting:admin
   npx netlify deploy --prod --build --site df22c907-4609-4b5b-b6a1-697a37aa2068   # access/live queue events
   ```
4. On your phone: open Élan from the Home Screen → profile → Notifications → Settings → **Turn on notifications** → **Send a test**.

Until steps 1–3 are done the app behaves as before: push UI says "not set up yet", nothing is sent.

## Costs & limits (checked Dec 2026 — confirm on the pricing pages)

- **FCM**: no charge. **Workers free plan**: 100k requests/day, 10 ms CPU and **50 outbound requests per run**
  — each push is one request, so a run sends up to ~40 and the rest go to the outbox, sent by the next
  minute's cron. On Workers Paid raise `SUBREQUEST_LIMIT` in `wrangler.toml`. 5 cron triggers per account (this uses 1).
- **Firestore** (free: 50k reads / 20k writes a day): cron ≈ 3 reads a minute (~5k/day) when idle.
  A chat message reads (devices + device owners × 2) and writes nothing per person; a notice or live
  reminder writes one in-app item per eligible member.

## Cache (Cloudflare KV `NOTIFY_CACHE`)

The member list (role/status/class + notification settings only — no names or emails) and the Google
access token are cached for ~3 min / ~55 min, shared by all Worker instances. This keeps requests
inside the free plan's 10 ms CPU limit and saves Firestore reads. A settings change clears the list
at once; a role or class change can take up to 3 minutes — except **admin alerts, which always read
the current admins live**. KV free tier: 100k reads / 1k writes a day (this uses a few hundred writes at most).

## iPhone / iPad

Web push works only for the **installed** app (Add to Home Screen) on iOS/iPadOS 16.4+. The settings
page detects Safari-in-a-tab and shows the install steps instead of a button; permission is only
requested from a tap. Desktop Chrome/Edge/Firefox/Safari and Android work in the browser or installed.

**Time Sensitive:** not available to web apps — iOS only offers the Time Sensitive interruption level to
native App Store apps with Apple's entitlement, and Web Push (incl. Declarative Web Push, iOS 18.4) has
no such field. What we do instead: live pushes are sent with high urgency and expire when they stop
being useful (reminders at class start, "we're live" after 30 min). Members can let Élan through a
Focus (Settings → Focus → [Focus] → Apps → add Élan) and set it to *Immediate Delivery* in
Settings → Notifications → Élan if they use Scheduled Summary.

## Tests

`npm run test:notify` — the Worker end to end on the Firestore emulator (fake Google keys + fake FCM).
`npm run test:feature-rules` covers the notification rules. Both are in `npm run test:all`.

## Manual checklist after deploy

- [ ] Test push arrives on iPhone (installed), Android and a desktop browser; tapping opens the right page
- [ ] Chat message: others get it, sender doesn't, someone with chat off doesn't
- [ ] Thread reply reaches the thread's people only
- [ ] New active notice → push once; editing it → nothing
- [ ] Access request from /register → only admins get "New User Access Request" (within ~5 min)
- [ ] Remove an admin's role → they stop getting admin alerts
- [ ] Schedule a class 35 min out → 30- and 10-minute reminders; cancel one → no reminders, "Class Cancelled" instead
- [ ] Start a class → "We're Live!" once
- [ ] Sign out → that device stops getting your notifications
- [ ] Élan Admin → Notifications → Delivery history shows the counts
