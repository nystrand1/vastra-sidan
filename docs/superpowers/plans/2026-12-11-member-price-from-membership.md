# Member price from the membership — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An away-trip passenger gets member price only when their email has a current membership, at most one seat per membership per trip. In the booking form a status line replaces the "Medlem" tick, filled in by a rate-limited lookup.

**Architecture:** A server helper reads one email's membership status. A batch helper decides member price for a booking's passengers inside the booking transaction. A public query exposes one email's status, limited per client IP; the IP is a new field in the tRPC context. The form drops the tick, looks each email up as it's typed, fills in "Ungdom" from a youth membership, and shows the server's total in the payment window.

**Tech Stack:** Next.js 15 pages router, tRPC v11 + React Query (`api.useQueries`), Prisma 7 (MariaDB), react-hook-form + zod, Tailwind + shadcn/ui, lucide-react, vitest + testcontainers.

**Spec:** `docs/superpowers/specs/2026-12-11-member-price-from-membership-design.md`. Read it before each task.

## Global Constraints

- "Current membership" means `endDate >= now`, with no start-date check, exactly as `isMemberEmail` does today. A membership bought ahead for next season counts. It is defined once, in `currentMembershipWhere(now)`, and used everywhere.
- Emails are compared after `normaliseEmail` (trim + lowercase, `src/utils/email.ts`).
- The lookup limit is 100 lookups per IP per hour, in memory. Over the limit the query answers `null`, never an error. Callers whose `ip` is `null` are never limited.
- `eventPayment.membershipStatus` takes only an email and never says anything about bookings.
- Swedish copy, exactly as written here: "Medlem (medlemspris)", "Inte medlem", "Inte medlem (medlemskapet gäller passagerare N)", "Medlemspris räknas när du betalar".
- `admin.addParticipant` and `adminAddParticipantSchema` keep `member` as a manual tick. Don't change transfers, the price list on the trip pages, or the emails.
- No new dependencies, no Prisma schema change. Anything the form imports must import enums and types from `~/generated/prisma/browser`, never `client`.
- In a fresh worktree, run `pnpm prisma generate` once (`src/generated/prisma` is gitignored). Tests need Docker: `pnpm test <file>`. Typecheck with `pnpm exec tsc --noEmit`, lint with `pnpm lint`.

## Review Focus

1. **A client sending its own `X-Forwarded-For`** must not get a fresh limit with every made-up address. Apache appends the real address last. Pinned by Task 2 test `uses the address the local proxy added, not one the client sent`.
2. **The same email written differently in one booking.** "anna@test.se" and " Anna@Test.SE" share one membership seat. Pinned by Task 3 test `treats differently written emails as the same membership`.
3. **A form cached from before the release** still sends `member: true` for a non-member, who pays full price. Pinned by Task 3 test `ignores a member tick sent by an old form`.
4. **A seat whose hold has expired** frees the membership for a new booking on the same trip. Pinned by Task 3 test `gives member price again once the earlier seat's hold has expired`.
5. **Removing a passenger in the form** must not move an automatic or hand-made "Ungdom" choice onto another passenger, because both are keyed by the field id, not the index. Pinned by the Task 4 browser check, step d.

---

### Task 1: Membership status for an email

**Files:**
- Create: `src/server/utils/member/membershipStatus.ts`
- Create: `src/utils/event/firstPassengerWithEmail.ts`
- Modify: `src/server/utils/member/isMemberEmail.ts`
- Test: `test/membership/status.test.ts`

