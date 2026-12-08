# Push Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the site an installable web app that sends push notifications for new away trips, extra buses, trips running out of seats, a cancellation reminder for signed-in travellers, new news posts and chronicles, and messages written by admins.

**Architecture:** Standard Web Push (VAPID) from this Next.js app with the `web-push` library. Devices are stored in `PushDevice`, every notification in `PushMessage` (whose unique `onceKey` guarantees an automatic push goes out at most once). Triggers hook into the existing WordPress-driven `cron.syncEvents`, a new 10-minute `cron.sendTripNotifications`, and a new `cron.notifyWordpressPost` webhook. A hand-written service worker shows the notifications; `/notiser` and `/admin/notiser` are the UI.

**Tech Stack:** Next.js 16 Pages Router, tRPC v11, Prisma 7 (MySQL, `relationMode = "prisma"`), Better Auth, `web-push`, Vitest + MSW + Testcontainers, WordPress (WPGraphQL + ACF) edited over SSH.

**Spec:** `docs/superpowers/specs/2026-12-08-push-notifications-design.md`. Read it before starting; this plan argues from it and does not repeat its reasoning.

## Global Constraints

- All UI copy is Swedish. Notification copy is fixed in Task 5's table; tests assert it.
- Topics are exactly: `awayGames` (Bortaresor), `news` (Nyheter), `chronicles` (Krönikor), `announcements` (Från föreningen), `myTrips` (Mina resor). All start on.
- Once-only keys: `new-trip:<eventId>`, `extra-bus:<busId>`, `few-seats:<eventId>:<number of buses>`, `cancel-reminder:<eventId>`, `post:<wpDatabaseId>`. `ADMIN` and `TEST` pushes have no key.
- `FEW_SEATS` fires at 1–10 free seats in total. `CANCEL_REMINDER` fires for `refundable` trips departing in more than 36 h and at most 48 h. Both wait outside 08:00–21:00 Europe/Stockholm.
- `EXTRA_BUS` only for a trip that was active with at least one bus before the sync, whose `new-trip` message is over 1 hour old or doesn't exist.
- No news/chronicle push for a post first published (`dateGmt`) more than 24 h ago.
- Default TTL 24 h; cancellation reminder TTL = seconds until departure − 36 h. Urgency `high` only for trip-audience `ADMIN` pushes.
- Every link gets `utm_source=push&utm_campaign=<kind in lower case>`.
- Admin push: title ≤ 50, body ≤ 150 characters, optional link must start with `/` and not `//`.
- Push endpoints are only accepted on `https` hosts: `fcm.googleapis.com`, `*.push.apple.com`, `updates.push.services.mozilla.com` / `*.push.services.mozilla.com`, `*.notify.windows.com`, default port only.
- The permission prompt is only ever requested from a click handler.
- The service worker has no `fetch` handler and caches nothing.
- `NEXT_PUBLIC_ENABLE_NOTIFICATIONS` off: no banners or nav link, `/notiser` is 404 for everyone except admins; triggers still run.
- VAPID env vars are optional in `src/env.mjs`; without them the server sends nothing (claims no once-key) and the client treats push as unsupported.
- Prisma enums/types in anything a page imports come from `~/generated/prisma/browser`, never `client`.
- Production changes (WordPress server, GitHub variables, production database) need the user's go-ahead in chat before each one.

## Review Focus

1. **Admin link `//evil.example`** (protocol-relative) must be rejected, not just "doesn't start with /". Test in Task 8.
2. **A seat paid for by A and transferred to B**: the cancellation reminder must reach B's device and not A's. Test in Task 3.
3. **Two overlapping syncs or cron runs** must not send a push twice; the unique `onceKey` insert is the guard, and a duplicate-key error must be swallowed, not thrown out of `syncEvents`. Test in Task 2 (`Promise.all` of two identical sends).
4. **A device that signs out, then someone else signs in in the same tab** must end up linked to the new user, not the old one. Test in Task 4 (server side), and `PushDeviceSync` in Task 9 syncs on every change of user id, not once per tab.
5. **Editing a published post from before launch** must not announce it. Test in Task 7.

---

## File Structure

**Create**
- `src/utils/push.ts`: topics, labels, `isAllowedPushEndpoint` (shared by client and server).
- `src/server/utils/push/endpoint.ts`: `hashEndpoint`.
- `src/server/utils/push/webPush.ts`: VAPID config and one delivery.
- `src/server/utils/push/audience.ts`: who receives a push.
- `src/server/utils/push/send.ts`: `sendPush`, background delivery, counts.
- `src/server/utils/push/copy.ts`: notification texts.
- `src/server/utils/push/tripAnnouncements.ts`: `NEW_TRIP` / `EXTRA_BUS` from `syncEvents`.
- `src/server/utils/push/tripReminders.ts`: `FEW_SEATS` / `CANCEL_REMINDER`, quiet hours.
- `src/server/utils/push/wordpressPost.ts`: `NEWS` / `CHRONICLE`.
- `src/server/utils/push/testLimits.ts`: rate limit for test pushes.
- `src/server/wpGraphql/push.gql`: post-by-ID queries.
- `src/server/api/routers/notifications.ts`: device and admin procedures.
- `src/utils/pushClient.ts`: browser helpers.
- `src/hooks/usePushNotifications.ts`: the page/banner state.
- `src/components/common/PushDeviceSync.tsx`: registers the service worker, keeps the device linked to whoever is signed in.
- `src/pages/notiser.tsx`, `src/pages/admin/notiser.tsx`, `src/components/admin/PushComposer.tsx`, `src/components/admin/PushHistory.tsx`.
- `public/manifest.webmanifest`, `public/sw.js`, `public/icons/icon-192.png`, `icon-512.png`, `icon-512-maskable.png`, `badge-96.png`, `scripts/push/make-icons.ts`.
- `deploy/wordpress/vss-push.php`: the WordPress must-use plugin (source of truth; copied to the server).
- `test/mocks/pushService.ts`, `test/helpers/push.ts`, `test/notifications/*.test.ts`.

**Modify**
- `prisma/schema.prisma`, `src/env.mjs`, `.env.example`, `.env.test`, `src/utils/featureFlags.ts`, `src/utils/zodSchemas.ts`, `package.json`.
- `src/server/api/root.ts`, `src/server/api/routers/cron.ts`, `src/server/api/routers/user.ts`.
- `src/pages/_app.tsx`, `next.config.mjs`, `src/components/layouts/Navigation.tsx`, `src/components/common/AccountBanner.tsx`, `src/pages/konto.tsx`, `src/pages/bortaresor/tack.tsx`, `src/pages/admin/index.tsx`.
- `test/mocks/server.ts`, `test/setup/hooks.ts`, `test/helpers/factories.ts`.
- `.github/workflows/deploy.yml`, `deploy/README.md`, `AGENTS.md`.

---

### Task 1: Data model, config and test harness

**Files:**
- Modify: `prisma/schema.prisma`, `src/env.mjs`, `.env.example`, `.env.test`, `src/utils/featureFlags.ts`, `package.json`, `test/mocks/server.ts`, `test/setup/hooks.ts`, `test/helpers/factories.ts`
- Create: `src/utils/push.ts`, `src/server/utils/push/endpoint.ts`, `test/mocks/pushService.ts`
- Test: `test/notifications/endpoints.test.ts`

