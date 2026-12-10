# Admin · Medlemmar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild `/admin/members` and `/admin/members/[id]` as design A. Add the "Visa" picker (active, earlier seasons, "Har inte förnyat efter …"), the membership and payment history, and name editing. Make admin-adding honorary only.

**Architecture:** Pure helpers live in `src/utils/adminMembers.ts`, with CSV basics in `src/utils/csv.ts`, and are unit-tested: payment matching, labels, search, CSV. Two server modules build the list rows and the member page data, and are tested against the testcontainer DB. The pages are rebuilt like the Bussresor pages, with Tailwind, the shadcn primitives, lucide icons and `@tanstack/react-table`. Filtering, sorting and paging happen on the client.

**Tech Stack:** Next.js 15 pages router, tRPC, Prisma (MariaDB), Tailwind + shadcn/ui, @tanstack/react-table, react-hook-form + zod, react-hot-toast, date-fns/date-fns-tz, vitest + testcontainers.

**Spec:** `docs/superpowers/specs/2026-12-10-admin-medlemmar-design.md`. Read it before each task. It holds the definitions, layouts and copy this plan refers to by section name ("Definitions", "Look", "Page 1", "Page 2", "Adding an honorary member").

## Global Constraints

- All UI copy is in Swedish, exactly as the spec writes it.
- Use the classes in the spec's "Look" section. Cards have no border, rounded corners and 16 px padding. Pages add no side padding of their own. Copy the patterns from `src/components/admin/Bussresor/` (`TripBuses`, `PassengerContactCard`, `PassengerList`, `PastTrips`).
- "Mobile" = below Tailwind `md`. Buttons and fields are at least `h-11`. At 375 px nothing scrolls sideways; the desktop tables are hidden on mobile.
- Desktop header actions use `hidden md:flex`. On mobile they move into a card with `md:hidden`, as `TripBuses` and `PassengerContactCard` do.
- The CSV is `Namn,Email,Telefon,Typ av medlemskap`, with `'` before the phone, the long type names from `friendlyMembershipNames`, and the file name `medlemslista.csv`.
- No new dependencies and no Prisma schema change. Icons come from `lucide-react`; no emoji.
- Don't change the public sign-up, Stripe, refunds, the WordPress sync, `/admin` or `getActiveMembers`/`getActiveMember`. `sendMemberLink` keeps using `getActiveMember`.
- Every new procedure is an `adminProcedure`.
- pnpm. Tests run against a MariaDB testcontainer, so Docker must be running: `pnpm test <file>`. Typecheck with `pnpm exec tsc --noEmit`, lint with `pnpm lint`.

## Review Focus

The suite is node-only, so the UI is checked in a browser (Task 7). These are the cases most likely to bite. Each is pinned by a test or a named browser check:

1. **An ended membership.** A member opened from "Har inte förnyat efter …" has no active membership. Their page opens without the two actions and shows the history. Task 3 test `opens a member whose membership has ended`; Task 6 browser step.
2. **A taken email.** Saving an email that another member has gives "E-postadressen används redan av en annan medlem." and changes nothing. Task 3 test `refuses an email another member has`.
3. **Phone search.** "0701740612", "070 174" and "174-06" find "070-174 06 12", and "anna 07" doesn't. Task 1 test `searches name, email and phone`.
4. **Old and stray payments.** Payments without `membershipId` from 2025 and 2026: the 2025 view shows the 2025 date, not 2026. A family member added by admin also carries the owner's older payments, and refunded payments stay SUCCEEDED; neither may be picked. Task 1 tests `matches old unlinked payments to the right season`, `only uses unlinked payments made while the membership was on sale` and `skips refunded payments`; Task 2 test `uses each season's own payment date`.
5. **CSV edge cases.** A comma or a quote in a name, and an empty phone, keep the columns in place. Task 1 test `builds the member CSV`.

---

### Task 1: Pure helpers for members and the CSV

**Files:**
- Create: `src/utils/csv.ts`
- Modify: `src/utils/passengerCsv.ts`: use `csvField` from `csv.ts` and re-export `downloadCsv` (`export { downloadCsv } from "./csv"`), so its importers don't change
- Create: `src/utils/adminMembers.ts`
- Test: `test/admin/member-helpers.test.ts` (and `test/admin/passenger-csv.test.ts` must still pass)

**Interfaces:**
- Produces (`src/utils/csv.ts`):
  - `csvField(value: string): string`: quotes only when the value contains `,`, `"`, `\n` or `\r`, and doubles quotes. This is today's `field` from `passengerCsv.ts`, moved.
  - `downloadCsv(content: string, fileName: string): void`, moved unchanged.