**Interfaces:**
- Produces:
  - `type MembershipStatus = { member: boolean; youth: boolean }`
  - `currentMembershipWhere(now?: Date): Prisma.MembershipWhereInput`, which is `{ endDate: { gte: now } }`
  - `getMembershipStatus(db: PrismaClient | Prisma.TransactionClient, email: string, now?: Date): Promise<MembershipStatus>`. `member` is true when the member with this normalised email has a current membership; `youth` is true when one of those current memberships is `MembershipType.YOUTH`.
  - `firstPassengerWithEmail(emails: string[]): number[]`. For each index, it gives the index of the first passenger with the same normalised email. An email that is empty after trimming is always its own first. Browser-safe: no server imports.
  - `isMemberEmail(db, email)` keeps its signature and now returns `(await getMembershipStatus(db, email)).member`.

- [ ] **Step 1: Write the failing tests**

Seed with `createSeason`, `createExpiredSeason`, `createHonoraryMembership` and `createMemberWith` from `test/helpers/factories.ts`.

```ts
describe("membership status", () => {
  it("is a member with a current regular membership")        // → { member: true, youth: false }
  it("is a youth member with a current youth membership")    // → { member: true, youth: true }
  it("counts an honorary membership")                        // → { member: true, youth: false }
  it("counts a membership bought ahead for next season")     // createSeason({ startDate: addMonths(now, 2), endDate: addMonths(now, 14) }) → member: true
  it("is not a member once every membership has ended")      // createExpiredSeason() → { member: false, youth: false }
  it("is not youth when only an ended membership was youth") // ended youth + current regular → { member: true, youth: false }
  it("is not a member when the membership was refunded")     // createMemberWith({ memberships: [{ membership, paidAt, refunded: true }] }) → { member: false, youth: false }
  it("matches the email however it is written")              // member "anna@test.se", looked up as " Anna@Test.SE " → member: true
  it("is not a member for an unknown email")                 // → { member: false, youth: false }
});

describe("first passenger with an email", () => {
  it("points each passenger at the first one with the same email", () => {
    expect(firstPassengerWithEmail(["a@x.se", "b@x.se", " A@x.se", "b@x.se"])).toEqual([0, 1, 0, 1]);
  });
  it("never groups empty emails", () => {
    expect(firstPassengerWithEmail(["", " ", "a@x.se"])).toEqual([0, 1, 2]);
  });
});
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `pnpm test test/membership/status.test.ts`
Expected: FAIL, because the modules don't exist.

- [ ] **Step 3: Implement `membershipStatus.ts` and `firstPassengerWithEmail.ts`, then rewrite `isMemberEmail` on top of `getMembershipStatus`**

`getMembershipStatus` is one `member.findUnique` on the normalised email, with `memberships: { where: currentMembershipWhere(now), select: { type: true } }`.

- [ ] **Step 4: Run the tests and see them pass, with the session's `isMember` unchanged**

Run: `pnpm test test/membership/status.test.ts test/accounts/sign-in.test.ts`
Expected: PASS

- [ ] **Step 5: Commit, including the spec and this plan**

```bash
git add src/server/utils/member/membershipStatus.ts src/utils/event/firstPassengerWithEmail.ts src/server/utils/member/isMemberEmail.ts test/membership/status.test.ts docs/superpowers/specs/2026-12-11-member-price-from-membership-design.md docs/superpowers/plans/2026-12-11-member-price-from-membership.md
git commit -m "Read an email's membership status, and which passenger first used an email"
```

---

### Task 2: Rate-limited lookup query

**Files:**
- Create: `src/server/utils/hourlyCounter.ts`. Move `createEmailCounter` here from `emailLimits.ts` as `createHourlyCounter(max)`, keyed by any string.
- Modify: `src/server/utils/accounts/emailLimits.ts` to build its counters with `createHourlyCounter`. Its exports don't change.
- Create: `src/server/utils/member/lookupLimit.ts`, with `membershipLookups = createHourlyCounter(100)` and `resetMembershipLookups()`
- Create: `src/server/utils/clientIp.ts`
- Modify: `src/server/api/trpc.ts` (`ip` in `CreateContextOptions`, `createInnerTRPCContext` and `createTRPCContext`), `src/utils/createSSRHelper.ts` (`ip: null`), `test/helpers/caller.ts`, `test/setup/hooks.ts` (call `resetMembershipLookups()` next to `resetEmailLimits()`), `src/server/api/routers/eventPayment.ts`
- Test: `test/events/membership-status.test.ts`

**Interfaces:**
- Consumes: `getMembershipStatus` and `MembershipStatus` (Task 1)
- Produces:
  - `clientIp(req: { headers: IncomingHttpHeaders; socket: { remoteAddress?: string } }): string | null`. When `socket.remoteAddress` is loopback (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`) and `x-forwarded-for` is set, it returns the last comma-separated entry, trimmed. Otherwise it returns `remoteAddress ?? null`.
  - The tRPC context field `ip: string | null`. `createTRPCContext` sets it to `clientIp(req)`; every other context sets it to `null`.
  - `publicCaller({ ip }: { ip?: string } = {})` in `test/helpers/caller.ts`. Other callers pass `ip: null`.
  - `eventPayment.membershipStatus`: a `publicProcedure` query with input `{ email: z.string().trim().toLowerCase().email() }` and output `MembershipStatus | null`. When `ctx.ip` is set: if `membershipLookups.isOver(ip)`, return `null`; otherwise `membershipLookups.add(ip)` and look the email up.

