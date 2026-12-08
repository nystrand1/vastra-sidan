# Push notifications — design

Date: 2026-12-08
Status: Approved

## Purpose

Västra Sidan wants to build hype around away trips, and more generally have a direct line to
supporters about what's going on. Push notifications on people's phones (and desktops) do both:
a push when a trip opens, when an extra bus is added, when seats are running out, when news is
published, and whenever the board has something to say.

The site becomes an installable web app (PWA) and sends standard web push from our own server.
No app stores, no third-party push service.

## Decisions

Decided in the conversation:

| Question | Decision |
| --- | --- |
| How | PWA + standard web push (Web Push protocol, VAPID), sent from this app. Not Capacitor, not a hosted service like OneSignal. The device table is built so native app tokens can be added later. |
| Who can subscribe | Anyone, signed in or not. Signing in only adds the personal notifications. |
| Away-trip notifications | New trip published; extra bus added to a published trip; seats running out; a reminder 48 h before departure that cancelling closes 36 h before. |
| Cancellation reminder audience | Only travellers on that trip whose device is linked to their account (signed in on that device). Email reminders may come later; not part of this. |
| News | WordPress calls the app (a webhook) when a post is published. No polling. |
| Admin notifications | From a new admin page. Audience: everyone following a topic, or the travellers on one trip (optionally one bus). With a link and a preview. |
| Scheduling | Not now. Every push goes out when it's sent. |

My calls (marked ★ where they appear below, so they're easy to check):

| Question | Call |
| --- | --- |
| Topics | Bortaresor, Nyheter, Krönikor, Från föreningen, plus Mina resor (personal). All on when someone turns notifications on. |
| "Seats running out" | Once per trip when free seats first drop to 10 or fewer (and above 0). An extra bus lets it fire once more. |
| Quiet hours | Pushes the server decides to send on its own schedule (seats running out, cancellation reminder) wait for 08:00–21:00 Stockholm time. Pushes caused by a person acting (publishing a trip or post, an admin sending) go at once. |
| Per-post opt-out in WordPress | A "Skicka notis" checkbox on news and chronicles, ticked by default. |
| Admin links | Only paths on this site (starting with `/`). |
| Click tracking | Links get `?utm_source=push&utm_campaign=<kind>` so Google Analytics shows what people opened. |
| Offline support | None. The service worker only handles push; it never caches pages. |
| Extra bus right after publishing | No `EXTRA_BUS` until a trip has been announced for an hour, so a forgotten bus added minutes later doesn't send a second push. |
| Editing old posts | No push for a post first published more than 24 h ago, since WordPress calls on every save. |
| WordPress code | New code in an mu-plugin (`wp-content/mu-plugins/vss-push.php`), not in the parent theme's `vss-functions.php`, which a theme update would wipe. |
| Push addresses | Only the browsers' own push services are accepted, so nobody can make the server call arbitrary URLs. |

## Goals, non-goals, anti-goals

**Goals**
- A supporter can turn on notifications in a couple of taps on Android and desktop, and on iPhone
  after adding the site to their home screen, with the site explaining how.
- New trips and extra buses reach every follower within a minute or so of being published in
  WordPress. News within a couple of minutes.
- Signed-in travellers get the cancellation reminder for every refundable trip they're on.
- Admins can send a message to a topic or a trip's travellers without help from a developer.

**Non-goals**
- Store apps (Capacitor), offline browsing, scheduled pushes, email reminders.
- Per-trip or per-opponent subscriptions ("only Stockholm trips").
- A notification inbox on the site.

**Anti-goals** (failure even if it technically works)
- Spam. Any push sent twice, a wave of pushes for old trips or posts on launch day, or a stream of
  "seats left" messages. Every automatic push has a key that guarantees it's sent at most once.
- Nagging. The browser's permission prompt is only ever shown after a tap on our own button,
  never on page load. (iOS also requires this.)
- Breaking the site for people who never install it. Nothing changes for them except an optional
  banner.

## Approaches considered

**A. PWA + standard web push (chosen).** A web app manifest and a service worker in this app; the
server sends with the `web-push` npm library straight to the browsers' own push services (Google,
Apple, Mozilla). Free, no accounts with anyone, all code here. Works in the browser on Android and
desktop. On iPhone (iOS 16.4+) only after "Lägg till på hemskärmen"; that works in Sweden too.