- Produces (`src/utils/adminMembers.ts`):
  - `TYPE_ORDER: MembershipType[]` = `["REGULAR", "YOUTH", "FAMILY", "HONORARY"]`
  - `typeLabel(type: MembershipType): "Ordinarie" | "Ungdom" | "Familj" | "Heders"`
  - `TYPE_CHIP: Record<MembershipType, string>`: the chip classes from the spec's "Look" (blue, orange, teal, yellow)
  - `type MatchablePayment = { id: string; stripePaymentId: string; createdAt: Date; membershipId: string | null; refunded: boolean }`
  - `matchPayments<P extends MatchablePayment>(memberships: { id: string; type: MembershipType; startDate: Date; endDate: Date }[], payments: P[]): Map<string, P | null>`. Follows the spec's "Payment for a membership" rule: dedupe card payments by `stripePaymentId` (not `admin-comp-` ones), linked first (not refunded, then newest), then unlinked ones that aren't refunded and fall in `[startDate, endDate]`, oldest first. There is a key for every membership. The caller passes only SUCCEEDED payments.
  - `formatSwedishDate(date: Date): string`: `formatSwedishTime(date, "d MMM yyyy", { locale: sv }).replace(".", "")` ("1 feb 2025"), as the trip pages do. `formatSwedishTime` is in `~/utils/formatSwedishTime`.
  - `formatKronor(ore: number): string`: `25000` → `"250 kr"`, `12345` → `"123,45 kr"`. Use `Intl.NumberFormat("sv-SE", { maximumFractionDigits: 2 })`, then a normal space and `kr`.
  - `paymentText(payment: { amount: number; stripePaymentId: string; refunded: boolean } | null, type: MembershipType): string`
  - `memberMatchesSearch(row: { name: string; email: string; phone: string }, query: string): boolean`
  - `type CsvMember = { name: string; email: string; phone: string; type: MembershipType }`
  - `buildMemberCsv(rows: CsvMember[]): string`: the header plus rows in the given order, joined by `\n`, with no trailing newline.
  - Import `MembershipType` from `~/generated/prisma/browser` and `friendlyMembershipNames` from `~/server/utils/membership`. The file runs on the client too.

- [ ] **Step 1: Write the failing tests** in `test/admin/member-helpers.test.ts`:

```ts
const m25 = { id: "m25", type: "REGULAR" as const, startDate: new Date("2025-01-01"), endDate: new Date("2025-12-31") };
const m26 = { id: "m26", type: "FAMILY" as const, startDate: new Date("2026-01-01"), endDate: new Date("2026-12-31") };
const hon = { id: "hon", type: "HONORARY" as const, startDate: new Date("2025-01-01"), endDate: new Date("2099-12-31") };
const pay = (id: string, at: string, membershipId: string | null = null, refunded = false, stripePaymentId = `pi_${id}`) =>
  ({ id, stripePaymentId, createdAt: new Date(at), membershipId, refunded });
const p25 = pay("p25", "2025-02-01");
const p26 = pay("p26", "2026-03-01");

it("matches old unlinked payments to the right season", () => {
  const map = matchPayments([m26, hon, m25], [p26, p25]);
  expect(map.get("m25")?.id).toBe("p25");
  expect(map.get("m26")?.id).toBe("p26");
  expect(map.get("hon")).toBeNull();
});
it("prefers a linked payment and never reuses one", () => {
  const map = matchPayments([m25, m26], [pay("pl", "2026-03-14", "m26"), p25, p26]);
  expect(map.get("m26")?.id).toBe("pl");
  expect(map.get("m25")?.id).toBe("p25");
  expect(matchPayments([hon], [p25]).get("hon")).toBeNull(); // honorary never takes an unlinked payment
  expect(matchPayments([m25], [pay("x", "2025-03-01", "other")]).get("m25")).toBeNull(); // linked elsewhere
});
it("only uses unlinked payments made while the membership was on sale", () => {
  expect(matchPayments([m25], [p26]).get("m25")).toBeNull(); // after 2025 ended
  expect(matchPayments([m26], [p25]).get("m26")).toBeNull(); // the owner's 2025 payment on a new family member
});
it("skips refunded payments", () => {
  expect(matchPayments([m25], [pay("r", "2025-02-01", null, true)]).get("m25")).toBeNull();
  expect(matchPayments([m26], [pay("old", "2026-02-01", "m26", true), pay("new", "2026-01-15", "m26")]).get("m26")?.id).toBe("new");
  expect(matchPayments([m26], [pay("a", "2026-02-01", "m26"), pay("b", "2026-04-01", "m26")]).get("m26")?.id).toBe("b");
});
it("counts a card payment once, admin rows one by one", () => {
  const twice = matchPayments([m25, { ...m25, id: "m25b" }], [pay("a", "2025-02-01", null, false, "pi_same"), pay("b", "2025-02-01", null, false, "pi_same")]);
  expect([...twice.values()].filter(Boolean)).toHaveLength(1);
  const admin = matchPayments([m25, m26], [pay("c1", "2025-02-01", null, false, "admin-comp-o"), pay("c2", "2026-02-01", null, false, "admin-comp-o")]);
  expect(admin.get("m25")?.id).toBe("c1");
  expect(admin.get("m26")?.id).toBe("c2");
});
it("labels types, amounts and payments", () => {
  expect(TYPE_ORDER.map(typeLabel)).toEqual(["Ordinarie", "Ungdom", "Familj", "Heders"]);
  expect(formatKronor(25000)).toBe("250 kr");
  expect(formatKronor(0)).toBe("0 kr");
  expect(formatKronor(12345)).toBe("123,45 kr");
  expect(paymentText({ amount: 40000, stripePaymentId: "pi_1", refunded: false }, "FAMILY")).toBe("400 kr · Stripe");
  expect(paymentText({ amount: 0, stripePaymentId: "admin-comp-x", refunded: false }, "HONORARY")).toBe("0 kr · Admin");
  expect(paymentText({ amount: 25000, stripePaymentId: "pi_2", refunded: true }, "REGULAR")).toBe("250 kr · Stripe · Återbetald");
  expect(paymentText(null, "HONORARY")).toBe("Hedersmedlem");
  expect(paymentText(null, "REGULAR")).toBe("Ingen betalning hittad");
  expect(formatSwedishDate(new Date("2025-02-01T12:00:00Z"))).toBe("1 feb 2025");
  expect(formatSwedishDate(new Date("2026-03-14T12:00:00Z"))).toBe("14 mars 2026");
});
it("searches name, email and phone", () => {
  const row = { name: "Anna Lindqvist", email: "anna.lindqvist@example.com", phone: "070-174 06 12" };
  expect(memberMatchesSearch(row, "")).toBe(true);
  expect(memberMatchesSearch(row, " lindq ")).toBe(true);
  expect(memberMatchesSearch(row, "ANNA.L")).toBe(true);
  expect(memberMatchesSearch(row, "0701740612")).toBe(true);
  expect(memberMatchesSearch(row, "070 174")).toBe(true);
  expect(memberMatchesSearch(row, "174-06")).toBe(true);
  expect(memberMatchesSearch(row, "anna 07")).toBe(false);
  expect(memberMatchesSearch(row, "kalle")).toBe(false);
});
it("builds the member CSV", () => {
  expect(buildMemberCsv([
    { name: "Svensson, Anna", email: "a@x.se", phone: "070-1", type: "FAMILY" },
    { name: 'Bo "B" Ek', email: "b@x.se", phone: "", type: "HONORARY" }
  ])).toBe(
    "Namn,Email,Telefon,Typ av medlemskap\n" +
    "\"Svensson, Anna\",a@x.se,'070-1,Familjemedlemskap\n" +
    "\"Bo \"\"B\"\" Ek\",b@x.se,',Hedersmedlemskap"
  );
});
```