- [ ] **Step 1: Write the failing tests**

```ts
describe("membership lookup", () => {
  it("answers whether an email is a member", async () => {
    const season = await createSeason();
    await createMemberWith({ email: "anna@test.se", memberships: [{ membership: season.youth }] });
    await expect(publicCaller().eventPayment.membershipStatus({ email: "Anna@test.se" }))
      .resolves.toEqual({ member: true, youth: true });
    await expect(publicCaller().eventPayment.membershipStatus({ email: "okand@test.se" }))
      .resolves.toEqual({ member: false, youth: false });
  });

  it("answers null after 100 lookups an hour from one address", async () => {
    const caller = publicCaller({ ip: "203.0.113.5" });
    for (let i = 0; i < 100; i++) {
      expect(await caller.eventPayment.membershipStatus({ email: `x${i}@test.se` })).not.toBeNull();
    }
    expect(await caller.eventPayment.membershipStatus({ email: "x@test.se" })).toBeNull();
    expect(await publicCaller({ ip: "203.0.113.6" }).eventPayment.membershipStatus({ email: "x@test.se" }))
      .not.toBeNull();
  });

  it("does not limit callers without an address") // 101 lookups through publicCaller(), none null
});

describe("client address", () => {
  it("uses the socket address on a direct connection", () => {
    expect(clientIp({ headers: { "x-forwarded-for": "1.2.3.4" }, socket: { remoteAddress: "198.51.100.7" } }))
      .toBe("198.51.100.7");
  });
  it("uses the address the local proxy added, not one the client sent", () => {
    expect(clientIp({ headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.7" }, socket: { remoteAddress: "127.0.0.1" } }))
      .toBe("198.51.100.7");
  });
  it("treats an IPv4-mapped loopback as the local proxy", () => {
    expect(clientIp({ headers: { "x-forwarded-for": "198.51.100.7" }, socket: { remoteAddress: "::ffff:127.0.0.1" } }))
      .toBe("198.51.100.7");
  });
  it("is null without an address", () => {
    expect(clientIp({ headers: {}, socket: {} })).toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `pnpm test test/events/membership-status.test.ts`
Expected: FAIL, because `membershipStatus` and `clientIp` don't exist.

- [ ] **Step 3: Implement the counter move, `lookupLimit.ts`, `clientIp.ts`, the context field, the test caller and the query**

- [ ] **Step 4: Run the tests, the sign-in limit tests (the counter moved) and the typecheck**

Run: `pnpm test test/events/membership-status.test.ts test/accounts/sign-in-limits.test.ts && pnpm exec tsc --noEmit`
Expected: PASS, no type errors

- [ ] **Step 5: Commit**

```bash
git add src/server/utils/hourlyCounter.ts src/server/utils/accounts/emailLimits.ts src/server/utils/member/lookupLimit.ts src/server/utils/clientIp.ts src/server/api/trpc.ts src/utils/createSSRHelper.ts src/server/api/routers/eventPayment.ts test/helpers/caller.ts test/setup/hooks.ts test/events/membership-status.test.ts
git commit -m "Let the booking form look up an email's membership, 100 times an hour per IP"
```

---

### Task 3: Price bookings from the membership

**Files:**
- Create: `src/server/utils/member/memberPrice.ts`
- Modify: `src/utils/zodSchemas.ts` to drop `member` from `participantSchema` (`adminAddParticipantSchema` keeps it)
- Modify: `src/server/api/routers/eventPayment.ts` (`requestStripePayment`, plus the types of `getParticipantCost` and `calculateCost`)
- Modify: `src/components/common/AwayGameForm/AwayGameForm.tsx`. Remove the "Medlem" checkbox and `member` from both default passengers; read `clientSecret` from the mutation's result; price the total with `getParticipantPrice(false, youth, awayGame)` until Task 4.
- Modify: `test/helpers/factories.ts`, `test/helpers/flows.ts` and the tests listed in Step 6
- Modify: `AGENTS.md`
- Test: `test/events/member-price.test.ts`

**Interfaces:**
- Consumes: `currentMembershipWhere` and `firstPassengerWithEmail` (Task 1); `seatHoldingPassengerWhere()` from `src/server/utils/busCapacity.ts`
- Produces:
  - `memberPriceFlags(db: Prisma.TransactionClient, eventId: string, emails: string[], now?: Date): Promise<boolean[]>`. Entry `i` is `true` when all three hold: passenger `i` is the first with its email (`firstPassengerWithEmail`); that email has a current membership; and no participant on `eventId` with that email and `member: true` matches `seatHoldingPassengerWhere()`. It makes two queries however many passengers there are.
  - `requestStripePayment` returns `{ clientSecret: string | null; total: number }`, where `total` is in kronor: the öre amount sent to Stripe divided by 100.
  - `createCurrentMember({ email, youth }: { email?: string; youth?: boolean } = {}): Promise<Member>` in `test/helpers/factories.ts`: a member with a current `REGULAR` membership (`YOUTH` when `youth`) from a fresh `createSeason()`.

- [ ] **Step 1: Write the failing tests**

Prices come from `createEvent()`'s defaults: 400 full, 300 member, 200 youth, 100 youth member. Each test reads `payAmount` and `member` from `prisma.participant` in booking order, and reads the Stripe amount through `fakeStripe.paymentIntentByClientSecret`.

```ts
describe("member price", () => {
  it("prices a member's seat from their membership")                // member + non-member → payAmount [300, 400], member [true, false], total 700, Stripe amount 70000
  it("ignores a member tick sent by an old form")                    // { ...participantInput(busId), member: true } as ParticipantInput → payAmount 400, member false
  it("gives full price on an ended membership")                      // member of createExpiredSeason() only → 400
  it("gives youth member price to a youth member who ticks Ungdom")  // createCurrentMember({ youth: true }); youth: true → 100; same email on another trip with youth: false → 300
  it("gives one member seat per membership in a booking")            // three passengers on one member's email, 2nd and 3rd youth: true → payAmount [300, 200, 200], member [true, false, false], total 700
  it("treats differently written emails as the same membership")     // "anna@test.se" (a member) then " Anna@Test.SE" → [300, 400]
  it("gives no member price to a second booking while the first seat is held") // book() with the member's email, then book() again on the same trip → second payAmount 400
  it("gives member price again once the earlier seat's hold has expired")      // book(); expireSeatHolds(); book() again → 300
  it("does not count a seat on another trip")                        // bookAndPay() on trip A, then book() on trip B → 300
  it("lets an admin tick Medlem by hand")                            // adminCaller().admin.addParticipant({ ..., email: "inte-medlem@test.se", member: true }) → participant.member true
});
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `pnpm test test/events/member-price.test.ts`
Expected: FAIL, because `createCurrentMember`, `memberPriceFlags` and the new return shape don't exist.