**Interfaces:**
- Produces:
  - Prisma: `enum PushChannel { WEB }`, `enum PushKind { NEW_TRIP EXTRA_BUS FEW_SEATS CANCEL_REMINDER NEWS CHRONICLE ADMIN TEST }`, `model PushDevice`, `model PushMessage` exactly as in the spec's Data model section (the spec's `PushDevice.userId` has no relation; `endpointHash` is `@unique @db.Char(64)`; `PushMessage.onceKey` is `String? @unique`). Add `@@index([createdAt])` to `PushMessage` for the history.
  - `src/utils/push.ts`: `PUSH_TOPICS = ["awayGames","news","chronicles","announcements","myTrips"] as const`, `type PushTopic`, `BROADCAST_TOPICS` (the first four), `type BroadcastTopic`, `type PushTopics = Record<PushTopic, boolean>`, `TOPIC_LABELS: Record<PushTopic, { label: string; description?: string }>` (labels and descriptions from the spec's `/notiser` sketch), `isAllowedPushEndpoint(endpoint: string): boolean`.
  - `src/server/utils/push/endpoint.ts`: `hashEndpoint(endpoint: string): string` (sha256, hex, 64 chars).
  - `featureFlags.ENABLE_NOTIFICATIONS: boolean`.
  - env: server `VAPID_PRIVATE_KEY?: string`, `VAPID_SUBJECT: string` (default `"mailto:info@vastrasidan.se"`, must start with `mailto:`); client `NEXT_PUBLIC_VAPID_PUBLIC_KEY?: string`, `NEXT_PUBLIC_ENABLE_NOTIFICATIONS: "true" | "false"` (default `"false"`).
  - `test/mocks/pushService.ts`: `interface PushRequest { endpoint: string; ttl: number; urgency: string | null; topic: string | null; vapid: boolean }`, `getPushRequests(): PushRequest[]`, `pushServiceResponds(endpoint: string, status: number): void`, `resetPushService(): void`, `pushServiceHandlers`. Handlers accept POSTs to `https://fcm.googleapis.com/fcm/send/:token` and `https://web.push.apple.com/:token`, record them, and answer `201` unless told otherwise. `vapid` = the `authorization` header starts with `vapid `.
  - `test/helpers/factories.ts`: `createPushDevice({ userId?: string | null; topics?: Partial<PushTopics>; host?: "fcm" | "apple" }): Promise<PushDevice>`, endpoint `https://fcm.googleapis.com/fcm/send/device-<n>` (or `https://web.push.apple.com/device-<n>`), real keys: `p256dh` = an uncompressed P-256 public key from `crypto.createECDH("prime256v1")`, `auth` = 16 random bytes, both base64url.

- [ ] **Step 1: Add the dependency and VAPID test keys**

Run: `pnpm add web-push && pnpm add -D @types/web-push && npx web-push generate-vapid-keys --json`
Put the generated pair in `.env.test` as `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`, plus `NEXT_PUBLIC_ENABLE_NOTIFICATIONS="true"`. Add the three names with empty values and a comment ("generate with `npx web-push generate-vapid-keys`; never change them in production") to `.env.example`.

- [ ] **Step 2: Write the failing test**

```ts
// test/notifications/endpoints.test.ts
describe("which push addresses the server accepts", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://web.push.apple.com/QGx1",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-db5p.notify.windows.com/w/?token=abc"
  ])("accepts %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(true));

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com.evil.test/x",
    "https://evilpush.apple.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/x",
    "not a url"
  ])("rejects %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(false));
});
```

- [ ] **Step 3: Run it to make sure it fails**

Run: `pnpm test test/notifications/endpoints.test.ts`
Expected: FAIL, `isAllowedPushEndpoint` can't be imported.

- [ ] **Step 4: Implement everything in Produces**

Schema, env (server + client + `runtimeEnv`), feature flag, `src/utils/push.ts`, `endpoint.ts`, the push service mock (register `...pushServiceHandlers` in `test/mocks/server.ts`; call `resetPushService()` in `beforeEach` in `test/setup/hooks.ts`), and the factory. Then `pnpm prisma generate`.

- [ ] **Step 5: Run the test and the type check**

Run: `pnpm test test/notifications/endpoints.test.ts && pnpm exec tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma src/env.mjs .env.example .env.test src/utils/featureFlags.ts src/utils/push.ts src/server/utils/push/endpoint.ts package.json pnpm-lock.yaml test/
git commit -m "Push notifications: data model, config and test harness"
```

---

### Task 2: Sending

**Files:**
- Create: `src/server/utils/push/webPush.ts`, `src/server/utils/push/audience.ts`, `src/server/utils/push/send.ts`, `test/helpers/push.ts`
- Modify: `test/setup/hooks.ts`
- Test: `test/notifications/send.test.ts`

**Interfaces:**
- Consumes: Task 1's models, `hashEndpoint`, `PushTopic`, push service mock, `createPushDevice`.
- Produces:
  - `webPush.ts`: `interface PushPayload { title: string; body: string; url: string; tag: string; kind: PushKind }`, `type DeliveryResult = "delivered" | "gone" | "failed"`, `isPushConfigured(): boolean`, `deliver(device: Pick<PushDevice, "endpoint" | "p256dh" | "auth">, payload: PushPayload, options: { ttl: number; urgency: "normal" | "high"; topic?: string }): Promise<DeliveryResult>`. `404`/`410` from the push service → `"gone"`; any other error → `"failed"`.
  - `audience.ts`: `type PushAudience = { type: "topic"; topic: PushTopic } | { type: "trip"; eventId: string; busId?: string } | { type: "user"; userId: string } | { type: "device"; deviceId: string }`, `resolveRecipients(prisma: PrismaClient, audience: PushAudience): Promise<PushDevice[]>`. In this task `trip` throws `"not implemented"`; Task 3 fills it in. `user` ignores topics.
  - `send.ts`: `DEFAULT_TTL_SECONDS = 86_400`, `interface SendPushInput { kind: PushKind; onceKey?: string; title: string; body: string; path?: string; audience: PushAudience; audienceLabel: string; eventId?: string; busId?: string; sentByUserId?: string; ttlSeconds?: number; urgency?: "normal" | "high" }`, `interface SendPushResult { messageId: string; recipientCount: number }`, `sendPush(prisma: PrismaClient, input: SendPushInput): Promise<SendPushResult | null>` (null = not configured, or `onceKey` already used), `pushesDelivered(): Promise<void>`, `withUtm(path: string, kind: PushKind): string`.
  - `test/helpers/push.ts`: `settlePushes = pushesDelivered`.

- [ ] **Step 1: Write the failing tests**

`test/notifications/send.test.ts`, each test ends with `await settlePushes()` before asserting:
- `"sends to every device following the topic, and only those"`: devices A (default), B (`awayGames: false`), C (`host: "apple"`); `sendPush({ kind: "NEW_TRIP", onceKey: "new-trip:1", title: "T", body: "B", path: "/bortaresor/1", audience: { type: "topic", topic: "awayGames" }, audienceLabel: "Bortaresor" })` → result `recipientCount: 2`; `getPushRequests().map(r => r.endpoint).sort()` equals `[A.endpoint, C.endpoint].sort()`; every request `vapid: true`; the `PushMessage` has `deliveredCount: 2, failedCount: 0`, `finishedAt` set, `url: "/bortaresor/1?utm_source=push&utm_campaign=new_trip"`.
- `"never sends the same once-only push twice, even at the same time"`: `await Promise.all([sendPush(same input), sendPush(same input)])` → exactly one result non-null; one `PushMessage`; one request per device.
- `"forgets a device whose push service says it's gone"`: `pushServiceResponds(device.endpoint, 410)` → device row deleted; `deliveredCount: 0, failedCount: 0`.
- `"counts other failures and tells Sentry once"`: 4 devices, 3 answer `500` → `failedCount: 3, deliveredCount: 1`; `captureMessage` called exactly once; devices kept.
- `"sets TTL, urgency and a short topic for a once-only push"`: `ttlSeconds: 3600, urgency: "high", onceKey: "cancel-reminder:1"` → request `ttl: 3600, urgency: "high"`, `topic` matches `/^[A-Za-z0-9_-]{1,32}$/`. A push without `onceKey` and options → `ttl: 86400, urgency: "normal", topic: null`.
- `"reaches all of a user's devices whatever their topics"`: user device with every topic off, audience `{ type: "user", userId }` → delivered.
- `"stamps lastSuccessAt on delivery"`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `pnpm test test/notifications/send.test.ts`
Expected: FAIL, `sendPush` not found.

- [ ] **Step 3: Implement `webPush.ts`, `audience.ts` (all but `trip`) and `send.ts`**

`sendPush`: return `null` if `!isPushConfigured()`; create the `PushMessage` (catch Prisma `P2002` on `onceKey` → `null`); resolve recipients; set `recipientCount`; start delivery without awaiting it and add the promise to a module-level `Set` (same pattern as `deliveries` in `src/server/auth.ts`); return. Delivery runs at most 20 at a time, then updates `deliveredCount`, `failedCount`, `finishedAt`. Tell Sentry (`captureMessage`, once per message) when `failed >= 3 && failed / recipients > 0.05`. Payload `tag` = `onceKey ?? message id`. `topic` = first 32 characters of the base64url sha256 of `onceKey`.

- [ ] **Step 4: Wait for pushes after every test**

In `test/setup/hooks.ts` `afterEach`, `await settlePushes()` next to `settleLoginCodes()`.

- [ ] **Step 5: Run the tests**

Run: `pnpm test test/notifications/send.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/server/utils/push test/
git commit -m "Push notifications: sending, once-only keys and delivery counts"
```

---

### Task 3: The travellers on a trip

**Files:**
- Modify: `src/server/utils/push/audience.ts`
- Test: `test/notifications/audience.test.ts`

**Interfaces:**
- Consumes: `resolveRecipients`, `participantRefundState` (`src/server/utils/refunds.ts`), `normaliseEmail` (`src/utils/email.ts`).
- Produces: `tripHolderEmails(prisma: PrismaClient, eventId: string, busId?: string): Promise<string[]>` (normalised, unique); `resolveRecipients` for `{ type: "trip" }` = devices with `myTrips: true` whose `userId` belongs to a `User` with one of those emails, each device once.

A seat counts when: on the event (and bus, if given), `cancellationDate` null, a `SUCCEEDED` payment, and `participantRefundState` neither `refunded` nor `pending`. Its emails: `Participant.email`, plus every succeeded payment's `payerEmail` if the participant has no `ParticipantTransfer` (the rule in `getMyBookings`).

- [ ] **Step 1: Write the failing tests**

Helper in the test: `bookedBy(email)` = `createParticipant(...)` then set its `email`; `paidBy(participant, email)` sets `payerEmail` on its payment. Each user gets a device via `createPushDevice({ userId })`.
- `"reaches the traveller and the person who paid for them"`.
- `"after a transfer, reaches the new holder and not the payer"`: add a `ParticipantTransfer` row (fields as in `prisma/schema.prisma`) and change `Participant.email` to B's → only B's device.
- `"leaves out cancelled, refunded and unpaid seats"`: one with `cancellationDate`, one with a `StripeRefund` `REFUNDED` (shape as in `test/events/cancellation.test.ts`), one `createParticipant({ payment: "pending" })` → no devices.
- `"only the chosen bus"`: two buses, `busId` given → only that bus's traveller.
- `"leaves out devices with Mina resor off and devices nobody is signed in on"`.
- `"sends once to a device whose user holds two seats"`: `resolveRecipients` returns it once.
- `"matches emails whatever their case"`: participant `Anna@Test.se`, user `anna@test.se` → included.

- [ ] **Step 2: Run them to make sure they fail**

Run: `pnpm test test/notifications/audience.test.ts`
Expected: FAIL, "not implemented".

- [ ] **Step 3: Implement `tripHolderEmails` and the `trip` audience**

- [ ] **Step 4: Run the tests**

Run: `pnpm test test/notifications/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/utils/push/audience.ts test/notifications/audience.test.ts
git commit -m "Push notifications: reach the travellers on a trip"
```

---

### Task 4: Devices

**Files:**
- Create: `src/server/api/routers/notifications.ts`, `src/server/utils/push/testLimits.ts`
- Modify: `src/server/api/root.ts`, `src/server/api/routers/user.ts`, `src/utils/zodSchemas.ts`, `test/setup/hooks.ts`
- Test: `test/notifications/devices.test.ts`

**Interfaces:**
- Consumes: `sendPush`, `hashEndpoint`, `isAllowedPushEndpoint`, `PUSH_TOPICS`.
- Produces:
  - `zodSchemas.ts`: `pushDeviceSchema = { endpoint: url refined by isAllowedPushEndpoint, keys: { p256dh: 1..200, auth: 1..100 }, userAgent?: ≤500 }`, `pushEndpointSchema = { endpoint }`, `pushTopicsUpdateSchema = { endpoint, topics: Partial<PushTopics> }`.
  - Router `notifications` (in `root.ts`):
    - `syncDevice` public mutation `pushDeviceSchema → { topics: PushTopics }`: upsert by `endpointHash`; `userId` = session user id or `null`; keys and `userAgent` updated.
    - `updateTopics` public mutation → `{ topics }`; unknown endpoint → `NOT_FOUND`.
    - `unsubscribe` public mutation → `void`; unknown endpoint is fine.
    - `sendTest` public mutation `pushEndpointSchema → void`: `TEST` push to that device (`audienceLabel: "Test"`, title `"Notiser är på!"`, body `"Så här ser en notis från Västra Sidan ut."`, path `/notiser`); more than 3 per device in 10 minutes → `TOO_MANY_REQUESTS`; unknown endpoint → `NOT_FOUND`.
    - `unlinkMyDevices` user mutation → `void`: clears `userId` on the user's devices.
  - `testLimits.ts`: `takeTestPush(deviceId: string, now?: Date): boolean`, `resetPushTestLimits(): void` (in memory, like `src/server/utils/accounts/emailLimits.ts`; reset in `beforeEach`).
  - `user.deleteAccount` also clears `userId` on that user's devices, in the same transaction.

- [ ] **Step 1: Write the failing tests**

`test/notifications/devices.test.ts` (device input built from `createECDH` keys like the factory, endpoint `https://fcm.googleapis.com/fcm/send/new-<n>`):
- `"stores a new device with every topic on, not linked to anyone"` (`publicCaller`).
- `"links the device to whoever is signed in, and unlinks it after sign-out"`: `userCaller({ id: user.id, email: user.email }).notifications.syncDevice(d)` → `userId: user.id`; then `userCaller({ id: other.id, ... })` → `other.id`; then `publicCaller()` → `null`; still one row.
- `"refuses addresses that aren't a browser push service"`: `https://example.com/push` → `BAD_REQUEST`, no row.
- `"changes only the topics it's given"`: `{ news: false }` → news off, the rest on.
- `"turning notifications off removes the device"`.
- `"sends a test push to that device only, three times in ten minutes at most"`: three succeed, the fourth throws `TOO_MANY_REQUESTS`; after `settlePushes()` three requests, all to that endpoint.
- `"signing out everywhere unlinks every device of that user only"`.
- `"deleting the account unlinks the user's devices but keeps them subscribed"`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `pnpm test test/notifications/devices.test.ts`
Expected: FAIL, `notifications` is not on the router.

- [ ] **Step 3: Implement the schemas, router, limits and the `deleteAccount` change**

- [ ] **Step 4: Run the tests, including the account tests**

Run: `pnpm test test/notifications/ test/accounts/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server src/utils/zodSchemas.ts test/
git commit -m "Push notifications: register devices and topics"
```

---

### Task 5: New trips and extra buses

**Files:**
- Create: `src/server/utils/push/copy.ts`, `src/server/utils/push/tripAnnouncements.ts`
- Modify: `src/server/api/routers/cron.ts` (`syncEvents`), `test/helpers/factories.ts` (`createEvent` takes optional `id` and per-bus `id`)
- Test: `test/notifications/tripAnnouncements.test.ts`

**Interfaces:**
- Consumes: `sendPush`, `isTrainEvent` (`src/utils/transport.ts`), `formatSwedishTime`, `stripHtmlTags` (`src/server/api/routers/wordpress.ts`).
- Produces:
  - `copy.ts` (`type Copy = { title: string; body: string }`, events typed `Pick<VastraEvent, "name" | "description" | "date">`): `newTripCopy(event)`, `extraBusCopy(event)`, `fewSeatsCopy(event, freeSeats: number)`, `cancelReminderCopy(event)`, `newsCopy(post: { title: string; text: string })`, `chronicleCopy(post: { title: string; text: string })`, `excerpt(html: string, max = 100): string` (tags stripped, whitespace collapsed, cut at the last word boundary within `max`, `…` appended only when cut).
  - `tripAnnouncements.ts`: `type TripSnapshot = { active: boolean; busIds: string[] }`, `snapshotTrips(prisma, eventIds: string[]): Promise<Map<string, TripSnapshot>>`, `EXTRA_BUS_GRACE_MS = 3_600_000`, `announceSyncedTrips(prisma, before: Map<string, TripSnapshot>, eventIds: string[], now?: Date): Promise<void>`.

Copy (exact; `<name>` = `VastraEvent.name`, e.g. "Hammarby - 14 mars"):

| Kind | Title | Body |
| --- | --- | --- |
| NEW_TRIP | `Ny bortaresa: <name>` | `Bokningen är öppen – säkra din plats!` |
| EXTRA_BUS (bus) | `Extrabuss till <name>!` | `Fler platser finns nu – anmäl dig nu!` |
| EXTRA_BUS (train, `isTrainEvent`) | `Fler tågplatser till <name>!` | same |
| FEW_SEATS | `Snart fullt: <name>` | `Bara <n> platser kvar!` (`Bara 1 plats kvar!` for 1) |
| CANCEL_REMINDER | `Snart dags: <name>` | `Kan du inte åka? Du kan ändra din bokning fram till <cutoff>.` with `<cutoff>` = `formatSwedishTime(date − 36 h, "EEEE d MMMM 'kl.' HH:mm")` |
| NEWS | `Nyhet: <title>` | `excerpt(text)` |
| CHRONICLE | `Ny krönika: <title>` | `excerpt(text)` |

Paths: trips `/bortaresor/<id>`, reminder `/mina-bussresor`. Audience label for trip kinds: `Bortaresor`.

`syncEvents` order: snapshot the synced IDs before the upserts → upserts → `revalidatePages` (as today) → `announceSyncedTrips`. A failure in `announceSyncedTrips` is caught and sent to Sentry; `syncEvents` still returns `"ok"`.

- [ ] **Step 1: Write the failing tests**

Copy `wordpressReturns` from `test/events/sync.test.ts` and extend its `awayGame` to `awayGame(id, { status = "publish", buses = [{ id: \`bus-${id}\`, busName: "Buss 1" }], busInfo = "Avgång från UKK", date = addDays(new Date(), 7) } = {})`. One `createPushDevice()` follows away trips.
- `"announces a newly published trip once"`: sync twice → one `NEW_TRIP` with `onceKey: "new-trip:1"`, title `Ny bortaresa: ${event.name}`, one request.
- `"says nothing about trips that were already published"`: `createEvent({ id: "1", buses: [{ id: "bus-1", name: "Buss 1", seats: 50 }] })`, then sync → no `PushMessage`.
- `"announces a trip when its draft is published"`: draft sync → nothing; publish sync → `NEW_TRIP`.
- `"announces an extra bus on a trip announced over an hour ago"`: sync one bus; move the `new-trip` message's `createdAt` back 2 h; sync with buses `bus-1` and `bus-1b` → one `EXTRA_BUS`, `onceKey: "extra-bus:bus-1b"`, title `Extrabuss till ${event.name}!`.
- `"keeps quiet about a bus added within the hour"`.
- `"counts a trip published before launch as announced"`: `createEvent` with id `1` and one bus, sync with two buses → `EXTRA_BUS`.
- `"announces a new trip with two buses only once"`: one `NEW_TRIP`, no `EXTRA_BUS`.
- `"says tåg, not buss, for a train trip"`: `busInfo: "Vi åker tåg från Uppsala C"` → `Fler tågplatser till …`.
- `"doesn't announce a trip that has already left"`: `date` yesterday → nothing.
- `"syncs the trips even if sending fails"`: make `resolveRecipients` throw (`vi.spyOn`) → the trip is in the DB, `captureException` called.

- [ ] **Step 2: Run them to make sure they fail**

Run: `pnpm test test/notifications/tripAnnouncements.test.ts`
Expected: FAIL, no `PushMessage` rows.

- [ ] **Step 3: Implement `copy.ts`, `tripAnnouncements.ts`, the `syncEvents` change and the factory option**

- [ ] **Step 4: Run these and the existing sync tests**

Run: `pnpm test test/notifications/ test/events/sync.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server test/
git commit -m "Push notifications: announce new trips and extra buses"
```

---

### Task 6: Seats running out and the cancellation reminder

**Files:**
- Create: `src/server/utils/push/tripReminders.ts`
- Modify: `src/server/api/routers/cron.ts`
- Test: `test/notifications/tripReminders.test.ts`

**Interfaces:**
- Consumes: `sendPush`, `fewSeatsCopy`, `cancelReminderCopy`, `busesWithBookedSeats` (`src/server/utils/busCapacity.ts`).
- Produces: `FEW_SEATS_THRESHOLD = 10`, `isQuietHours(now: Date): boolean` (Stockholm hour `< 8` or `>= 21`, via `date-fns-tz`), `sendTripNotifications(prisma: PrismaClient, now?: Date): Promise<{ fewSeats: number; cancelReminders: number }>` (counts of pushes actually sent), and `cron.sendTripNotifications` (cron mutation returning that object).

Free seats = Σ over the trip's buses of `seats − _count.passengers` from `busesWithBookedSeats()`, the same count the booking page shows. `FEW_SEATS` uses audience `awayGames`; `CANCEL_REMINDER` uses `{ type: "trip", eventId }`, label `Resenärer: <name>`, `ttlSeconds` = whole seconds until departure − 36 h.

- [ ] **Step 1: Write the failing tests**

Freeze the clock with `vi.useFakeTimers({ toFake: ["Date"], now })` (as `test/tickets/syncTicketSales.test.ts` does); daytime = `2026-12-08T11:00:00Z` (12:00 in Stockholm).
- `"warns once when 10 seats are left"`: one 20-seat bus, `fillSeats` 10 → `{ fewSeats: 1 }`, body `Bara 10 platser kvar!`; second run → `{ fewSeats: 0 }`.
- `"stays quiet at 11 free seats and when the trip is full"`.
- `"warns again after an extra bus fills up"`: after the first warning add a second bus (row on the event) and fill it to ≤ 10 free in total → second `FEW_SEATS` with `onceKey: "few-seats:<id>:2"`.
- `"reminds travellers 36–48 h before a refundable trip"`: departure +40 h, a signed-in traveller's device → one `CANCEL_REMINDER` to that device, URL `/mina-bussresor?utm_source=push&utm_campaign=cancel_reminder`, `ttl` 4 h ± 60 s, body contains `formatSwedishTime(departure − 36 h, "EEEE d MMMM 'kl.' HH:mm")`.
- `"no reminder for a non-refundable trip, nor at 49 h or 35 h"`.
- `"waits for the morning"`: at `2026-12-08T21:30:00Z` (22:30 Stockholm) nothing is sent; at `2026-12-09T07:05:00Z` (08:05) the same trip, still inside its window, gets its reminder.
- `"only the cron key can run it"`: `publicCaller().cron.sendTripNotifications()` → `UNAUTHORIZED`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `pnpm test test/notifications/tripReminders.test.ts`
Expected: FAIL, `cron.sendTripNotifications` doesn't exist.

- [ ] **Step 3: Implement `tripReminders.ts` and the cron procedure**

- [ ] **Step 4: Run the tests**

Run: `pnpm test test/notifications/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server test/notifications/tripReminders.test.ts
git commit -m "Push notifications: few seats left and the cancellation reminder"
```

---

### Task 7: News and chronicles from WordPress

**Files:**
- Create: `deploy/wordpress/vss-push.php`, `src/server/wpGraphql/push.gql`, `src/server/utils/push/wordpressPost.ts`
- Modify: `src/types/wordpresstypes/graphql.ts` (generated), `src/server/api/routers/cron.ts`
- Test: `test/notifications/wordpressPost.test.ts`

**Interfaces:**
- Consumes: `sendPush`, `newsCopy`, `chronicleCopy`, `revalidatePages`.
- Produces:
  - `push.gql`: `GetNewsPostForPush($id: ID!)` → `newsPost(id: $id, idType: DATABASE_ID) { databaseId slug status dateGmt newsContent { title text sendNotification } }`, and `GetChronicleForPush($id: ID!)` → `chronicle(...) { databaseId slug status dateGmt chronicleFields { title text sendNotification } }`.
  - `wordpressPost.ts`: `notifyWordpressPost(prisma: PrismaClient, wordpress: typeof apolloClient, input: { postId: number; type: "news" | "chronicle" }, now?: Date): Promise<"sent" | "skipped">`. Skipped when the post is missing, `status !== "publish"`, `sendNotification === false` (`null` counts as on), or `dateGmt` (UTC, append `Z`) is more than 24 h before `now`. Otherwise revalidate (`news`: `/`, `/nyheter`, `/nyheter/<slug>`; `chronicle`: `/kronikor`, `/kronikor/<slug>`), then `sendPush` with `onceKey: post:<postId>`, audience `news`/`chronicles`, label `Nyheter`/`Krönikor`, path the post's page.
  - `cron.notifyWordpressPost`: cron mutation, input `z.object({ postId: z.number().int().positive(), type: z.enum(["news", "chronicle"]) })`, returns the result.
  - `deploy/wordpress/vss-push.php`: the must-use plugin. In this task it only registers the ACF field; Task 14 turns on its hooks.

Steps 1–3 touch the production WordPress server. A subagent stops before Step 1 and reports back,
so the controller can get the user's go-ahead and run Steps 1–3 itself; the rest of the task can
then go back to a subagent.

- [ ] **Step 1: Look up the WordPress names (read only)**

SSH to the server as the failing-cron investigation did (`~/.ssh/vastrasidan.pem`, user `ubuntu`, host from `~/.ssh/known_hosts`). Find the WordPress root (the directory with `wp-config.php` serving `api.vastrasidan.se`), then with `sudo -u www-data wp --path=<root>`:
- `wp post-type list --fields=name,label` → the news and chronicle post type names;
- `wp eval 'foreach (acf_get_field_groups() as $g) echo $g["key"], " ", $g["title"], "\n";'` → the keys of the "NewsContent" and "ChronicleFields" groups.
Write the four values into the plugin's constants.

- [ ] **Step 2: Write the plugin's field part**

`deploy/wordpress/vss-push.php`: a must-use plugin header; on `acf/init`, `acf_add_local_field` once per group with `key` `field_vss_send_notification_news` / `_chronicle`, `label` "Skicka notis", `name` `send_notification`, `type` `true_false`, `default_value` 1, `ui` 1, `parent` the group key, `show_in_graphql` 1, `instructions` "Skicka en pushnotis när inlägget publiceras". No secrets in the file: Task 14's hooks read `VSS_APP_URL` and `VSS_CRON_KEY` constants from `wp-config.php`.

- [ ] **Step 3: Install the field on production (ask the user first)**

After a yes in chat: back up nothing (new file), copy to `wp-content/mu-plugins/vss-push.php` (create the folder if needed, owner as the theme files), `php -l` it. Check:
Run: `curl -s https://api.vastrasidan.se/graphql -H 'content-type: application/json' -d '{"query":"{ newsPosts(first:1){ nodes { newsContent { sendNotification } } } }"}'`
Expected: JSON with `"sendNotification":true` or `null`, no errors. Open one news post in wp-admin and check the "Skicka notis" toggle shows, ticked.

- [ ] **Step 4: Generate the types**

Run: `pnpm compile`
Expected: `graphql.ts` gains `GetNewsPostForPushDocument` and `GetChronicleForPushDocument`. If unrelated types changed because the live schema moved, keep them, and mention it in the commit message.

- [ ] **Step 5: Write the failing tests**

Mock with `graphql.query("GetNewsPostForPush", …)` / `"GetChronicleForPush"` from `msw` on `http://wordpress.test/graphql`; call through `cronCaller({ wordpress: apolloClient })`.
- `"announces a newly published news post once"`: two calls → one `NEWS`, title `Nyhet: <title>`, path `/nyheter/<slug>`, `getRevalidatedPaths()` contains `/`, `/nyheter`, `/nyheter/<slug>`.
- `"announces a chronicle to those following Krönikor"`: a device with `chronicles: false` gets nothing; one with it on does.
- `"skips posts with Skicka notis unticked, drafts and missing posts"` → `"skipped"`, no `PushMessage`.
- `"treats a post without the field as ticked"` (`sendNotification: null`).
- `"never announces an old post when it is edited"`: `dateGmt` 2 days ago → `"skipped"`.
- `"only the cron key can call it"`.

- [ ] **Step 6: Run them to make sure they fail**

Run: `pnpm test test/notifications/wordpressPost.test.ts`
Expected: FAIL, `cron.notifyWordpressPost` doesn't exist.

- [ ] **Step 7: Implement `wordpressPost.ts` and the cron procedure**

- [ ] **Step 8: Run the tests**

Run: `pnpm test test/notifications/`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add deploy/wordpress/vss-push.php src/server src/types/wordpresstypes/graphql.ts test/notifications/wordpressPost.test.ts
git commit -m "Push notifications: announce news posts and chronicles"
```

---

### Task 8: Admin procedures

**Files:**
- Modify: `src/server/api/routers/notifications.ts`, `src/utils/zodSchemas.ts`
- Test: `test/notifications/admin.test.ts`

**Interfaces:**
- Consumes: `sendPush`, `resolveRecipients`, `BROADCAST_TOPICS`, `TOPIC_LABELS`.
- Produces (`notifications.admin.*`, all `adminProcedure`):
  - `zodSchemas.ts`: `pushAudienceInputSchema` = discriminated union `{ type: "topic", topic: enum(BROADCAST_TOPICS) } | { type: "trip", eventId: string, busId?: string }`; `pushComposeSchema = { title: trim 1..50, body: trim 1..150, path?: string ≤300 starting with "/" and not "//", audience: pushAudienceInputSchema }`.
  - `trips` query → `{ id, name, date, buses: { id, name }[] }[]`: active trips departing after now − 24 h, soonest first.
  - `preview` query `{ audience } → { recipientCount: number }`.
  - `send` mutation `pushComposeSchema → { recipientCount }`: `ADMIN` push, `sentByUserId` = the admin, urgency `high` for a trip audience, label `TOPIC_LABELS[topic].label` or `Resenärer: <event name>` + `, <bus name>` when a bus is chosen; unknown trip or bus → `NOT_FOUND`.
  - `sendTestToMe` mutation `pushComposeSchema.omit({ audience }) → { recipientCount }`: `TEST` push to `{ type: "user", userId: admin id }`.
  - `history` query `{ cursor?: string } → { items: { id, createdAt, kind, title, body, url, audience, recipientCount, deliveredCount, failedCount, finishedAt }[]; nextCursor: string | null }`, 20 per page, newest first.

- [ ] **Step 1: Write the failing tests**

- `"only admins"`: `userCaller().notifications.admin.send(...)` → `UNAUTHORIZED` (what `adminProcedure` throws).
- `"sends to a topic"`: `announcements` → only devices with it on; `PushMessage.sentByUserId` = admin id, `audience: "Från föreningen"`.
- `"sends to one bus's travellers, urgently"`: two buses → only bus 2's traveller; request `urgency: "high"`; `audience: "Resenärer: <name>, Buss 2"`.
- `"previews the number of devices"`: equals the number that `send` then reaches.
- `"rejects links that leave the site"`: `path: "https://evil.example"` and `path: "//evil.example"` → `BAD_REQUEST`; `path: "/bortaresor/1"` passes.
- `"rejects a 51-character title and a 151-character body"`.
- `"test sends only to the admin's own devices"`.
- `"history lists automatic and admin pushes, newest first, 20 per page"`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `pnpm test test/notifications/admin.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the schemas and procedures**

- [ ] **Step 4: Run the tests**

Run: `pnpm test test/notifications/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/api/routers/notifications.ts src/utils/zodSchemas.ts test/notifications/admin.test.ts
git commit -m "Push notifications: admin sending, preview and history"
```

---

### Task 9: Installable app and service worker

**Files:**
- Create: `scripts/push/make-icons.ts`, `public/icons/*.png`, `public/manifest.webmanifest`, `public/sw.js`, `src/utils/pushClient.ts`, `src/components/common/PushDeviceSync.tsx`
- Modify: `next.config.mjs`, `src/pages/_app.tsx`

**Interfaces:**
- Consumes: `notifications.syncDevice`, `useAppSession`, `env.NEXT_PUBLIC_VAPID_PUBLIC_KEY`.
- Produces:
  - `pushClient.ts`: `type PushSupport = "supported" | "ios-needs-install" | "unsupported"`, `pushSupport(): PushSupport` (`"unsupported"` also when the VAPID public key is missing; `"ios-needs-install"` on iPhone/iPad when not standalone: `matchMedia("(display-mode: standalone)")` false and `navigator.standalone` not true), `registerServiceWorker(): Promise<ServiceWorkerRegistration | null>`, `currentSubscription(): Promise<PushSubscription | null>`, `subscribeThisDevice(): Promise<PushSubscription>` (requests permission, throws `"denied"` if refused, subscribes with `userVisibleOnly: true`), `toDeviceInput(subscription: PushSubscription): PushDeviceInput` (`z.infer<typeof pushDeviceSchema>`).
  - `<PushDeviceSync />`: registers the service worker on mount; whenever the session has settled and the signed-in user id differs from the last one synced in this tab (module variable, `"anon"` for signed out), and permission is `granted` and a subscription exists, calls `syncDevice`. Renders nothing.

- [ ] **Step 1: Make the icons**

`scripts/push/make-icons.ts` (`pnpm script scripts/push/make-icons.ts`) uses `sharp` on `public/static/logo.png` (2480×2480): `icon-192.png` and `icon-512.png` (logo on transparent), `icon-512-maskable.png` (logo at 70 % on `#111827`, full bleed), `badge-96.png` (white silhouette from the logo's alpha channel, transparent background).
Run it. Expected: four PNGs of those sizes (`file public/icons/*.png`).

- [ ] **Step 2: Manifest, head tags and service worker**

- `manifest.webmanifest` per the spec (name/short name "Västra Sidan", `lang` `sv`, `start_url` `/`, `scope` `/`, `display` `standalone`, `theme_color` and `background_color` `#111827`, the three icons, maskable with `purpose: "maskable"`).
- `_app.tsx` `<Head>`: `<link rel="manifest" href="/manifest.webmanifest" />`, `<meta name="theme-color" content="#111827" />`; render `<PushDeviceSync />`.
- `sw.js`: `push` → `showNotification(title, { body, icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", tag, data: { url } })`; `notificationclick` → close, focus a same-origin client and `navigate(url)`, else `openWindow(url)`; `pushsubscriptionchange` → re-subscribe with `event.oldSubscription.options.applicationServerKey` and POST the new one to `/api/trpc/notifications.syncDevice` with body `{"json": <device input>}`; `install` → `skipWaiting()`, `activate` → `clients.claim()`. No `fetch` listener.
- `next.config.mjs` `headers()`: `/sw.js` → `Cache-Control: no-cache` and `Content-Type: application/javascript; charset=utf-8`; `/manifest.webmanifest` → `Content-Type: application/manifest+json`.

- [ ] **Step 3: Verify in the browser**

Start the dev server with `preview_start` (add a `dev` entry to `.claude/launch.json` running `pnpm dev` on port 3000 if missing). Check:
- `read_network_requests` / `javascript_tool`: `/manifest.webmanifest` 200 with the JSON above; `/sw.js` 200 with `cache-control: no-cache`.
- `javascript_tool`: `(await navigator.serviceWorker.getRegistration())?.active?.scriptURL` ends with `/sw.js`.
- No console errors (`read_console_messages`).

- [ ] **Step 4: Lint, type check and build**

Run: `pnpm lint && pnpm exec tsc --noEmit && pnpm build`
Expected: clean; the build doesn't pull `~/generated/prisma/client` into pages.

- [ ] **Step 5: Commit**

```bash
git add scripts/push public/icons public/manifest.webmanifest public/sw.js src/utils/pushClient.ts src/components/common/PushDeviceSync.tsx src/pages/_app.tsx next.config.mjs .claude/launch.json
git commit -m "Push notifications: web app manifest, icons and service worker"
```

---

### Task 10: `/notiser`

**Files:**
- Create: `src/hooks/usePushNotifications.ts`, `src/pages/notiser.tsx`
- Modify: `src/components/layouts/Navigation.tsx`, `src/pages/konto.tsx`

**Interfaces:**
- Consumes: `pushClient.ts`, `notifications.syncDevice/updateTopics/unsubscribe/sendTest/unlinkMyDevices`, `TOPIC_LABELS`, `featureFlags`.
- Produces: `usePushNotifications(): { support: PushSupport | "loading"; permission: NotificationPermission | null; subscribed: boolean; topics: PushTopics | null; busy: boolean; enable(): Promise<void>; disable(): Promise<void>; setTopic(topic: PushTopic, on: boolean): Promise<void>; sendTest(): Promise<void> }`. `enable` must be called from a click; on `"denied"` it leaves `permission` as `"denied"`. Errors show a `react-hot-toast` toast ("Något gick fel!") like the rest of the site.

Page states and copy are the spec's `/notiser` sketches (intro, iPhone install steps, turned-on toggles, unsupported, blocked). "Mina resor" is hidden when `ENABLE_LOGIN` is off (admins excepted); signed out it shows "Logga in för att få dessa" linking to `/loggain`. Flag off: 404 (`next/error`) unless the user is an admin, like `src/pages/aret-som-gatt/index.tsx`.

- [ ] **Step 1: Implement the hook and the page**

- [ ] **Step 2: Links**

- `Navigation.tsx`: `{ href: "/notiser", label: "Notiser", show: featureFlags.ENABLE_NOTIFICATIONS }` in `moreLinks`.
- `konto.tsx`: a "Notiser" row linking to `/notiser`; `signOutEverywhere` calls `notifications.unlinkMyDevices` before `authClient.revokeSessions()`.

- [ ] **Step 3: Verify in the browser**

With the dev server, `NEXT_PUBLIC_ENABLE_NOTIFICATIONS=true` and dev VAPID keys in `.env`:
- Open `/notiser`: the intro state with "Slå på notiser" renders; no console errors.
- Click it. If the preview browser can subscribe, the turned-on state shows all five toggles on and a `PushDevice` row exists (`pnpm prisma studio` or a query); toggling "Nyheter" off persists after reload; "Skicka en testnotis" shows a notification. If the preview browser can't do push, check that the unsupported state renders instead, and leave real-device checks to Task 14.
- `resize_window` `mobile`: no horizontal scroll. Reset with `desktop`.
- Screenshot the turned-on (or unsupported) state for the user.

- [ ] **Step 4: Lint and type check**

Run: `pnpm lint && pnpm exec tsc --noEmit`
Expected: clean.

- [ ] **Step 5: Commit**

```bash
git add src/hooks/usePushNotifications.ts src/pages/notiser.tsx src/components/layouts/Navigation.tsx src/pages/konto.tsx
git commit -m "Push notifications: /notiser settings page"
```

---

### Task 11: Banner and booking prompt

**Files:**
- Modify: `src/components/common/AccountBanner.tsx`, `src/pages/bortaresor/tack.tsx`

**Interfaces:**
- Consumes: `usePushNotifications`, `featureFlags.ENABLE_NOTIFICATIONS`, `useAppSession`.
- Produces: `AccountBanner` shows the first of its candidate banners that isn't dismissed, instead of hiding when its single choice is dismissed. Replace `useDismissed(key)` with `useFirstVisible(keys: string[]): string | null` (same `useSyncExternalStore` store; client snapshot = first key not dismissed, server snapshot `null`).

Candidates in order:
1. On `/` and `/bortaresor` only, with the flag on, support not `"unsupported"`, not subscribed: key `vss-banner-dismissed:notifications`, text "Få en notis när nästa bortaresa släpps – " + link "Slå på notiser" to `/notiser`.
2. The existing sign-in or rewind banner, unchanged.

`aria-label` of the region becomes "Meddelande".

On `tack.tsx`, under the booking confirmation: when the flag is on, the visitor is signed in, support isn't `"unsupported"` and they aren't subscribed, a short card: "Vill du få en påminnelse innan avresan?" + button "Slå på notiser" (calls `enable()` directly; on iPhone without install, links to `/notiser`).

- [ ] **Step 1: Implement**

- [ ] **Step 2: Verify in the browser**

- `/` signed out: notifications banner shows; dismiss → the sign-in banner shows; reload → still the sign-in banner.
- `/nyheter`: only the sign-in banner.
- After subscribing on `/notiser`, `/` shows no notifications banner.
- `tack.tsx` can't be reached without a payment; check it renders by loading a completed test booking's thank-you URL from an earlier local booking, or skip and say so.

- [ ] **Step 3: Lint and type check**

Run: `pnpm lint && pnpm exec tsc --noEmit`
Expected: clean.

- [ ] **Step 4: Commit**

```bash
git add src/components/common/AccountBanner.tsx src/pages/bortaresor/tack.tsx
git commit -m "Push notifications: banner and post-booking prompt"
```

---

### Task 12: `/admin/notiser`

**Files:**
- Create: `src/pages/admin/notiser.tsx`, `src/components/admin/PushComposer.tsx`, `src/components/admin/PushHistory.tsx`
- Modify: `src/pages/admin/index.tsx`

**Interfaces:**
- Consumes: `notifications.admin.trips/preview/send/sendTestToMe/history`, `pushComposeSchema`, `BROADCAST_TOPICS`, `TOPIC_LABELS`.
- Produces: the page from the spec's admin sketch. `PushComposer` is a `react-hook-form` + `zodResolver(pushComposeSchema)` form with character counters (`30/50`), audience radio (topic select, or trip select + bus select with "Alla bussar"), a live preview card (logo `/icons/icon-192.png`, "Västra Sidan", title, body), "Når N enheter" from `preview` (refetched when the audience changes), "Skicka test till mig", and "Skicka" behind a confirm dialog ("Skicka till N enheter?", using the existing `src/components/ui/dialog`). `PushHistory` lists `history` with "Visa fler" for the next page; automatic kinds are labelled "(automatisk)", counts as "N skickade · N levererade · N fel".

`/admin/index.tsx` gets a card "Notiser" with a `ButtonLink` "Skicka notis" to `/admin/notiser` (always shown to admins, flag or not).

- [ ] **Step 1: Implement**

- [ ] **Step 2: Verify in the browser**

Signed in as an admin locally (`/loggain` with a seeded admin, code from the dev email log or the database): the form validates (51 characters → error), "Når N enheter" changes with the audience, "Skicka" asks first, the new message appears at the top of the history. Screenshot the page.

- [ ] **Step 3: Lint, type check and build**

Run: `pnpm lint && pnpm exec tsc --noEmit && pnpm build`
Expected: clean.

- [ ] **Step 4: Commit**

```bash
git add src/pages/admin src/components/admin/PushComposer.tsx src/components/admin/PushHistory.tsx
git commit -m "Push notifications: admin page"
```

---

### Task 13: WordPress hooks, deploy config and docs

**Files:**
- Modify: `deploy/wordpress/vss-push.php`, `.github/workflows/deploy.yml`, `deploy/README.md`, `AGENTS.md`

**Interfaces:**
- Consumes: `cron.notifyWordpressPost`, `cron.sendTripNotifications` (tRPC + superjson: POST `<VSS_APP_URL>/api/trpc/cron.<name>?cron-key=<VSS_CRON_KEY>`, `content-type: application/json`, body `{"json": <input>}`; `sendTripNotifications` has no input, body `{"json": null}`).
- Produces: the plugin's hooks, active only when `wp-config.php` defines `VSS_PUSH_ENABLED` true (plus `VSS_APP_URL`, `VSS_CRON_KEY`).

- [ ] **Step 1: The plugin's hooks**

In `vss-push.php`, inside `if (defined('VSS_PUSH_ENABLED') && VSS_PUSH_ENABLED)`:
- a `cron_schedules` filter adding `vss_ten_minutes` (600 s); on `init`, `wp_schedule_event` `vss_send_trip_notifications` if not scheduled; its action POSTs `cron.sendTripNotifications`. On deactivation of the flag nothing needs cleaning up beyond `wp_clear_scheduled_hook` (document it).
- `acf/save_post` (priority 20): if the post type is news or chronicle and `get_post_status($id) === 'publish'`, POST `cron.notifyWordpressPost` with `{ postId, type }`.
- `transition_post_status`: `future` → `publish` for those post types, same POST.
- All POSTs `wp_remote_post` with `blocking => false`, `timeout => 5`.

Run: `php -l deploy/wordpress/vss-push.php` (locally if PHP is installed, otherwise on the server in Task 14).
Expected: "No syntax errors detected".

- [ ] **Step 2: Deploy workflow**

Add `VAPID_PRIVATE_KEY` (secret), `VAPID_SUBJECT`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `NEXT_PUBLIC_ENABLE_NOTIFICATIONS` (variables) to `ENV_NAMES` and the `env:` mapping in `.github/workflows/deploy.yml`.

- [ ] **Step 3: `deploy/README.md`**

Add the four names to the secrets/variables tables, and a "Push notifications rollout" section with the steps of Task 14 (keys per environment and never rotating them; `prisma db push`; installing `deploy/wordpress/vss-push.php` to `wp-content/mu-plugins/` with backups in `/var/backups/`; the `wp-config.php` constants; testing with the flag off; the real-device checklist; turning the flag on). Mention that WordPress code lives in the repo now and that `vss-functions.php` in the parent theme is at risk on a theme update.

- [ ] **Step 4: `AGENTS.md`**

Add a "Push notifications" section (models, triggers, once-keys, `/notiser`, `/admin/notiser`, `deploy/wordpress/vss-push.php`, tests mock the push service with `test/mocks/pushService.ts` and wait with `settlePushes()`), add `notifications` to the routers table, `ENABLE_NOTIFICATIONS` to the feature flags, and `PushDevice`, `PushMessage` to the key models.

- [ ] **Step 5: Full check**

Run: `pnpm lint && pnpm exec tsc --noEmit && pnpm test && pnpm build`
Expected: all clean, all tests pass.

- [ ] **Step 6: Commit**

```bash
git add deploy .github/workflows/deploy.yml AGENTS.md
git commit -m "Push notifications: WordPress hooks, deploy config and docs"
```

---

### Task 14: Rollout (after the PR is merged and deployed; with the user)

Each step changes production. Ask in chat before each one and report what was done. Not for a
subagent: the controller runs this task with the user.

- [ ] **Step 1: Keys and flags.** Generate one VAPID pair for staging and one for production (`npx web-push generate-vapid-keys`); the user adds them as GitHub environment secrets/variables, with `NEXT_PUBLIC_ENABLE_NOTIFICATIONS` unset (off).
- [ ] **Step 2: Database.** `pnpm prisma db push` against staging, then production, as `deploy/README.md` describes for earlier schema changes. Expected: two new tables, no other changes.
- [ ] **Step 3: Deploy** (merge to `main`), then confirm `/manifest.webmanifest` and `/sw.js` are served on production.
- [ ] **Step 4: WordPress.** Back up `wp-config.php` and the mu-plugin to `/var/backups/`; copy the final `vss-push.php`; add `VSS_APP_URL` (`https://www.vastrasidan.se`), `VSS_CRON_KEY` and `VSS_PUSH_ENABLED` (true) to `wp-config.php`; `php -l` both. Check `wp cron event list` shows `vss_send_trip_notifications`, and the Apache log shows `cron.sendTripNotifications` returning 200 within 10 minutes.
- [ ] **Step 5: Test with the flag off.** An admin turns on notifications on an iPhone (installed to the home screen, signed in inside the app), an Android phone and a desktop browser via `/notiser`; sends "Skicka test till mig" from `/admin/notiser`; publishes a test news post (then deletes it); checks the history counts. Also on the iPhone: sign in with a typed code, book and pay a trip including 3-D Secure, navigate without a back button.
- [ ] **Step 6: Launch.** Set `NEXT_PUBLIC_ENABLE_NOTIFICATIONS=true` and redeploy.