- [ ] **Step 2: Run it and see it fail.** Run `pnpm test test/admin/member-helpers.test.ts`. Expected: FAIL, because the modules don't exist yet.
- [ ] **Step 3: Implement `csv.ts`, then `adminMembers.ts`.** In `adminMembers.ts`, `memberMatchesSearch` works like this:
  - Trim and lower-case the query; an empty query matches.
  - The name and email match if they contain the query.
  - The phone matches only when the query contains a digit and, with spaces and dashes removed, consists only of digits and `+`. Compare it against the phone with spaces and dashes removed.
- [ ] **Step 4: Run the tests and see them pass.** Run `pnpm test test/admin/member-helpers.test.ts test/admin/passenger-csv.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add src/utils/csv.ts src/utils/passengerCsv.ts src/utils/adminMembers.ts test/admin/member-helpers.test.ts
git commit -m "Add member helpers: payment matching, labels, search and CSV"
```

### Task 2: Member list and seasons on the server

**Files:**
- Create: `src/server/utils/admin/memberList.ts`
- Modify: `src/utils/zodSchemas.ts`: add `memberListViewSchema`
- Modify: `src/server/api/routers/admin.ts`: add `getMemberSeasons` and `getMemberList`
- Modify: `test/helpers/factories.ts`: add `createHonoraryMembership` and `createMemberWith`
- Test: `test/admin/member-list.test.ts`

**Interfaces:**
- Consumes: `matchPayments` (Task 1).
- Produces:
  - `memberListViewSchema = z.discriminatedUnion("kind", [z.object({ kind: z.literal("active") }), z.object({ kind: z.literal("season"), wordpressId: z.string().min(1) }), z.object({ kind: z.literal("notRenewed"), wordpressId: z.string().min(1) })])`, and `type MemberListView = z.infer<typeof memberListViewSchema>`.
  - `type MemberSeason = { wordpressId: string; name: string; endDate: Date; ended: boolean }`
  - `type MemberListRow = { id: string; name: string; email: string; phone: string; type: MembershipType; membershipName: string; isFamilyOwner: boolean; familyName: string | null; becameMemberAt: Date | null }`
  - `getMemberSeasons(prisma: PrismaClient, now?: Date): Promise<MemberSeason[]>`: non-honorary memberships grouped by `wordpressId`, newest `endDate` first.
  - `getMemberList` builds payments as `MatchablePayment` (refunded = any `StripeRefund` with status `REFUNDED` whose `originalPaymentId` is the payment) and uses `matchPayments`. Use the same `PrismaClient` type as `getRewindTrips` in `src/server/utils/admin/rewindTrips.ts`.
  - `getMemberList(prisma: PrismaClient, view: MemberListView, now?: Date): Promise<MemberListRow[]>`. Follows the spec's "Definitions" for each view, row membership, family owner and family name, and Blev medlem. Filtering by type and sorting happen on the client, so return rows in any order.
  - Router: `admin.getMemberSeasons` (query, no input) and `admin.getMemberList` (query, input `memberListViewSchema`).
  - In `test/helpers/factories.ts`:
    - `createHonoraryMembership(opts?: { startDate?: Date; endDate?: Date; name?: string; wordpressId?: string })`. Defaults: start one month ago, end in ten years, `name: "Hedersmedlemskap"`, `price: 0`.
    - `createMemberWith(opts: { email?: string; firstName?: string; lastName?: string; phone?: string; familyOwnerId?: string; memberships: { membership: Membership; paidAt?: Date; linked?: boolean; adminComp?: boolean; amount?: number; refunded?: boolean }[] })`. It creates the member, connects each membership, and for each `paidAt` creates a SUCCEEDED `StripePayment`:
      - `stripePaymentId`: `admin-comp-…` when `adminComp`, otherwise `pi_…`.
      - `amount`: the given amount, otherwise 0 when `adminComp`, otherwise `membership.price`.
      - `membershipId`: set only when `linked !== false`.
      - `createdAt`: `paidAt`.
      - When `refunded`: a `StripeRefund` with status `REFUNDED`, `originalPaymentId` the payment's `id`, connected to the member, and the membership is **not** connected (the dashboard-refund webhook disconnects it). Don't set the refund's `createdAt`: `test/setup/hooks.ts:48` fails any refund whose `updatedAt` differs from `createdAt`.