- [ ] **Step 3: Implement `memberPriceFlags` in `src/server/utils/member/memberPrice.ts`**

- [ ] **Step 4: Change `requestStripePayment`**

Inside the existing transaction, after the bus checks, call `memberPriceFlags(tx, event.id, input.participants.map((p) => p.email))`. Create each participant with `member: flags[i]` and `payAmount` from `getParticipantCost({ member: flags[i], youth }, event)`. The Stripe amount is the sum of the created `payAmount`s × 100. Return `{ clientSecret: stripeRes.client_secret, total }`. `getParticipantCost`'s first parameter becomes `{ member: boolean; youth: boolean }`.

- [ ] **Step 5: Drop `member` from `participantSchema` and the form, as listed under Files**

- [ ] **Step 6: Update the test helpers and existing tests**

- `participantInput` loses `member: false`. Add `createCurrentMember`.
- `book` and `bookAndPay` in `flows.ts` destructure `{ clientSecret }`. So do the direct callers that use the result: `test/events/booking.test.ts` (the calls whose result is read), `test/accounts/manage-access.test.ts:64`, `my-bookings.test.ts:94`, `payer-email.test.ts:18` and `:88`, `payer.test.ts:39` and `:82`, and `test/webhooks/stripe-webhook.test.ts:33`.
- Tests that booked with `member: true` now book with the email of a `createCurrentMember()`, a different member for each member seat: `test/events/booking.test.ts:16`, `:18`, `:62`; `test/events/cancellation.test.ts:22`; `test/events/transfer.test.ts:47` (`:62` still expects `member: true`) and `:531`.
- `test/accounts/payer.test.ts:57` and `:188` drop `member: false`.
- No expected amount changes in any of these tests.