**B. Capacitor apps in the App Store and Google Play,** pushing through Firebase and APNs. Skips
the home-screen step on iPhone and gives a "real app", but costs 99 USD/year (Apple) plus 25 USD
(Google), needs a Mac to build, store review on every release, and Apple often rejects apps that
are mostly a wrapped website (guideline 4.2), push alone reportedly not being enough. Desktop would
still need web push, so two systems.

**C. A hosted push service (OneSignal or similar).** Less code for subscribing and sending, but
the triggers stay ours, admins would send from the provider's dashboard instead of `/admin`,
subscriber data sits with a third party, and linking devices to accounts goes through their API.

A was picked: it covers every notification above, costs nothing to run and lives in this codebase.
If too few iPhone users install the web app, B can be added later on top of the same backend
(`PushDevice.channel`).

## Background: how things work today

- **No PWA yet.** No manifest, no service worker. Icons in `public/favicon/` stop at 192×192;
  `_app.tsx` links them.
- **Away trips** come from WordPress. Each time an away game is saved, the theme's
  `my_post_title_updater` (on `acf/save_post`, in `themes/storefront/inc/vss-functions.php` on the
  WordPress server) fires the WP Webhooks plugin's `awaygames-correct` webhook, which POSTs
  `cron.syncEvents?cron-key=…`. It runs after ACF has saved the fields, so the buses are there.
  The other jobs (`releaseExpiredSeatHolds` every ~5 min, `syncTicketSales` every 15 min) are
  WP-Cron events in the same file. `syncEvents` (`src/server/api/routers/cron.ts`)
  upserts each trip with `upsertEvent` and each bus with `upsertBus` (`src/server/utils/cron.ts`),
  which return whether the row is new or changed. `VastraEvent.active` is `status === "publish"`.
  Trips more than 7 days old are skipped.
- **Free seats** = `bus.seats` − seat-holding passengers (`busesWithBookedSeats` /
  `seatHoldingPassengerWhere` in `src/server/utils/busCapacity.ts`): paid, or booked and waiting up
  to 15 minutes for payment.
- **Cancelling** closes 36 h before `VastraEvent.date` (`isEventCancelable`,
  `src/server/utils/event.ts`), and only for trips with `refundable = true`.
- **A user's trips** are found by email: seats where `Participant.email` is theirs, plus seats they
  paid for (`StripePayment.payerEmail`) that were never transferred (`getMyBookings`,
  `src/server/utils/user/getMyBookings.ts`). Emails are compared with `normaliseEmail`.
- **News and chronicles** are not stored here. Pages read WordPress over GraphQL with ISR
  (`/nyheter/[id]`, `/kronikor/[id]`, `fallback: "blocking"`). `revalidatePages`
  (`src/server/utils/revalidate.ts`) refreshes cached pages on demand.
- **Auth** is Better Auth; `User.email` is unique. Sign-out happens in `Navigation.tsx` and
  `konto.tsx`.
- **Cron calls** authenticate with `?cron-key=` (`cronProcedure`).
- **Background work** already has a pattern: login codes are emailed in the background and tests
  wait for them (`settleLoginCodes` in `test/helpers/auth.ts`).

## What supporters see

### Turning notifications on: `/notiser`

A new public page, linked from the nav menu and from `/konto`. It shows one of these states:

```
┌──────────────────────────────────────────────┐
│  Notiser                                     │
│                                              │
│  Få en notis när en ny bortaresa släpps,     │
│  när det sätts in en extrabuss och när det   │
│  händer något i föreningen.                  │
│                                              │
│  [ Slå på notiser ]                          │
└──────────────────────────────────────────────┘

iPhone, in Safari (not installed):
┌──────────────────────────────────────────────┐
│  På iPhone behöver du först lägga till       │
│  Västra Sidan på hemskärmen:                 │
│  1. Tryck på Dela  [⬆]                       │
│  2. Välj "Lägg till på hemskärmen"           │
│  3. Öppna Västra Sidan från hemskärmen och   │
│     kom tillbaka hit                         │
└──────────────────────────────────────────────┘

Turned on:
┌──────────────────────────────────────────────┐
│  Notiser är på för den här enheten           │
│                                              │
│  [✓] Bortaresor     nya resor, extrabussar,  │
│                     få platser kvar          │
│  [✓] Nyheter                                 │
│  [✓] Krönikor                                │
│  [✓] Från föreningen                         │
│  [✓] Mina resor     påminnelser om resor du  │
│                     är bokad på              │
│      (Logga in för att få dessa) ← signed out│
│                                              │
│  [ Skicka en testnotis ]  [ Stäng av ]       │
└──────────────────────────────────────────────┘
```