- [ ] **Step 1: Write the failing tests** in `test/admin/member-list.test.ts`. Use `createSeason` for 2025 (ended: `createExpiredSeason`) and 2026, plus `createHonoraryMembership`:
  - `is only available to admins`: `userCaller().admin.getMemberList({ kind: "active" })` rejects with `{ code: "UNAUTHORIZED" }`.
  - `lists active members, honorary included`:
    - A 2026 REGULAR member (paid, linked), a 2026 family owner plus one family member, and an honorary member without a payment.
    - Expect four rows. The family owner has `isFamilyOwner: true` and `familyName: <owner lastName>`. The other family member has `isFamilyOwner: false` and the same `familyName`.
    - The honorary row has `type: "HONORARY"` and `becameMemberAt: null`.
  - `uses each season's own payment date`:
    - One member with 2025 REGULAR and 2026 REGULAR, both paid unlinked. Pay 2025 one month after the expired season's `startDate`, and 2026 one week after the current season's `startDate` (the factory seasons' dates are relative to now, and payments outside a season's dates are ignored).
    - The `{ kind: "season", wordpressId: <2025> }` row has the 2025 payment date as `becameMemberAt` and `membershipName` "Medlemskap 2025".
    - The active row has the 2026 payment date.
  - `ignores honorary rows that share a season's id`: an honorary membership created with the 2025 season's `wordpressId`, and a member who holds only that. The 2025 season view and the not-renewed view don't list them, and `getMemberSeasons()` still has one 2025 entry.
  - `lists who didn't renew after a season`:
    - A has 2025 only, so A is in the list.
    - B has 2025 and 2026, so B is out.
    - C has 2025 and a future season (`createSeason({ startDate: addMonths(now, 2), endDate: addMonths(now, 14), name: "Medlemskap 2027" })`), so C is out.
    - Expect exactly `[A.id]` for `{ kind: "notRenewed", wordpressId: <2025> }`.
  - `returns seasons newest first, without honorary`: `getMemberSeasons()` gives `[{ name: "Medlemskap 2026", ended: false }, { name: "Medlemskap 2025", ended: true }]` (`toMatchObject`), and no honorary entry.
- [ ] **Step 2: Run it and see it fail.** Run `pnpm test test/admin/member-list.test.ts`. Expected: FAIL, because the procedures don't exist yet.
- [ ] **Step 3: Add the factories, the schema, `memberList.ts` and the two procedures.**
  - `getMemberList` loads members with `memberships` (all of them), `familyMemberShipOwner: { select: { lastName: true } }` and `stripePayments` where `status: SUCCEEDED`.
  - The `where` clause per view:
    - active: `memberships: { some: { startDate: { lte: now }, endDate: { gte: now } } }`.
    - season: `memberships: { some: { wordpressId, type: { not: "HONORARY" } } }`; the row membership is the non-honorary one with that `wordpressId`.
    - notRenewed: the season clause plus `NOT: { memberships: { some: { endDate: { gte: now } } } }`.
  - `familyName` is the member's own `lastName` when they are the owner (FAMILY row membership and no owner id). Otherwise it is the owner's `lastName`. It is null when the row membership isn't FAMILY.
- [ ] **Step 4: Run the tests and see them pass.** Run `pnpm test test/admin/member-list.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add src/server/utils/admin/memberList.ts src/utils/zodSchemas.ts src/server/api/routers/admin.ts test/helpers/factories.ts test/admin/member-list.test.ts
git commit -m "Admin member list by season, with a not-renewed view"
```

### Task 3: Member page data and saving contact details

**Files:**
- Create: `src/server/utils/admin/getMemberDetails.ts`
- Modify: `src/server/api/routers/admin.ts`: `getMemberById` uses it; `updateMember` saves the name too and refuses a taken email
- Modify: `src/utils/zodSchemas.ts`: `updateMemberSchema`
- Test: `test/admin/member-page.test.ts`