- [ ] **Step 7: Document it in `AGENTS.md`**

Under "### Payments" add: "Member price on trips comes from each passenger's email, not the form. A current membership (`endDate` not passed) gives member price to one seat per trip (`memberPriceFlags` in `src/server/utils/member/memberPrice.ts`). The form looks emails up with `eventPayment.membershipStatus` (100 an hour per IP, `null` over the limit). Admins adding a passenger still tick it by hand."

Under "## Testing" add: "Book at member price with the email of `createCurrentMember()`. `publicCaller({ ip })` gives a caller an IP for per-IP limits."

- [ ] **Step 8: Run the whole suite, the typecheck and lint**

Run: `pnpm test && pnpm exec tsc --noEmit && pnpm lint`
Expected: all tests PASS, no type errors, no lint errors

- [ ] **Step 9: Commit**

```bash
git add src/server/utils/member/memberPrice.ts src/utils/zodSchemas.ts src/server/api/routers/eventPayment.ts src/components/common/AwayGameForm/AwayGameForm.tsx test AGENTS.md
git commit -m "Price trip seats from the passenger's membership instead of the Medlem tick"
```

---

### Task 4: Status line and automatic Ungdom in the form

**Files:**
- Create: `src/hooks/useMembershipLookups.ts`
- Create: `src/components/common/AwayGameForm/MembershipLine.tsx`
- Modify: `src/components/common/AwayGameForm/AwayGameForm.tsx`

