# Cancel a bus or a whole trip: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins cancel one bus ("Ställ in bussen") or a whole trip ("Ställ in resa"); everyone paid on it gets their full price back, is told by push and email, and the cancellation survives the WordPress sync.

**Architecture:** Two nullable columns per `VastraEvent` and `Bus` that the sync never writes. One server module, `src/server/utils/tripCancellation/`, marks buses cancelled, releases unpaid holds, sends the push, then refunds and emails in the background. Every booking path already goes through `lockBusesWithFreeSeats`, so that function learns to treat a cancelled bus as closed.

**Tech Stack:** Next.js 15 Pages Router, tRPC v11, Prisma 7 + MariaDB, Stripe, React Email + SES, web push, Vitest + Testcontainers + MSW.

**Spec:** `docs/superpowers/specs/2026-12-09-cancel-bus-and-trip-design.md`

## Global Constraints

- Swedish UI, email and push copy. The exact strings below are fixed.
- The sync's types leave `cancelledAt` and `cancelReason` out (same pattern as `siriusMatchId`).
- `StripeRefund` is append-only; the refund webhook (`recordRefundOutcome`) is unchanged and sets `cancellationDate`.
- Refund idempotency key: `cancel-${participantId}-${attempt}`, the key `cancelBooking` already uses, with `attempt = participantRefundState(rows).failedAttempts`. Sharing it means a traveller cancelling at the same moment as the admin can't get two refunds: Stripe rejects the second request (different amount, same key) as an idempotency error.
- Cancelling refunds the full `payAmount` (öre = `Math.round(payAmount * 100)`, falling back to `getParticipantCost` for older bookings). The 36-hour rule and `refundable: false` don't apply.
- Tests drive Stripe with `fakeStripe` and never call webhook handlers directly (AGENTS.md).
- Schema changes reach staging and production by `prisma db push` before the code is deployed (columns are nullable and additive).

## Review Focus

1. **A full 12-bus trip (~600 travellers).** Refunding inside the request would exceed Apache's `ProxyTimeout 60`. Expected: the request returns at once, refunds run in the background five at a time, and the Återbetalningar card shows progress. Tested in Task 3 ("returns before the refunds are done").
2. **A bus with nobody paid on it (empty, or only free seats).** Expected: it's cancelled, no Stripe call, nothing left to refund. Tested in Task 3.
3. **A bus that WordPress adds to a trip after the trip was cancelled.** Expected: it can't be booked, because the trip is cancelled. Tested in Task 2.
4. **Cancelling a trip that has already left.** Expected: refused with "Resan har redan avgått". Tested in Task 3.
5. **A reason longer than 190 characters, or only whitespace.** Expected: too long is rejected by input validation; whitespace counts as no reason. Tested in Task 3.

---

### Task 1: Store cancellations where the sync can't reach them

**Files:**
- Modify: `prisma/schema.prisma` (`VastraEvent`, `Bus`, `enum PushKind`)
- Modify: `src/server/utils/cron.ts` (`WordpressEvent`, `awayGameToBuses`, `upsertBus`)
- Modify: `deploy/README.md` (new section "Cancel bus rollout")
- Test: `test/events/sync.test.ts`

**Interfaces:**
- Produces: `VastraEvent.cancelledAt DateTime?`, `VastraEvent.cancelReason String?`, `Bus.cancelledAt DateTime?`, `Bus.cancelReason String?`, `PushKind.TRIP_CANCELLED`; `type WordpressBus = Omit<Bus, "cancelledAt" | "cancelReason">` in `cron.ts`.

- [ ] **Step 1: Write the failing test** in `test/events/sync.test.ts`:

```ts
it("keeps a cancelled trip and bus cancelled when it syncs them again", async () => {
  wordpressReturns([awayGame(1, true)]);
  await cronCaller({ wordpress: apolloClient }).cron.syncEvents();
  const cancelledAt = new Date("2026-12-01T10:00:00Z");
  await prisma.vastraEvent.update({ where: { id: "1" }, data: { cancelledAt, cancelReason: "För få anmälda" } });
  await prisma.bus.update({ where: { id: "bus-1" }, data: { cancelledAt, cancelReason: "För få anmälda" } });

  await cronCaller({ wordpress: apolloClient }).cron.syncEvents();

  expect(await prisma.vastraEvent.findUniqueOrThrow({ where: { id: "1" } })).toMatchObject({ cancelledAt, cancelReason: "För få anmälda" });
  expect(await prisma.bus.findUniqueOrThrow({ where: { id: "bus-1" } })).toMatchObject({ cancelledAt, cancelReason: "För få anmälda" });
});
```

- [ ] **Step 2: Add the columns and enum value**, with `///` doc comments ("Set when an admin cancels it on the site; the WordPress sync never writes it."). Run `pnpm prisma generate`.
- [ ] **Step 3: Run the test** `pnpm vitest run test/events/sync.test.ts`. Expected: FAIL to compile (`upsertBus`/`WordpressEvent` now carry the new fields as required) or FAIL on the values.
- [ ] **Step 4: Omit the columns from the sync types.** `WordpressEvent` also omits `"cancelledAt" | "cancelReason"`; `awayGameToBuses` returns `WordpressBus[]`; `upsertBus(bus: WordpressBus, ctx)`.
- [ ] **Step 5: Run** `pnpm vitest run test/events/sync.test.ts`. Expected: PASS.
- [ ] **Step 6: Add "Cancel bus rollout" to `deploy/README.md`**: run `prisma db push` against staging, then production, through the tunnel (as in "Push notifications rollout") *before* the code is deployed; the change only adds nullable columns and an enum value.
- [ ] **Step 7: Commit** ("Store cancelled trips and buses on the site's side").

### Task 2: Nothing can be booked onto a cancelled bus

**Files:**
- Modify: `src/server/utils/busCapacity.ts` (`lockBusesWithFreeSeats`, `withFreeSeat`)
- Modify: `src/server/api/routers/eventPayment.ts` (`requestStripePayment`, `changeBus`, `cancelBooking`)
- Modify: `src/server/utils/transferBooking.ts`
- Modify: `src/server/api/routers/admin.ts` (`changeBus`)
- Create: `src/server/utils/tripCancellation/isCancelled.ts`
- Test: `test/events/cancel-bus.test.ts` (new; this task adds the `describe("a cancelled bus")` block)

**Interfaces:**
- Produces: `isBusCancelled(bus: { cancelledAt: Date | null }, event: { cancelledAt: Date | null }): boolean`; `lockBusesWithFreeSeats` results gain `cancelled: boolean`, with `availableSeats` 0 when cancelled; error message `"Bussen är inställd"`.

- [ ] **Step 1: Write the failing tests.** Seed with `createEvent` + `bookAndPay`, then cancel by writing `cancelledAt` directly with `prisma` (Task 3 adds the real action). Each asserts `rejects.toThrow(...)`:
  - `requestStripePayment` onto a cancelled bus → `"Bussen är inställd"`.
  - `requestStripePayment` onto a bus that isn't cancelled, on a trip with `cancelledAt` set (Review Focus 3) → `"Bussen är inställd"`.
  - `eventPayment.changeBus` to a cancelled bus → `"Bussen är inställd"`; from a cancelled bus to a running one → `"Bussen är inställd"`.
  - `admin.changeBus`, same two cases.
  - `admin.addParticipant` onto a cancelled bus → `"Bussen är inställd"`.
  - `eventPayment.transferBooking` of a seat on a cancelled bus → `"Bussen är inställd"`.
  - `eventPayment.cancelBooking` of a seat on a cancelled bus → `"Bussen är inställd. Du får tillbaka hela beloppet."`, and `fakeStripe.requestsTo("POST", "/refunds")` is empty.