Other states: the browser doesn't support push ("Din webbläsare stöder inte notiser"), or
permission was denied ("Notiser är blockerade, ändra i webbläsarens inställningar").

Settings are per device. ★ Every topic starts on. "Skicka en testnotis" sends a push to this device
only, so people can check it works.

**Entry points** (all only when the feature flag is on, and never on admin pages):
- ★ A dismissible banner like `AccountBanner` on `/` and `/bortaresor`: "Få en notis när nästa
  bortaresa släpps → Slå på notiser". Dismissal is stored per browser the same way. Hidden once
  notifications are on.
- ★ On the booking confirmation page, for signed-in users without notifications: "Vill du få en
  påminnelse innan avresan? Slå på notiser".

### Notifications

| Kind | When | To | Example | Opens | Once-only key |
| --- | --- | --- | --- | --- | --- |
| `NEW_TRIP` | A trip becomes active in `syncEvents` (new row that's active, or inactive → active), departing in the future | Bortaresor | **Ny bortaresa: Hammarby borta 14 mars** · Bokningen är öppen – säkra din plats! | `/bortaresor/<id>` | `new-trip:<eventId>` |
| `EXTRA_BUS` | A new bus appears in `syncEvents` on a trip that was already active with at least one bus before this sync, and was announced over an hour ago ★ | Bortaresor | **Extrabuss till Hammarby borta!** · Fler platser finns nu – anmäl dig nu! | `/bortaresor/<id>` | `extra-bus:<busId>` |
| `FEW_SEATS` | Cron: an active, future trip has 1–10 free seats in total ★ | Bortaresor | **Snart fullt till Hammarby borta** · Bara 8 platser kvar! | `/bortaresor/<id>` | `few-seats:<eventId>:<number of buses>` |
| `CANCEL_REMINDER` | Cron: a refundable trip departs in 36–48 h | Mina resor, travellers on the trip only | **Hammarby borta på lördag** · Kan du inte åka? Du kan ändra din bokning fram till torsdag 07:00. | `/mina-bussresor` | `cancel-reminder:<eventId>` |
| `NEWS` | WordPress webhook, "Skicka notis" ticked | Nyheter | **Nyhet:** *post title* · first ~100 characters | `/nyheter/<slug>` | `post:<wpId>` |
| `CHRONICLE` | WordPress webhook, "Skicka notis" ticked | Krönikor | **Ny krönika:** *title* · author | `/kronikor/<slug>` | `post:<wpId>` |
| `ADMIN` | An admin sends | A topic, or a trip's (bus's) travellers with Mina resor on | Free text | Optional site path | none |

Copy is a starting point; the builder can polish it. Train trips exist (`isTrainEvent`,
`getTransportLabels` in `src/utils/transport.ts`): ★ the trip copy uses those labels, so a train trip
never says "buss". The cancellation reminder shows the cutoff time (departure − 36 h) in Swedish.
★ It says "ändra din bokning" rather than "avboka", because a seat someone received by transfer
can't be cancelled, only transferred on; both close at 36 h (the booking's manage page,
`/bortaresor/avboka`, reached from `/mina-bussresor`).

Putting the number of buses in the `FEW_SEATS` key is what lets an extra bus reset it.

★ The `EXTRA_BUS` conditions keep a just-published trip from also announcing its buses: an admin
who publishes a trip and adds a forgotten second bus a few minutes later, or a sync that sees the
trip before all its buses are saved, gets only `NEW_TRIP`. A trip that was active before launch has
no `new-trip` message and counts as announced.

## Admin: `/admin/notiser`

Linked from `/admin`. Admin only (`adminProcedure`).