**Interfaces:**
- Consumes: `eventPayment.membershipStatus` (Task 2); `firstPassengerWithEmail` (Task 1); `{ clientSecret, total }` from `requestStripePayment` (Task 3); `getParticipantPrice(member, youth, event)` from `src/utils/event/getParticipantPrice.ts`
- Produces:
  - `type MembershipLookup = { state: "idle" } | { state: "loading" } | { state: "known"; member: boolean; youth: boolean } | { state: "unknown" }`
  - `useMembershipLookups(emails: string[]): MembershipLookup[]`, one entry per passenger, using one `api.useQueries` (as in `SalesCurveChart.tsx`).
    - Only the first passenger with each email gets a query.
    - An email is looked up once it passes `z.string().email()` after trim + lowercase, and 400 ms after it last changed.
    - Queries use `{ staleTime: Infinity, retry: false }`.
    - `null` or an error gives `unknown`; an email not looked up yet gives `idle`.
  - `MembershipLine({ lookup, sharedWith }: { lookup: MembershipLookup; sharedWith: number | null })`. It renders under the email field. `sharedWith` is the 1-based number of the first passenger with the same email, and `lookup` is that passenger's lookup.
    - Shared, and that passenger is a member: "Inte medlem (medlemskapet gäller passagerare N)".
    - Otherwise, a known member: lucide `Check` + "Medlem (medlemspris)".
    - A known non-member: "Inte medlem".
    - `unknown`: "Medlemspris räknas när du betalar".
    - `idle` or `loading`: nothing.

- [ ] **Step 1: Implement `useMembershipLookups`**

- [ ] **Step 2: Implement `MembershipLine`**

- [ ] **Step 3: Wire it into `AwayGameForm`**

- Passenger `i` has a member seat when `firstPassengerWithEmail(emails)[i] === i` and its lookup is `known` with `member: true`. The total is the sum of `getParticipantPrice(memberSeat[i], youth, awayGame)`.
- Automatic "Ungdom", only for a passenger who is the first with their email:
  - When the lookup is `known` with `youth: true` and the booker hasn't set that box, set it with `form.setValue` and remember it as automatic.
  - When a box that was set automatically gets a lookup that is `known` with `youth: false`, clear it and forget it.
- "The booker has set the box" means the checkbox's `onCheckedChange` ran for that passenger. Key both "automatic" and "set by the booker" by `passengers.fields[i].id`, not by index.
- The payment window title shows `` `${awayGame.name}: ${payment.total} kr` `` from the mutation's result.

- [ ] **Step 4: Typecheck and lint**

Run: `pnpm exec tsc --noEmit && pnpm lint`
Expected: no errors

- [ ] **Step 5: Check it in the browser**

1. Copy `.env` from the main checkout. Add a `.claude/launch.json` entry that runs this worktree with `pnpm --dir <worktree> exec next dev -p 3011`, and start it with `preview_start`.
2. With a throwaway `pnpm script` that is not committed, seed the local database with:
   - an active trip with a bus;
   - a member with a current `REGULAR` membership;
   - a member with a current `YOUTH` membership.
3. On `/bortaresor/<id>`, check:
   a. The regular member's email shows "Medlem (medlemspris)", and the total is member price.
   b. The same email on passenger 2 shows "Inte medlem (medlemskapet gäller passagerare 1)", and passenger 2 counts at full price.
   c. The youth member's email ticks "Ungdom" and the total is youth member price. Changing to the regular member's email clears "Ungdom" again.
   d. With three passengers: passenger 2 has the youth member's email (Ungdom ticked automatically), and the booker ticks "Ungdom" on passenger 3 by hand. Remove passenger 2 (passenger 1 has no "Ta bort"). The former passenger 3, now passenger 2, keeps its tick. Changing its email to the regular member's email does not clear the tick, because it was set by hand.
   e. An unknown email shows "Inte medlem".
   f. "Anmäl" opens the payment window, and its title shows the server's total. Close it without paying.
4. Take a screenshot of a and b.

- [ ] **Step 6: Commit**

```bash
git add src/hooks/useMembershipLookups.ts src/components/common/AwayGameForm/MembershipLine.tsx src/components/common/AwayGameForm/AwayGameForm.tsx
git commit -m "Show each passenger's membership in the booking form and tick Ungdom from a youth membership"
```