- [ ] **Step 2: Run** `pnpm vitest run test/events/cancel-bus.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `lockBusesWithFreeSeats` includes the bus's event `cancelledAt` and sets `cancelled`; `withFreeSeat` throws `"Bussen är inställd"` for a cancelled bus before the full check; `requestStripePayment` throws it when any chosen bus is cancelled (before the `BUS_FULL` check). Both `changeBus` procedures also refuse when the participant's current bus or trip is cancelled. `transferBooking` and `cancelBooking` check the participant's bus and event with `isBusCancelled`.
- [ ] **Step 4: Run** `pnpm vitest run test/events`. Expected: PASS, including the existing booking, change-bus, transfer and cancellation tests.
- [ ] **Step 5: Commit** ("Refuse bookings and changes on a cancelled bus").

### Task 3: Cancel a bus or a trip and refund everyone

**Files:**
- Create: `src/server/utils/tripCancellation/refundSeat.ts`, `seatsToRefund.ts`, `cancelTrip.ts`, `index.ts`
- Modify: `src/server/utils/event.ts` (move `getParticipantCost` here from `eventPayment.ts` and export it)
- Modify: `src/server/api/routers/eventPayment.ts` (`cancelBooking` uses `refundSeat`)
- Modify: `src/server/api/routers/admin.ts` (four procedures), `src/utils/zodSchemas.ts` (`cancelReasonSchema`)
- Modify: `test/mocks/stripe.ts` (same idempotency key + different amount → `idempotency_error`, as Stripe does)
- Create: `test/helpers/cancellation.ts` (`settleCancellations`)
- Test: `test/events/cancel-bus.test.ts`, and `test/events/cancellation.test.ts` must still pass unchanged

**Interfaces:**
- Consumes: `isBusCancelled` (Task 2); `cancelPendingPayment` (`busCapacity.ts`); `participantRefundState`; `createRefundIntent`.
- Produces:
  - `refundSeat(prisma: PrismaClient, input: { participantId: string; payment: { id: string; stripePaymentId: string }; amount: number /* öre */; attempt: number }): Promise<SeatRefundOutcome>`, where `SeatRefundOutcome = { status: "free" | "requested" | "in-progress" } | { status: "refused" | "unreachable"; error: unknown }`. `amount <= 0` writes the `no-refund-${id}` REFUNDED row and `cancellationDate` ("free"). Otherwise it is today's `cancelBooking` body: Stripe idempotency error → "in-progress" (nothing written); refused → ERROR row `refused-${id}-${attempt}` ("refused"); connection error → "unreachable" (nothing written); success → CREATED row ("requested").
  - `type SeatToRefund = { participantId: string; name: string; email: string; busId: string; amount: number /* öre, full price */; attempt: number; payment: { id: string; stripePaymentId: string; payerEmail: string | null }; originalBuyerEmail: string | null /* first transfer's fromEmail */ }`
  - `seatsToRefund(prisma, where: { busIds: string[] } | { participantIds: string[] }): Promise<SeatToRefund[]>`: seats with a SUCCEEDED payment, no `cancellationDate`, and a refund state that is neither refunded nor pending.
  - `cancelTrip(ctx: { prisma: PrismaClient; stripe: Stripe }, target: { busId: string } | { eventId: string }, reason: string | null): Promise<{ toRefund: number }>`
  - `retryCancellationRefunds(ctx, eventId: string): Promise<{ toRefund: number }>`
  - `cancellationOverview(prisma, eventId: string): Promise<{ toRefund: { busId: string; travellers: number; amount: number /* kr */ }[]; refunds: { done: number; pending: number; left: number; running: boolean } }>`. `toRefund` lists the buses that aren't cancelled, for the confirm dialog. `refunds` counts the seats on cancelled buses: done = refunded (free ones included), pending = CREATED, left = still in `seatsToRefund`.
  - `cancellationsSettled(): Promise<void>`: waits for background refund jobs (like `pushesDelivered`); `test/helpers/cancellation.ts` exports it as `settleCancellations`.
  - `admin.cancelBus({ busId, reason? })`, `admin.cancelEvent({ eventId, reason? })`, `admin.retryCancellationRefunds({ eventId })`, all returning `{ toRefund }`; `admin.getCancellation({ eventId })` returning `cancellationOverview`.
  - `cancelReasonSchema = z.string().trim().max(190).optional()`; empty → `null`.

`cancelTrip` order (the spec's "What cancelling a bus does"):
1. In one transaction, lock the target buses (`SELECT … FOR UPDATE`, sorted ids, like `lockBusesWithFreeSeats`). Refuse if the trip has left (`date <= now` → `"Resan har redan avgått"`). Set `cancelledAt`/`cancelReason` on the buses (and the trip, for `{ eventId }`) where `cancelledAt` is null. Remember which buses this call cancelled; for `{ eventId }`, also whether this call cancelled the trip.
2. `cancelPendingPayment` for every CREATED payment, with no SUCCEEDED or CANCELED row, that has a participant on those buses. A refusal (the customer is paying) is left to the webhook (Task 6).
3. Push: Task 4 inserts this here, before any refund.
4. Start the background job, at most one per trip at a time (a second call while one runs doesn't start another): `seatsToRefund({ busIds })` → `refundSeat`, five at a time. Then emails (Task 5 inserts this). Then `revalidatePages(awayGamePaths([eventId]))`. The job reports its errors with `captureException`.
5. Return `{ toRefund: seats.length }` without waiting for the job.

`retryCancellationRefunds` runs step 4 for the trip's cancelled buses (all of its buses if the trip is cancelled), without emails.

- [ ] **Step 1: Write the failing tests** in `test/events/cancel-bus.test.ts` (`describe("cancelling a bus")` / `describe("cancelling a trip")`). Each calls the admin procedure, then `await settleCancellations()`:
  - **One paid booking:** a 400 kr seat with a settled fee of 1500 öre gets exactly one `POST /refunds` with `amount: "40000"`, `metadata: { participantId }`, `idempotencyKey: \`cancel-${id}-0\``. There's a CREATED `StripeRefund`; after `fakeStripe.completeRefund`, the participant has a `cancellationDate`; the bus has `cancelledAt` and the reason.
  - **A group across two buses:** cancelling Buss 1 refunds only Buss 1's traveller; Buss 2's seat has no refund rows.
  - **A free booking** (`admin.addParticipant`): no Stripe request; a REFUNDED `no-refund-${id}` row with amount 0; `cancellationDate` set.
  - **A transferred seat:** the refund goes against the original `pi_…` (the transferred seat's payment).
  - **An unpaid hold:** `book()` without paying → after cancelling, the PaymentIntent is `canceled` and the payment has a CANCELED row.
  - **Refund refused, then retried:** `server.use` makes `POST /refunds` return a 400 card error once → ERROR row `refused-${id}-0`; `getCancellation` → `refunds.left === 1`. Then `retryCancellationRefunds` → a request with key `cancel-${id}-1` and a CREATED row.
  - **Double click:** `Promise.all([cancelBus, cancelBus])` → one refund per traveller in `fakeStripe.refunds()`.
  - **A traveller cancelling at the same moment:** `Promise.all([eventPayment.cancelBooking, admin.cancelBus])` → exactly one refund for that traveller.
  - **Self-cancelled earlier is not topped up:** the traveller cancels (refund minus fee), then the bus is cancelled → still exactly one refund for them.
  - **Rules for self-cancelling don't apply:** departure in 10 hours, `refundable: false` → refunded in full.
  - **Cancelling a trip:** `cancelEvent` sets `cancelledAt` on the trip and both buses and refunds both buses' travellers.
  - **Review Focus 1:** with `completeRefundsImmediately` off, `cancelBus` resolves to `{ toRefund: 2 }` before `settleCancellations()`; `getCancellation` then reports `running: false` and `pending: 2` after settling.
  - **Review Focus 2:** an empty bus → `{ toRefund: 0 }`, no Stripe request, bus cancelled.
  - **Review Focus 4:** a trip whose departure has passed → `"Resan har redan avgått"`, nothing changed.
  - **Review Focus 5:** a 191-character reason is rejected; `"   "` stores `cancelReason: null`.
  - **Only admins:** `userCaller().admin.cancelBus` rejects.
- [ ] **Step 2: Run** `pnpm vitest run test/events/cancel-bus.test.ts`. Expected: FAIL (procedures missing).
- [ ] **Step 3: Teach `fakeStripe` Stripe's idempotency rule:** a key reused with a different `amount` or `payment_intent` returns 400 `{ error: { type: "idempotency_error", message } }`.
- [ ] **Step 4: Extract `refundSeat`** and make `cancelBooking` use it: "in-progress" → `"Avbokningen behandlas redan"`; "refused"/"unreachable" → rethrow `error`, as today. Run `pnpm vitest run test/events/cancellation.test.ts`. Expected: PASS, unchanged.
- [ ] **Step 5: Implement** `seatsToRefund`, `cancelTrip`, `retryCancellationRefunds`, `cancellationOverview`, `cancellationsSettled` and the admin procedures.
- [ ] **Step 6: Run** `pnpm vitest run test/events`. Expected: PASS.
- [ ] **Step 7: Commit** ("Let admins cancel a bus or a trip with full refunds").

### Task 4: Push to the travellers, and stop the other trip pushes

**Files:**
- Modify: `src/server/utils/push/copy.ts` (`tripCancelledCopy`), `src/server/utils/tripCancellation/cancelTrip.ts` (step 3)
- Modify: `src/server/utils/push/tripReminders.ts`, `src/server/utils/push/tripAnnouncements.ts`
- Modify: `AGENTS.md` (push triggers list)
- Test: `test/events/cancel-bus.test.ts`, `test/notifications/tripReminders.test.ts`, `test/notifications/tripAnnouncements.test.ts`, `test/notifications/copy.test.ts`

**Interfaces:**
- Produces: `tripCancelledCopy(event: TripEvent, busName: string | null, reason: string | null): Copy`. Title: `${busName} till ${event.name} är inställd`, or `Resan till ${event.name} är inställd` when `busName` is null. Body: `${reason}. Alla som har betalat får tillbaka hela beloppet.` (the reason's trailing `.`/`!` stripped), or just `Alla som har betalat får tillbaka hela beloppet.`
- The push in `cancelTrip`: `kind: "TRIP_CANCELLED"`, `path: "/mina-bussresor"`, `urgency: "high"`. For each bus this call cancelled: `onceKey: \`bus-cancelled:${busId}\``, `audience: { type: "trip", eventId, busId }`. When this call cancelled the trip, one push instead: `onceKey: \`trip-cancelled:${eventId}\``, `audience: { type: "trip", eventId }`. Sent before the refund job starts, because the trip audience leaves out seats with a refund on its way.

- [ ] **Step 1: Write the failing tests:**
  - copy: both title forms, with and without a reason, and that a reason ending in `.` gets no double period.
  - cancel-bus: a traveller with a `myTrips` device (`createUser` + `createPushDevice`) gets one push after `cancelBus` + `settlePushes()`; a second `cancelBus` sends none. `cancelEvent` sends one `trip-cancelled:` push, not one per bus.
  - tripReminders: no few-seats or cancel-reminder push for a cancelled trip. A cancelled bus's seats don't count toward "few seats left".
  - tripAnnouncements: a sync that adds a bus to a cancelled trip sends no extra-bus push.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** `sendTripNotifications` and `announceSyncedTrips` query `cancelledAt: null` and leave out cancelled buses.
- [ ] **Step 4: Run** `pnpm vitest run test/notifications test/events/cancel-bus.test.ts`. Expected: PASS.
- [ ] **Step 5: Add** the `bus-cancelled:`/`trip-cancelled:` keys to the "Triggers and once-keys" list in `AGENTS.md`. **Commit** ("Push when a bus or trip is cancelled").

### Task 5: Email everyone affected

**Files:**
- Create: `src/components/emails/TripCancelled.tsx`, `src/server/utils/email/sendTripCancelledEmails.ts`
- Modify: `src/server/utils/tripCancellation/cancelTrip.ts` (emails after the refunds)
- Test: `test/events/cancel-bus.test.ts`

**Interfaces:**
- Consumes: `SeatToRefund[]` from the job, `refundSeat` outcomes.
- Produces: `sendTripCancelledEmails(seats: SeatToRefund[], context: { eventName: string; eventDate: Date; busNames: Map<string, string>; wholeTrip: boolean; reason: string | null }): Promise<void>`. One email per person (normalised email), best effort (`Promise.allSettled` + `captureException`). A person is a seat holder (`seat.email`) and/or the money's recipient (`payment.payerEmail`, else `originalBuyerEmail`).
- Template props: `{ eventName; eventDate; busName: string | null; reason: string | null; heldSeats: string[]; refund: { amount: number /* kr */; seats: string[] } | null; moneyGoesTo: "buyer" | "payer" | null; websiteUrl }`.
- Subject: `${busName} till ${eventName} är inställd`, or `Resan till ${eventName} är inställd`. Body lines (Swedish, styled like `PayerBookingSummary`): heading "Bussen är inställd" / "Resan är inställd"; "Anledning: {reason}"; "Det gäller: {names}"; when `refund`: "Vi betalar tillbaka {amount} kr till kortet eller Swish-kontot som användes. Det brukar ta 5–10 bankdagar."; `moneyGoesTo: "buyer"`: "Pengarna betalas tillbaka till den som köpte platsen från början."; `"payer"`: "Pengarna betalas tillbaka till den som betalade bokningen."; footer "Frågor? Mejla info@vastrasidan.se".

- [ ] **Step 1: Write the failing tests** (`getSentEmails()`):
  - A traveller who paid for themselves gets one email with subject `Buss 1 till ${event.name} är inställd`, containing "400 kr".
  - A signed-in payer who booked two seats for others: each traveller gets an email with "den som betalade bokningen"; the payer gets one email with "800 kr".
  - A transferred seat: the new holder's email says "den som köpte platsen från början"; the original buyer gets one email with the amount.
  - A free seat's holder gets an email without "betalar tillbaka".
  - `cancelEvent` with travellers on two buses: one email per person, subject `Resan till ${event.name} är inställd`.
  - `retryCancellationRefunds` sends no email.
  - An email is sent even when that traveller's refund was refused (the copy says the money *will* come back).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the template, the sender and the call at the end of the first job (not on retries).
- [ ] **Step 4: Run** `pnpm vitest run test/events/cancel-bus.test.ts`. Expected: PASS. Preview with `pnpm dev:email` if possible.
- [ ] **Step 5: Commit** ("Email everyone when a bus or trip is cancelled").

### Task 6: A payment that lands after cancelling is refunded

**Files:**
- Create: `src/server/utils/tripCancellation/refundLateBooking.ts`
- Modify: `src/app/api/payment/stripeWebhook/route.ts` (`payment_intent.succeeded`, EVENT branch)
- Test: `test/events/cancel-bus.test.ts`

**Interfaces:**
- Produces: `refundLateBooking(prisma: PrismaClient, participants: { id: string; bus: { id: string; name: string; cancelledAt: Date | null } | null; event: { cancelledAt: Date | null } }[]): Promise<Set<string>>`. It refunds (`refundSeat`, attempt 0) and emails (`sendTripCancelledEmails`) the seats on a cancelled bus or trip, and returns their ids.

- [ ] **Step 1: Write the failing tests:**
  - `book()` → `fakeStripe.startProcessing` → `cancelBus` (the hold survives) → `fakeStripe.succeedPayment` → one full refund for that traveller, a cancellation email, no confirmation email.
  - A group with one seat on the cancelled bus and one on a running bus → only the first is refunded; the second gets the normal confirmation (`sendEventConfirmationEmail`).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** In the webhook, call `refundLateBooking` before the emails; send confirmations, and the payer summary (`payerNeedsSummary` over the remaining seats), only for seats not in the returned set.
- [ ] **Step 4: Run** `pnpm vitest run test/events test/webhooks`. Expected: PASS.
- [ ] **Step 5: Commit** ("Refund a payment that lands on a cancelled bus").

### Task 7: The public site and travellers' bookings say "Inställd"

**Files:**
- Modify: `src/server/api/routers/public.ts` (`getAwayGames`, `getAwayGame`)
- Modify: `src/pages/bortaresor/index.tsx`, `src/pages/bortaresor/[id].tsx`, `src/components/common/AwayGameForm/AwayGameForm.tsx`
- Modify: `src/server/api/routers/eventPayment.ts` (`participantFormatter`, `formattedParticipantInclude`, `ParticipantWithParticipants`)
- Modify: `src/pages/mina-bussresor.tsx`, `src/components/common/ParticipantInfo/ParticipantInfo.tsx`
- Test: `test/events/cancel-bus.test.ts` (public queries), `test/accounts/my-bookings.test.ts`

**Interfaces:**
- Produces: `getAwayGames` events keep `cancelledAt`/`cancelReason`; `maxSeats`/`bookedSeats` leave out cancelled buses. `getAwayGame` buses gain `cancelled: boolean`, with `availableSeats: 0` when cancelled. `participantFormatter` output gains `busCancelled: boolean` (bus or trip cancelled) and `cancelReason: string | null`; when `busCancelled`, `cancellationDisabled` and `transferDisabled` are true. `formattedParticipantInclude` adds `bus: { select: { cancelledAt: true, cancelReason: true } }` (and the event's `cancelledAt`/`cancelReason`, which `event: true` already brings).

- [ ] **Step 1: Write the failing tests:**
  - `getAwayGames`: a trip with Buss 1 (50 seats, cancelled) and Buss 2 (20 seats) reports `maxSeats: 20`.
  - `getAwayGame`: the cancelled bus has `cancelled: true, availableSeats: 0`; a cancelled trip returns `cancelledAt` and `cancelReason`.
  - `user.getMyBookings`: a seat on a cancelled bus has `busCancelled: true` and `cancelReason`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement the queries and formatter.**
- [ ] **Step 4: Implement the pages.**
  - `/bortaresor`: a cancelled trip's button is a disabled "Inställd".
  - `/bortaresor/[id]`: when cancelled, show "Resan är inställd", the reason and "Alla som har betalat får tillbaka hela beloppet." instead of the form.
  - `AwayGameForm`: a cancelled bus's option is disabled and labelled `(Inställd)`.
  - `mina-bussresor`: `seatStatus` returns "Inställd" first when `busCancelled`; `tripStatus` handles it like the other statuses.
  - `ParticipantInfo`: when `busCancelled`, show "Inställd. Du får tillbaka hela beloppet." plus the reason, and hide the bus change, cancel and transfer controls.
- [ ] **Step 5: Run** `pnpm vitest run test/events test/accounts` and `pnpm exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 6: Commit** ("Show cancelled trips and buses on the site and in bookings").

### Task 8: Admin controls on the trip pages

**Files:**
- Modify: `src/utils/adminTrips.ts` (`AdminBus`, `busLabel`, `seatTotals`)
- Modify: `src/server/utils/admin/getEvents.ts`, `src/server/utils/admin/getEvent.ts`, `src/pages/admin/events/[id]/[participant].tsx` (map `cancelled` into `AdminBus`)
- Create: `src/components/admin/Bussresor/CancelDialog.tsx`, `src/components/admin/Bussresor/TripRefunds.tsx`
- Modify: `src/pages/admin/events/[id]/index.tsx`, `src/components/admin/Bussresor/TripBuses.tsx`, `UpcomingTripCard.tsx`, `PastTrips.tsx`, `PassengerBusPicker.tsx`, `src/components/admin/PassengerTable/AddPassengerModal.tsx`
- Test: `test/admin/trip-helpers.test.ts`, `test/admin/events.test.ts`

**Interfaces:**
- Consumes: `admin.cancelBus`, `admin.cancelEvent`, `admin.retryCancellationRefunds`, `admin.getCancellation` (Task 3).
- Produces: `AdminBus = { id; name; seats; passengers; cancelled: boolean }`. `busLabel` returns "Inställd" for a cancelled bus; `seatTotals` leaves out cancelled buses. `admin.getEvents` and `admin.getEvent` add `cancelled: boolean` and `cancelReason: string | null` to the trip and `cancelled` to each bus.
- `CancelDialog({ eventId, busId?: string, title: string, travellers: number, amount: number, onDone: () => Promise<unknown> })`.
  - Text: "{travellers} resenärer får tillbaka totalt {amount} kr, Stripe-avgiften inräknad. Det går inte att ångra."
  - A reason field: label "Anledning (valfritt)", placeholder "T.ex. För få anmälda".
  - Buttons "Avbryt" and "Ställ in" (destructive). Success toast: "Inställd. {n} återbetalningar startade."

- [ ] **Step 1: Write the failing tests:**
  - `busLabel({ seats: 50, passengers: 50, cancelled: true })` → "Inställd".
  - `seatTotals` over one cancelled and one running bus counts only the running one.
  - `admin.getEvent` and `admin.getEvents` return `cancelled` on the trip and its buses after `cancelBus`/`cancelEvent`.
- [ ] **Step 2: Run** `pnpm vitest run test/admin`. Expected: FAIL.
- [ ] **Step 3: Implement the helpers and formatters.** Run again. Expected: PASS.
- [ ] **Step 4: Implement the UI** (spec, "Admin"). Show these only before departure and only when not already cancelled:
  - "Ställ in resa": a destructive button in the header `actions`, which also appear in the Bussar card on a phone.
  - "Ställ in {bus.name}" under the bus tiles while a bus is selected (a new `TripBuses` prop `selectedBusAction?: ReactNode`).
  - Both open `CancelDialog`, with the figures from `admin.getCancellation`.

  Everywhere a trip or bus is labelled, "Inställd" wins over "Inte publicerad":
  - The overview card: "**Inställd**", then the reason. An unpublished trip with passengers gets a "Ställ in resa" button.
  - The past-trips "Anmälda" column: "Inställd" in red.
  - The trip header: "· Inställd" in red.

  `TripRefunds` ("Återbetalningar") appears when the trip or a bus is cancelled:
  - It shows "{done} återbetalda · {pending} på väg · {left} kvar".
  - It shows "Pågår…" while `running`, refetching every 3 s.
  - It shows "Försök igen" when `left > 0` and the job isn't running. That calls `retryCancellationRefunds`.

  The passenger page's `PassengerBusPicker` and `AddPassengerModal` disable cancelled buses.
- [ ] **Step 5: Run** `pnpm exec tsc --noEmit`, `pnpm lint`, then check `/admin/events` and a trip page in the browser at 375 and 1280 px (needs an admin session). Expected: no type or lint errors; the buttons, dialog and card render.
- [ ] **Step 6: Commit** ("Add the cancel buttons and refund status to the admin trip pages").

### Task 9: Whole-branch check

- [ ] **Step 1:** `pnpm test` (all integration tests), `pnpm exec tsc --noEmit`, `pnpm lint`. Expected: all pass.
- [ ] **Step 2:** Update the spec's "Builder's calls" for what changed while building: refunds run in the background because of the proxy timeout; there are two extra procedures (`retryCancellationRefunds`, `getCancellation`); the idempotency key is shared with `cancelBooking`. Commit.