```
┌────────────────────────────────────────────────────────┐
│  Skicka notis                                          │
│  Rubrik   [ Buss 2 är försenad                 ] 30/50 │
│  Text     [ Vi är ca 20 min sena till Arlanda… ] 42/150│
│  Länk     [ /bortaresor/123           ] (valfri)       │
│  Till     (•) Ämne  [ Från föreningen ▾ ]              │
│           ( ) Resenärer  [ Hammarby 14 mars ▾ ] [ Buss 2 ▾ / Alla bussar ] │
│                                                        │
│  Förhandsvisning:  ┌──────────────────────────────┐    │
│                    │ [logo] Västra Sidan          │    │
│                    │ Buss 2 är försenad           │    │
│                    │ Vi är ca 20 min sena till…   │    │
│                    └──────────────────────────────┘    │
│  Når 37 enheter                                        │
│  [ Skicka test till mig ]   [ Skicka ]                 │
├────────────────────────────────────────────────────────┤
│  Skickade                                              │
│  8 dec 14:02  Buss 2 är försenad   Resenärer, Buss 2   │
│               37 skickade · 35 levererade · 2 fel      │
│  6 dec 09:15  Ny bortaresa: Hammarby…  (automatisk)    │
│               …                                        │
└────────────────────────────────────────────────────────┘
```

- "Når N enheter" is the live recipient count for the chosen audience.
- "Skicka" asks for confirmation ("Skicka till 37 enheter?").
- "Skicka test till mig" sends only to the admin's own linked devices.
- Trips in the picker: active trips departing in the future or within the last day (match-day
  messages after departure).
- The history lists every push, automatic ones too, newest first, with counts.

## Data model

```prisma
enum PushChannel {
  WEB
  // IOS, ANDROID later, if store apps are ever added
}

/// One browser/device that has turned notifications on. Not named PushSubscription, which is the
/// browser API type the client code also uses.
model PushDevice {
  id             String      @id @default(cuid())
  createdAt      DateTime    @default(now())
  updatedAt      DateTime    @updatedAt
  channel        PushChannel @default(WEB)
  endpoint       String      @db.Text
  /// sha256 of endpoint; MySQL can't put a unique index on the full TEXT
  endpointHash   String      @unique @db.Char(64)
  p256dh         String
  auth           String
  /// Whoever is signed in on this device, if anyone. Cleared on sign-out and account deletion.
  /// No relation, like Participant.userId; deleteAccount clears it explicitly.
  userId         String?
  awayGames      Boolean     @default(true)
  news           Boolean     @default(true)
  chronicles     Boolean     @default(true)
  announcements  Boolean     @default(true)
  myTrips        Boolean     @default(true)
  lastSuccessAt  DateTime?
  userAgent      String?     @db.Text

  @@index([userId])
}

enum PushKind {
  NEW_TRIP
  EXTRA_BUS
  FEW_SEATS
  CANCEL_REMINDER
  NEWS
  CHRONICLE
  ADMIN
  TEST
}

/// One notification sent to some audience. Also the once-only guard for automatic pushes.
model PushMessage {
  id             String    @id @default(cuid())
  createdAt      DateTime  @default(now())
  kind           PushKind
  /// e.g. "new-trip:123". Unique, so the same automatic push can never be sent twice,
  /// even if two cron runs overlap. NULL for ADMIN and TEST.
  onceKey        String?   @unique
  title          String
  body           String    @db.Text
  url            String?
  /// Human-readable audience for the admin history, e.g. "Bortaresor" or "Resenärer: Hammarby 14 mars, Buss 2"
  audience       String
  eventId        String?
  busId          String?
  sentByUserId   String?
  recipientCount Int       @default(0)
  deliveredCount Int       @default(0)
  failedCount    Int       @default(0)
  finishedAt     DateTime?
}
```

`PushDevice.userId`, and `eventId`, `busId` and `sentByUserId` on `PushMessage`, have no
relation, like `Participant.userId`.

Claiming a once-only push is inserting its `PushMessage`. If the insert fails on `onceKey`, it was
already sent and nothing happens.

## Server

### Sending (`src/server/utils/push/`)

- **`web-push`** with VAPID keys from env. `send(subscription, payload, options)` wraps it so tests
  can intercept the HTTP call (see Testing).
- **Payload** (JSON, encrypted by `web-push`): `{ title, body, url, tag, kind }`. `url` already has
  the `utm_` parameters ★.