**Interfaces:**
- Consumes: `matchPayments`, `paymentText` (Task 1); `createMemberWith`, `createHonoraryMembership` (Task 2).
- Produces:
  - `type MembershipHistoryRow = { membershipId: string; name: string; type: MembershipType; payment: string; date: Date }`. `payment` is `paymentText(...)`. `date` is the payment's `createdAt`, otherwise the membership's `startDate`.
  - `type MemberDetails = { id: string; firstName: string; lastName: string; name: string; email: string; phone: string; token: string; ownerId: string; isFamilyOwner: boolean; familyName: string | null; activeMembership: { name: string; type: MembershipType; becameMemberAt: Date | null } | null; familyMembers: { id: string; name: string; email: string; phone: string; isOwner: boolean }[] | null; history: MembershipHistoryRow[] }`
    - `ownerId` is `familyMemberShipOwnerId ?? id`, as today.
    - `familyMembers` is set only when the active membership is FAMILY: everyone except the viewed member who holds the owner's current FAMILY membership, the owner included. That is the set `addFamilyMember` counts against the limit (`src/server/utils/admin/addFamilyMember.ts:53-59`). Don't copy `extractFamilyMembers`, which also lists people linked in earlier seasons.
    - `history` has one row per held membership, plus one row per refunded payment whose `membershipId` names a membership the member no longer holds (load those memberships by id). Newest `endDate` first.
  - `getMemberDetails(prisma: PrismaClient, id: string, now?: Date): Promise<MemberDetails | null>`. There is no active-membership filter. Payments are SUCCEEDED ones including `stripeRefunds`; refunded means any refund with status `REFUNDED`.
  - `admin.getMemberById` returns `MemberDetails`, or `NOT_FOUND` when null.
  - `updateMemberSchema = z.object({ id: z.string(), firstName: z.string().trim().min(1, { message: "Ange förnamn" }), lastName: z.string().trim().min(1, { message: "Ange efternamn" }), email: z.string().trim().toLowerCase().email({ message: "Felaktig email" }), phone: z.string().trim() })`
  - `admin.updateMember`:
    - If another member has the email, throw `TRPCError({ code: "CONFLICT", message: "E-postadressen används redan av en annan medlem." })`.
    - Otherwise update all four fields.

- [ ] **Step 1: Write the failing tests** in `test/admin/member-page.test.ts`:
  - `opens a member whose membership has ended`:
    - A member with only 2025 REGULAR (paid, linked).
    - `getMemberById` resolves with `activeMembership: null` and `familyMembers: null`.
    - `history` is `[{ name: "Medlemskap 2025", type: "REGULAR", payment: "250 kr · Stripe" }]` (`toMatchObject`).
  - `shows admin-added and refunded payments, newest first`:
    - 2025 REGULAR paid and `refunded` (so no longer held), and 2026 FAMILY `adminComp`.
    - `history.map(h => h.payment)` is `["0 kr · Admin", "250 kr · Stripe · Återbetald"]`.
  - `gives an honorary member without a payment no date`:
    - `activeMembership` is `{ type: "HONORARY", becameMemberAt: null }`.
    - `history[0].payment` is `"Hedersmedlem"`, and `history[0].date` equals the membership's `startDate`.
  - `lists the family for a family member, owner marked`:
    - Owner plus two members on 2026 FAMILY, viewed as one of the members.
    - `familyMembers` has 2 entries, and only the owner has `isOwner: true`.
    - `isFamilyOwner` is false, and `familyName` is the owner's last name.
  - `leaves out family members who didn't renew`:
    - Owner and member A on 2026 FAMILY. Member B has the owner as family owner but holds only 2025 FAMILY.
    - Viewed as the owner, `familyMembers` is just A.
  - `saves name, email and phone`:
    - `updateMember({ id, firstName: "Anna-Karin", lastName: "Ek", email: "NY@Test.se", phone: "" })`.
    - The DB row has those values, with the email `ny@test.se`.
  - `refuses an email another member has`:
    - The call rejects with `{ code: "CONFLICT", message: "E-postadressen används redan av en annan medlem." }`.
    - The member's row is unchanged, the name included.
  - `is only available to admins`:
    - `userCaller().admin.getMemberById({ id })` and `.updateMember(...)` reject with `UNAUTHORIZED`.