- **Options:** TTL 24 h, except the cancellation reminder: until the 36 h cutoff (no point
  delivering it after). `Urgency: high` for admin messages to trip travellers, `normal` otherwise.
  `Topic` header = the once-only key (shortened to Web Push's 32-character limit, e.g. a hash) so a
  phone that was off only gets the latest version of a message.
- **`sendPush(message, audience)`**: creates the `PushMessage` (claiming the `onceKey`), resolves
  the recipients, sets `recipientCount`, and returns. The actual sending runs **in the background**
  in the Node process (the standalone server is long-lived), with a concurrency limit (~20), then
  updates the counts and `finishedAt`. Callers (WP-Cron, the webhook, the admin page) never wait
  for thousands of sends. Tests wait with a `settlePushes()` helper, like `settleLoginCodes`.
- **Responses:** `201` → delivered, sets `lastSuccessAt`. `404`/`410` → the device unsubscribed,
  delete the `PushDevice`. Anything else → `failedCount`, logged; one Sentry event per
  message (not per device) when failures are above a few percent.
- **Recipients:**
  - Topic: subscriptions with that topic column on.
  - Trip (optionally bus): seats on the trip that hold a seat now (paid, not cancelled, not refunded
    or refund pending), the holder's email plus the payer's email for seats never transferred (the
    same rule as `getMyBookings`), normalised → `User` by email → their subscriptions with
    `myTrips` on. Each device once, even if it holds several seats.
  - Test: the given subscription, or for admins, all subscriptions with their `userId`.
- **Quiet hours ★:** cron-driven kinds (`FEW_SEATS`, `CANCEL_REMINDER`) are skipped outside
  08:00–21:00 Europe/Stockholm. They are picked up by the first run after 08:00. A cancellation
  reminder whose window (36–48 h) has passed by then is not sent.

### Router `notifications` (`src/server/api/routers/notifications.ts`)

| Procedure | Type | What |
| --- | --- | --- |
| `syncDevice` | public | `{ endpoint, keys: { p256dh, auth }, userAgent }` → upserts by `endpointHash`, sets `userId` to the session user or `null`. Returns the topic settings. Called after subscribing, on app load when a subscription exists, and right after sign-in and sign-out. |
| `updateTopics` | public | `{ endpoint, topics }` → updates the columns. |
| `unsubscribe` | public | `{ endpoint }` → deletes the row. |
| `sendTest` | public | `{ endpoint }` → a `TEST` push to that device. Rate-limited (e.g. 3 per 10 min per device). |
| `admin.preview` | admin | `{ audience }` → recipient count. |
| `admin.send` | admin | `{ title, body, url?, audience }` → `ADMIN` push. Zod: title ≤ 50, body ≤ 150, `url` must start with `/`. |
| `admin.sendTestToMe` | admin | Same input → `TEST` push to the admin's own devices. |
| `admin.history` | admin | Paged `PushMessage` list. |

The endpoint itself is the device's secret: it's random and only that browser knows it, so the
public procedures are keyed by it. The worst anyone with someone else's endpoint could do is change
that device's topics.

★ `syncDevice` only accepts `https` endpoints on the browsers' push services (Google
`fcm.googleapis.com`, Apple `*.push.apple.com`, Mozilla `*.push.services.mozilla.com`, Microsoft
`*.notify.windows.com`; the test host in tests). Otherwise anyone could make our server POST to any
URL.

★ Account changes: "Logga ut på alla enheter" (`/konto`) also unlinks every device of that user;
deleting the account unlinks them (`deleteAccount` clears `userId`). Both leave the devices subscribed to their
topics. With `ENABLE_LOGIN` off, "Mina resor" is hidden on `/notiser` for everyone but admins.

Admin procedures can live under the existing `admin` router instead if that fits better; builder's
call.

### Triggers

**`cron.syncEvents`**: while upserting, note for each trip whether it existed and was active
*before* this sync, and which bus IDs are new. After the upserts and the revalidation:
- trip active now, not active (or not there) before, departing in the future → `NEW_TRIP`. On
  launch day every current trip is already active, so nothing is sent for them; no backfill needed.
- trip active before and now, with a bus that didn't exist before → `EXTRA_BUS` per new bus.
- a new trip with several buses → only `NEW_TRIP`.

`upsertEvent` / `upsertBus` return `true` for a new row and for a changed one, so they can't tell
the two apart; the builder can change their return values or read the state before upserting.

**`cron.sendTripNotifications`** (new; WP-Cron every 10 minutes): for active trips departing in the
future,
- free seats in total (same count the booking page shows) between 1 and 10 → `FEW_SEATS`;
- `refundable` and departing in 36–48 h → `CANCEL_REMINDER`.

Both skip quiet hours. The `onceKey` makes overlapping or repeated runs harmless.

**`cron.notifyWordpressPost`** (new; called by WordPress): input `{ postId, type: "news" |
"chronicle" }`. Fetches the post from WordPress GraphQL by database ID (a new query next to
`news.gql` / `chronicles.gql`), and does nothing if the post isn't published, "Skicka notis" is
unticked, or ★ it was first published more than 24 hours ago (WordPress calls on every save, so
without this, editing an old post after launch would announce it). Otherwise it revalidates `/`,
`/nyheter` (or `/kronikor`) and the post's page so the link shows the new post, then sends
`NEWS`/`CHRONICLE` with `onceKey = post:<id>`. The webhook body only carries the ID; title and text
always come from GraphQL.

### WordPress changes (on the WordPress server, over SSH)

The theme isn't in a repo; it's edited on the server over SSH, the way the failing-cron
investigation did it (key `~/.ssh/vastrasidan.pem`). Back up first, and keep backups **outside the
web root** (`/var/backups/`): a `.bak` file in the theme folder is served as plain text and leaks the
CRON_KEY.

★ The new code goes in a small must-use plugin, `wp-content/mu-plugins/vss-push.php`, not in
`vss-functions.php`. That file sits in the Storefront parent theme, so a theme update would wipe
it; an mu-plugin survives theme updates and can't be switched off by mistake. Moving the existing
code out of the theme is a separate job.

1. A WP-Cron event every 10 minutes that POSTs `cron.sendTripNotifications?cron-key=…`, like the
   existing ones.