- [ ] **Step 2: Run it and see it fail.** Run `pnpm test test/admin/member-page.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `getMemberDetails.ts` and update the two procedures and the schema.** Task 6 rewrites the old `[id].tsx` and `FamilyMembers.tsx`. Until then keep them compiling **and working** with the smallest changes:
  - `activeMembership` is nullable: use `?.`. Its `type` is a `MembershipType`, so compare against `"FAMILY"`. Show `becameMemberAt` only when it isn't null.
  - The form validates against `updateMemberSchema`, which now requires the names. Add `firstName` and `lastName` to its default values and to the `updateMember` call, or every save fails validation silently.
  - Adapt `FamilyMembers.tsx` to the new `familyMembers` shape.
- [ ] **Step 4: Run the tests and see them pass.** Run `pnpm test test/admin/member-page.test.ts && pnpm exec tsc --noEmit`. Expected: PASS, no type errors.
- [ ] **Step 5: Commit**

```bash
git add src/server/utils/admin/getMemberDetails.ts src/server/api/routers/admin.ts src/utils/zodSchemas.ts src/pages/admin/members src/components/admin/Members test/admin/member-page.test.ts
git commit -m "Member page data for any member, with history and name editing"
```

### Task 4: Adding is honorary only

**Files:**
- Modify: `src/utils/zodSchemas.ts`: `adminAddMemberSchema`
- Modify: `src/server/api/routers/admin.ts`: `getAvailableMemberships` and `addMember`; remove the imports that become unused
- Create: `src/components/admin/Medlemmar/AddHonoraryMemberDialog.tsx`
- Delete: `src/components/admin/MemberTable/AddMemberModal.tsx`
- Modify: `src/pages/admin/members/index.tsx`: use the new dialog until Task 5 rewrites the page
- Modify: `test/helpers/factories.ts`: `adminAddMemberInput` builds the new input
- Modify: `test/membership/admin.test.ts`
- Modify: `test/accounts/payer.test.ts`: two backfill tests create data through `admin.addMember`

**Interfaces:**
- Consumes: `createHonoraryMembership`, `createMemberWith` (Task 2).
- Produces:
  - `adminAddMemberSchema = z.object({ firstName, lastName, email, phone, membershipId })`. The fields have today's messages; `membershipType` and `additionalMembers` are removed.
  - `admin.getAvailableMemberships`: today's query with `type: "HONORARY"` added.
  - `admin.addMember`:
    - Unknown membership → `NOT_FOUND`.
    - Not HONORARY → `BAD_REQUEST` "Bara hedersmedlemskap kan läggas till här".
    - Not on sale → today's `BAD_REQUEST`.
    - Then `findOrCreateMember`. If the member already holds that membership (same membership `id`, not `wordpressId`) → `BAD_REQUEST` "Har redan detta medlemskap".
    - Then, in one transaction, an `admin-comp-<memberId>` payment (amount 0, SUCCEEDED, `membershipId`, the member connected) and the membership connected to the member.
    - Then `sendMemberConfirmationEmail`.
  - `adminAddMemberInput(membership, overrides?)` returns the new shape.
  - `AddHonoraryMemberDialog({ triggerClassName }: { triggerClassName?: string })`: the trigger is the primary button "Lägg till hedersmedlem" with the UserPlus icon, `h-11`. On success it invalidates `admin.getMemberList` and `admin.getMemberSeasons`. Contents follow the spec's "Adding an honorary member".

- [ ] **Step 1: Update the tests.** In `test/membership/admin.test.ts`:
  - Delete:
    - `adds a whole family linked to the owner`
    - `requires at least one family member`
    - `rejects a member who already has another membership this season`
    - `rejects more than four family members`
    - `rejects duplicate emails within a family`
    - `rejects family emails that only differ in case`
    - `moves a member from last season's family straight away`
  - Change:
    - `only offers memberships for the current season` → `only offers honorary memberships that are on sale`. Set up a season, a current honorary and an expired honorary. Expect only the current honorary's id.
    - `activates a membership straight away…` → use a current honorary membership. Keep the same assertions.
    - `rejects a membership that isn't on sale` → use an expired honorary membership.
    - `rejects a member who already has this membership` → use a current honorary membership.
  - Add:
    - `refuses a membership that isn't honorary`: a 2026 REGULAR gives `BAD_REQUEST` "Bara hedersmedlemskap kan läggas till här", and `prisma.member.count()` stays 0.
    - `makes an existing member honorary without changing their details`:
      - A 2026 REGULAR member already exists.
      - Add honorary with the same email but another name and phone.
      - Expect both memberships, with the name and phone unchanged.
  - Keep the `admin: add family member to an existing family` block unchanged.
  - In `test/accounts/payer.test.ts`, the backfill must still handle admin-added rows already in production, so keep both tests' expectations and change only how the data is made:
    - `uses the member's own email for an admin-added membership with one member`: add through `admin.addMember` with a current honorary membership instead of `regular`.
    - `leaves an admin-added family payment empty`: admin can no longer add a family, so create the rows directly. Use the season's `family` membership, two members connected to it, and one `admin-comp-<ownerId>` payment (amount 0, SUCCEEDED, `membershipId`, `payerEmail: null`) connected to both members.
- [ ] **Step 2: Run them and see them fail.** Run `pnpm test test/membership/admin.test.ts`. Expected: `only offers honorary memberships that are on sale` and `refuses a membership that isn't honorary` FAIL. The other changed tests may already pass on today's code; that's fine.
- [ ] **Step 3: Implement the schema, the procedures, the dialog, the page swap and the deletion.** In the dialog:
  - The membership block uses `rounded-lg border border-slate-700 bg-slate-900 p-3`, with a yellow chip-coloured circle and Star icon, the name, and "Utan betalning".
  - When there are several memberships, a `Select` labelled "Medlemskap" replaces the block. With exactly one, set `membershipId` in the form when the data arrives, since there is no field to show "Välj medlemskap".
  - Toasts follow the spec. Keep `captureException` for unknown errors, as `AddMemberModal` does today.
- [ ] **Step 4: Run the tests and see them pass.** Run `pnpm test test/membership/admin.test.ts test/accounts/payer.test.ts && pnpm exec tsc --noEmit && pnpm lint`. Expected: PASS, no errors.
- [ ] **Step 5: Commit**

```bash
git add -A src/utils/zodSchemas.ts src/server/api/routers/admin.ts src/components/admin/Medlemmar src/components/admin/MemberTable src/pages/admin/members/index.tsx test/helpers/factories.ts test/membership/admin.test.ts test/accounts/payer.test.ts
git commit -m "Admin adds honorary members only"
```

### Task 5: List page `/admin/members`

**Files:**
- Modify (rewrite): `src/pages/admin/members/index.tsx`
- Create: `src/components/admin/Medlemmar/MemberOverview.tsx`
- Create: `src/components/admin/Medlemmar/MemberList.tsx`
- Create: `src/components/admin/Medlemmar/DownloadMemberListCsv.tsx`
- Delete: the rest of `src/components/admin/MemberTable/` (`MemberTable.tsx`, `Columns.tsx`, `DownloadMemberListButton.tsx`)

**Interfaces:**
- Consumes:
  - Task 1: `typeLabel`, `TYPE_ORDER`, `TYPE_CHIP`, `memberMatchesSearch`, `buildMemberCsv`, `downloadCsv`, `formatSwedishDate`.
  - Task 2: `admin.getMemberSeasons`, `admin.getMemberList`, `MemberListRow`.
  - Task 4: `AddHonoraryMemberDialog`.
- Produces:
  - The page owns `view: MemberListView` (default `{ kind: "active" }`), `type: MembershipType | "ALL"` and `query: string`. It computes `viewLabel` and the rows left after type and search.
  - `MemberOverview({ rows, viewLabel, type, onTypeChange, children }: { rows: MemberListRow[]; viewLabel: string; type: MembershipType | "ALL"; onTypeChange: (t: MembershipType | "ALL") => void; children?: ReactNode })`. It counts from all rows in the view, and renders `children` at the bottom with `md:hidden` behind a divider.
  - `MemberList({ rows, searching, toolbar, resetKey }: { rows: MemberListRow[]; searching: boolean; toolbar: ReactNode; resetKey: string })`. It owns sorting and paging (25), and goes back to page 1 when `resetKey` changes.
  - `DownloadMemberListCsv({ rows, className }: { rows: MemberListRow[]; className?: string })`: an outline button with the Download icon, "Ladda ner medlemslista". It sorts by name (`sv`) and downloads `medlemslista.csv`.

- [ ] **Step 1: Rewrite the page.**
  - Header per the spec's "Page 1": the desktop actions are `DownloadMemberListCsv` and `AddHonoraryMemberDialog`.
  - `MemberOverview` gets the same two actions as `children`, with "Lägg till hedersmedlem" first and both full width.
  - Then the "Medlemslista" card holding `MemberList`, whose `toolbar` is the Sök input and the Visa `Select`.
  - Visa options and labels per the spec. The select value is `"active"`, `"season:<id>"` or `"notRenewed:<id>"`.
  - `resetKey` = `` `${viewValue}|${type}|${query}` ``.
- [ ] **Step 2: Build `MemberOverview`.**
  - The heading is "<n> medlemmar" ("1 medlem"), with the view label on the right.
  - The five tiles go in `grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2` and are `<button aria-pressed>`.
  - The Familj tile's sub-line is "<k> familjer" ("1 familj"), where k counts the FAMILY rows with `isFamilyOwner`.
  - Then "Klicka på en typ för att bara visa dem.".
- [ ] **Step 3: Build `MemberList`** with `useReactTable`, mirroring `PassengerList` (25 per page, a search above, the mobile "Sortera" select, `aria-sort` on headers):
  - Sorting ids: `name` (`sv`), `type` (`TYPE_ORDER` index, then name) and `becameMemberAt`. For `becameMemberAt`, return `getTime()` or `undefined` from the accessor and set `sortUndefined: "last"`, so rows without a date come last in both directions (TanStack reverses a custom sort function for descending). Default `[{ id: "name", desc: false }]`.
  - Dates use `formatSwedishDate`.
  - Desktop table columns per the spec. The whole row is clickable (`router.push`), and the name is a `Link`.
  - Below `md`: row cards and a "Sortera" `Select` with the values `name-asc`, `since-desc`, `since-asc`, `type-asc` and the spec's labels.
  - Footer: "Visar a–b av n" or "<n> träffar" / "1 träff" when searching, plus "Föregående"/"Nästa".
  - An empty result shows "Inga medlemmar matchar.".
- [ ] **Step 4: Build `DownloadMemberListCsv` and delete the old `MemberTable/` files.**
- [ ] **Step 5: Check.** Run `pnpm exec tsc --noEmit && pnpm lint`. Expected: no errors. Then, in the browser at 375, 768 and 1280 px, with members in two seasons, a family, honorary members and someone who didn't renew:
  - Each Visa option shows the right rows and counts, and the tiles filter (Heders included).
  - Phone search with and without spaces (Review Focus 3).
  - Sorting and paging on desktop, and with the mobile "Sortera".
  - The mobile actions sit at the bottom of the overview card, and nothing scrolls sideways.
  - The CSV opens in a spreadsheet with a comma in a name and stays in columns (Review Focus 5).
  - Adding an honorary member updates the list and the counts without a reload.