2. For the news and chronicle post types, POST `cron.notifyWordpressPost?cron-key=…` with the post
   ID and type:
   - on `acf/save_post` when the post is published (the same hook the away-game sync uses, so the
     ACF title is saved before we read it), and
   - on `transition_post_status` from `future` to `publish`, for scheduled posts going live
     (`acf/save_post` doesn't run then; their fields were saved when they were scheduled).
   Every save of a published post calls us; `onceKey` and the 24-hour rule keep that to one push.
   Non-blocking (`wp_remote_post` with `blocking => false`) so saving in WordPress never waits on us.
3. An ACF true/false field "Skicka notis" on news and chronicles, default on, exposed to GraphQL
   as `sendNotification` in the `newsContent` and `chronicleFields` groups ★.

The calls are tRPC mutations with superjson, so the body is
`{"json":{"postId":123,"type":"news"}}` with `content-type: application/json`.

★ Build order: the ACF field goes live in WordPress first, because `pnpm compile` reads the schema
from the live WordPress GraphQL. The WordPress calls go to production, so the webhook and the
10-minute job are tested end to end there, with the feature flag off; everything else is covered by
the integration tests. There is also a dev CMS on the server (`vastrasidan_cmsdev`); if it can be
pointed at staging, test there first.

## Browser side

### Manifest

`public/manifest.webmanifest`, linked from `_app.tsx`'s `<Head>` with `theme-color`:
name and short name "Västra Sidan", `lang: "sv"`, `start_url: "/"`, `scope: "/"`,
`display: "standalone"`, theme and background colours from the site's palette, icons 192 and 512
plus a 512 maskable. New icons needed: 512×512, 512×512 maskable, and a 96×96 monochrome badge
for Android's status bar. `apple-touch-icon` stays as is.

### Service worker

`public/sw.js`, hand-written, no build plugin:
- `push`: parse the payload, `showNotification(title, { body, icon, badge, tag, data: { url } })`.
- `notificationclick`: focus an open window of the site and navigate it to `url`, or open a new one.
- `pushsubscriptionchange` (Chrome/Firefox): re-subscribe and call `syncDevice`. Safari doesn't fire
  it, which is why the app also syncs on load.
- No `fetch` handler, no caching.

Served with `Cache-Control: no-cache` (a `headers()` entry in `next.config.mjs`) so updates reach
people. Registered from `_app.tsx` on load when `serviceWorker` and `PushManager` exist.

### Client

A `usePushNotifications()` hook (`src/hooks/`) gives the page and banners: supported?, needs iOS
install?, permission, subscribed?, topics, and `enable()` / `disable()` / `setTopic()` /
`sendTest()`. `enable()` is only called from a click, asks for permission, subscribes with the
VAPID key and calls `syncDevice`.

iOS detection: iPhone/iPad and not running standalone (`display-mode: standalone` /
`navigator.standalone`). Chrome and Edge on iOS can also add to the home screen; the instructions
say "Dela → Lägg till på hemskärmen" either way.

## Things the installed app changes

Worth knowing before launch; none need code beyond what's above, but they need testing on a real
iPhone and Android phone:
- **Separate sign-in.** On iPhone the home-screen app has its own cookies, so people are signed out
  there even if signed in in Safari. `/notiser` says "Logga in för att få påminnelser om dina resor"
  next to Mina resor when signed out.
- **The sign-in link** in the code email opens in Safari, not in the installed app, so it won't
  auto-submit there. Typing the code works; passkeys work.
- **No back button** in standalone mode on iPhone. The site's own navigation must reach everything.
- **Paying.** Stripe's Payment Element runs in the page, but 3-D Secure and redirect methods use
  `return_url`. Check a full booking, including 3-D Secure, inside the installed app.

## Feature flag and rollout

- `NEXT_PUBLIC_ENABLE_NOTIFICATIONS` in `featureFlags.ts`. Off: no banners, no nav link, `/notiser`
  shows only to admins (like the rewind). Triggers still run and send to whoever is subscribed,
  which with the flag off is only admins, so the whole thing can be tested on production by the
  board before launch.
- Env vars in `src/env.mjs`, all optional so a deploy without them still builds (push is then off): `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
  (`mailto:info@vastrasidan.se`). Generate with `npx web-push generate-vapid-keys`; separate keys
  for staging and production. The keys must never change: new keys invalidate every subscription.
- Steps in `deploy/README.md`: keys, `prisma db push`, WordPress changes, test with the flag off,
  turn it on.
- AGENTS.md gets a short "Push notifications" section.

## Testing

Integration tests in `test/notifications/`, the existing way (callers, factories, Prisma
assertions, MSW):
- `test/mocks/pushService.ts`: an MSW handler for a fake push service host
  (`https://push.test/…`) that records each request's endpoint and headers (TTL, Urgency, Topic)
  and can answer `410` for chosen endpoints. Factories create subscriptions with real P-256 keys
  (`web-push` needs valid ones to encrypt). Content is asserted on `PushMessage`, not by decrypting.
- `syncEvents`: a new active trip sends `NEW_TRIP` once (second sync sends nothing); an existing
  active trip on first sync sends nothing; draft → published sends; a new bus on an active trip
  sends `EXTRA_BUS`; a new trip with two buses sends only `NEW_TRIP`.
- `sendTripNotifications`: `FEW_SEATS` at 10 free, not at 11 or 0, once; again after an extra bus;
  `CANCEL_REMINDER` reaches only devices linked to holders/payers on that trip, not to transferred-away
  payers, not for non-refundable trips; quiet hours (fake timers).
- `notifyWordpressPost`: sends once per post; unticked "Skicka notis" sends nothing; revalidates
  the pages (`test/mocks/revalidate.ts`). Needs a WordPress GraphQL mock for the new query.
- `410` deletes the subscription; counts on `PushMessage` add up.
- Admin: non-admins are refused; topic and trip/bus audiences reach the right devices; `url` must be
  a path.
- `syncDevice` links to the session user and unlinks when signed out; `deleteAccount` leaves the
  device subscribed but unlinked.

The service worker and the permission flow are checked by hand on a real iPhone (installed),
Android Chrome, and a desktop browser.

## Left to the builder

- Copy polish for notifications and pages.
- Exact component structure, the nav placement of "Notiser".
- Whether the notification procedures sit in a new router or under `admin`.
- How `upsertEvent`/`upsertBus` report new vs changed.
- Throttling `syncDevice` on load (e.g. once per tab via `sessionStorage`).
- Whether WordPress bus IDs (`buses { id }` in `awayGames.gql`) are stable when a trip is edited.
  If editing a trip can change a bus's ID, `EXTRA_BUS` would fire wrongly and needs another rule
  (e.g. bus count went up). Check before relying on it.