- [ ] **Step 6: Commit**

```bash
git add -A src/pages/admin/members/index.tsx src/components/admin/Medlemmar src/components/admin/MemberTable
git commit -m "Rebuild the admin member list"
```

### Task 6: Member page `/admin/members/[id]`

**Files:**
- Modify (rewrite): `src/pages/admin/members/[id].tsx`
- Create: `src/components/admin/Medlemmar/MemberContactCard.tsx`
- Create: `src/components/admin/Medlemmar/FamilyCard.tsx`
- Create: `src/components/admin/Medlemmar/MembershipHistoryCard.tsx`
- Delete: `src/components/admin/Members/FamilyMembers.tsx` (and the folder)

**Interfaces:**
- Consumes:
  - Task 1: `typeLabel`, `TYPE_CHIP`, `formatSwedishDate`.
  - Task 3: `admin.getMemberById` → `MemberDetails`, `admin.updateMember`.
  - Existing: `admin.sendMemberLink`, `admin.addFamilyMember`, `addFamilyMemberSchema`, `MAX_FAMILY_MEMBERS`.
- Produces:
  - `MemberContactCard({ member, onSaved, children }: { member: MemberDetails; onSaved: () => void; children?: ReactNode })`: the form from the spec. `children` render after the button with `flex flex-col gap-2 md:hidden`, as in `PassengerContactCard`.
  - `FamilyCard({ member, onChanged }: { member: MemberDetails; onChanged: () => void })`: rendered only when `member.familyMembers` isn't null.
  - `MembershipHistoryCard({ history }: { history: MembershipHistoryRow[] })`

- [ ] **Step 1: Rewrite the page.**
  - Header and meta line per the spec's "Page 2". In the meta line, format the date with `formatSwedishDate` and the time with `formatSwedishTime(date, "HH:mm")` separately, as `src/pages/admin/events/[id]/[participant].tsx` does.
  - "Medlemmen finns inte." on `NOT_FOUND`. Don't retry that error (`retry: (count, error) => error.data?.code !== "NOT_FOUND" && count < 3`), or the page shows "Laddar..." for seconds first.
  - The desktop actions are shown only when `activeMembership` isn't null.
  - Cards: `MemberContactCard` and `FamilyCard` in `grid gap-4 md:grid-cols-2 md:items-start`, then `MembershipHistoryCard`.
  - On mobile the actions are passed as `MemberContactCard` children, only for an active member.
- [ ] **Step 2: Build `MemberContactCard`.** Use react-hook-form with `updateMemberSchema`. Reset when `member` changes. The four fields always show, with labels above. One "Spara ändringar" button (`size="lg"`, `md:w-fit`) is disabled until the form is dirty or while saving. Toasts per the spec; on a `TRPCClientError` with code `CONFLICT`, show its message. After saving, refetch the member and invalidate `admin.getMemberList` (queries are cached for 60 s, so the list would show the old name).
- [ ] **Step 3: Build `FamilyCard`.**
  - Heading "Familj <familyName>", with "<n> av 4 familjemedlemmar" on the right (n = `familyMembers.length`).
  - Rows per the spec: an "Ägare" chip on the owner only, and an "Öppna" button link on every row.
  - When n < `MAX_FAMILY_MEMBERS`, an outline "Lägg till familjemedlem" opens today's dialog: the same fields and toasts, a full-width "Lägg till" button, and then `onChanged()`.
- [ ] **Step 4: Build `MembershipHistoryCard`.** A desktop table in `rounded-md border border-slate-600`, and mobile row cards, per the spec. Dates use `formatSwedishDate`.
- [ ] **Step 5: Check.** Run `pnpm exec tsc --noEmit && pnpm lint && grep -rn "admin/Members/\|MemberTable" src`. Expected: no errors, and the grep prints nothing. Then, in the browser at 375 and 1280 px:
  - A family owner, a family member, an honorary member and a member from "Har inte förnyat" (Review Focus 1).
  - Save a new name.
  - Save a taken email: the error toast appears and nothing changes (Review Focus 2).
  - Fill in an empty phone.
  - Add a family member up to 4.
  - On mobile, the actions sit inside the contact card.
- [ ] **Step 6: Commit**

```bash
git add -A 'src/pages/admin/members/[id].tsx' src/components/admin/Medlemmar src/components/admin/Members
git commit -m "Rebuild the admin member page with history and name editing"
```

### Task 7: Whole-branch check

**Files:** none new.

- [ ] **Step 1: Run everything.** Run `pnpm exec tsc --noEmit && pnpm lint && pnpm test`. Expected: all pass.
- [ ] **Step 2: Walk both pages and the dialog in a browser** at 375, 768 and 1280 px. Tick off the spec's "Must keep" list and the five Review Focus items. Where something doesn't match the spec, note it rather than quietly changing the spec's behaviour. If no logged-in admin browser session is available, say so in the report instead of skipping silently.
