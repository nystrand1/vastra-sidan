# Admin · Bortaresor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild `/admin/events`, `/admin/events/[id]` and `/admin/events/[id]/[participant]` as design B (upcoming trips as cards, cancelled trips hidden by default, 12-bus support, mobile layouts), and make trips deleted in WordPress inactive.

**Architecture:** Pure helpers (dates, bus order, labels, CSV) live in `src/utils/` and are unit-tested. The two admin queries gain `active`, `sport`, seat counts and natural bus order. The pages are rebuilt with Tailwind, the existing shadcn primitives, lucide icons and `@tanstack/react-table`. Mobile card lists render from the same table rows as the desktop tables. The sync fetches every WordPress page, then deactivates trips that are missing.

**Tech Stack:** Next.js 15 pages router, tRPC, Prisma (MariaDB), Tailwind + shadcn/ui, @tanstack/react-table, react-hook-form + zod, react-hot-toast, date-fns/date-fns-tz, Apollo (WordPress GraphQL), vitest + msw + testcontainers.

**Spec:** `docs/superpowers/specs/2026-12-09-admin-bussresor-design.md`. Read it before each task; it holds the exact layouts, copy and definitions this plan refers to by section name.

## Global Constraints

- All UI copy in Swedish, exactly as written in the spec (e.g. "Ladda ner passagerarlista", "Lägg till passagerare", "Alla passagerare", "X/Y anmälda", "Inställd", "Visa"/"Dölj", "Föregående"/"Nästa", "Byt buss", "Byt till <bus>", "Skicka bekräftelsemail", "Spara ändringar").
- No status badges on the overview cards or the trip page.
- "Mobile" = below Tailwind `md` (768 px). Buttons and form controls at least 44 px tall (`h-11`) on every screen. No horizontal scrolling at 375 px except inside the desktop tables, which are hidden on mobile.
- Seats taken = `bus._count.passengers` (seat-holding); passengers listed/counted = paid passengers with a bus. Full = seats taken ≥ seats.
- Bus order is natural everywhere (`compareBusNames`, Task 1).
- Sport is shown only when `VastraEvent.sport` is set; never guessed.
- Upcoming = departure day (Europe/Stockholm) is today or later (`isUpcoming`, Task 1).
- CSV columns, order, "Ja"/"Nej", the `'` before the phone, and the file name `<title>-passagerarlista.csv` stay exactly as today.
- No new dependencies. Icons from `lucide-react`. No emoji.
- No changes to booking, payments, refunds or seat holds. No new tRPC mutations. `AdminLayout` stays as it is; page titles are `<h2>` styled as the page title.
- Package manager is pnpm. Tests run against a MariaDB testcontainer (Docker must be running): `pnpm test <file>`.

## Review Focus

The vitest suite is node-only with no component testing, so the UI is verified in a browser (Task 8). These are the cases most likely to bite, each pinned by a test or a named browser check in the owning task:

1. A 12-bus trip with ~600 passengers on a 375 px phone: no page scrolls sideways, every button is reachable, tiles wrap (Tasks 5–7 browser steps, Task 8).
2. "Lägg till passagerare" from an overview card: the card's "X/Y anmälda" and the trip page both show the new passenger without a reload (Task 4 invalidation, Task 5 browser step).
3. "Ladda ner passagerarlista" from an overview card for a trip never opened: the first click downloads the same file as the trip page's button (Task 5 browser step).
4. A cancelled trip that still has passengers: reachable via "Visa", heading still links to the trip page, "N passagerare kvar.", trip page meta ends "· Inställd" (Task 5 and Task 6 browser steps).
5. WordPress failing on page 2 of the sync: the sync fails and no trip is deactivated (Task 3 test `deactivates nothing when a later page fails`).

---

### Task 1: Pure helpers for trips, buses and the CSV

**Files:**
- Create: `src/utils/adminTrips.ts`
- Create: `src/utils/passengerCsv.ts`
- Test: `test/admin/trip-helpers.test.ts`, `test/admin/passenger-csv.test.ts`

**Interfaces:**
- Produces (`src/utils/adminTrips.ts`):
  - `type AdminBus = { id: string; name: string; seats: number; passengers: number }` (passengers = seats taken)
  - `compareBusNames(a: string, b: string): number` — `localeCompare(b, "sv", { numeric: true })`
  - `isUpcoming(date: Date | string, now?: Date): boolean` — compares Stockholm calendar days (`formatSwedishTime(x, "yyyy-MM-dd")`)
  - `daysUntil(date: Date | string, now?: Date): number` — Stockholm calendar days, negative for past
  - `relativeDay(date: Date | string, now?: Date): string` — `"idag"`, `"imorgon"`, `"om N dagar"`
  - `tripHeading(name: string): string` — strips a trailing ` - <1–2 digits> <Swedish month>`
  - `sportLabel(sport: "FOOTBALL" | "BANDY" | null): string | null` — `"Fotboll"`, `"Bandy"`, `null`
  - `isFull(bus: { seats: number; passengers: number }): boolean`
  - `busLabel(bus: { seats: number; passengers: number }): string` — `"Full"` or `"22/49"`
  - `seatTotals(buses: { seats: number; passengers: number }[]): { taken: number; seats: number; full: boolean }` — `full` false for no buses
  - `pastYearOptions(dates: (Date | string)[], now?: Date): { years: number[]; defaultYear: number | "all" }` — Stockholm years, newest first; default current year if present, else newest, else `"all"`
- Produces (`src/utils/passengerCsv.ts`):
  - `type CsvPassenger = { name: string; email: string; phone: string; member: boolean; youth: boolean; bus?: string | null; note?: string | null }`
  - `buildPassengerCsv(passengers: CsvPassenger[]): string` — header + rows joined by `\n`, no trailing newline; sorted by `compareBusNames(bus)` then name (`sv`); does not mutate its input; a field is quoted only if it contains `,`, `"`, `\n` or `\r` (quotes doubled); a missing bus or note is an empty field
  - `downloadCsv(content: string, fileName: string): void` — Blob `text/csv;charset=utf-8;`, anchor click, then `URL.revokeObjectURL`

- [ ] **Step 1: Write the failing tests**

`test/admin/trip-helpers.test.ts` (all instants in UTC; Stockholm is UTC+1 in December):

```ts
const now = new Date("2026-12-26T13:00:00Z"); // 14:00 Stockholm
it("keeps a trip upcoming for its whole departure day", () => {
  expect(isUpcoming(new Date("2026-12-26T12:15:00Z"), now)).toBe(true);  // left 13:15 today
  expect(isUpcoming(new Date("2026-12-25T23:30:00Z"), now)).toBe(true);  // 00:30 today
  expect(isUpcoming(new Date("2026-12-25T22:30:00Z"), now)).toBe(false); // 23:30 yesterday
});
it("says how far away a trip is", () => {
  const morning = new Date("2026-12-09T10:00:00Z");
  expect(relativeDay(new Date("2026-12-09T18:00:00Z"), morning)).toBe("idag");
  expect(relativeDay(new Date("2026-12-10T05:00:00Z"), morning)).toBe("imorgon");
  expect(relativeDay(new Date("2026-12-26T12:15:00Z"), morning)).toBe("om 17 dagar");
});
it("strips the date from synced trip names only", () => {
  expect(tripHeading("Västerås SK - 05 januari")).toBe("Västerås SK");
  expect(tripHeading("Kalmar - 1 maj")).toBe("Kalmar");
  expect(tripHeading("IFK Göteborg - 13 september")).toBe("IFK Göteborg");
  expect(tripHeading("Bortamatch 3")).toBe("Bortamatch 3");
  expect(tripHeading("Hammarby - Djurgården")).toBe("Hammarby - Djurgården");
});
it("sorts buses naturally", () => {
  expect(["Buss 10", "Buss 2", "Buss 1"].sort(compareBusNames)).toEqual(["Buss 1", "Buss 2", "Buss 10"]);
});
it("labels buses and totals", () => {
  expect(busLabel({ seats: 49, passengers: 49 })).toBe("Full");
  expect(busLabel({ seats: 49, passengers: 50 })).toBe("Full");
  expect(busLabel({ seats: 49, passengers: 22 })).toBe("22/49");
  expect(seatTotals([{ seats: 49, passengers: 49 }, { seats: 49, passengers: 22 }])).toEqual({ taken: 71, seats: 98, full: false });
  expect(seatTotals([{ seats: 49, passengers: 49 }]).full).toBe(true);
  expect(seatTotals([])).toEqual({ taken: 0, seats: 0, full: false });
  expect(sportLabel("BANDY")).toBe("Bandy");
  expect(sportLabel(null)).toBeNull();
});
it("picks the year filter's options and default", () => {
  expect(pastYearOptions([new Date("2026-03-01"), new Date("2025-09-01"), new Date("2026-10-01")], new Date("2026-12-09")))
    .toEqual({ years: [2026, 2025], defaultYear: 2026 });
  expect(pastYearOptions([new Date("2025-09-01")], new Date("2026-01-05"))).toEqual({ years: [2025], defaultYear: 2025 });
  expect(pastYearOptions([], new Date("2026-01-05"))).toEqual({ years: [], defaultYear: "all" });
});
```

`test/admin/passenger-csv.test.ts`:

```ts
const anna = { name: "Anna Lindqvist", email: "anna@exempel.se", phone: "0734120855", member: true, youth: false, bus: "Buss 8", note: null };
it("keeps today's header and row format", () => {
  expect(buildPassengerCsv([anna]).split("\n")).toEqual([
    "Namn,Email,Telefon,Medlem,Ungdom,Buss,Övrigt",
    "Anna Lindqvist,anna@exempel.se,'0734120855,Ja,Nej,Buss 8,"
  ]);
});
it("quotes fields that would break a column", () => {
  const row = buildPassengerCsv([{ ...anna, note: 'Endast hem, "sent"' }]).split("\n")[1];
  expect(row).toBe(`Anna Lindqvist,anna@exempel.se,'0734120855,Ja,Nej,Buss 8,"Endast hem, ""sent"""`);
  expect(buildPassengerCsv([{ ...anna, note: "rad 1\nrad 2" }])).toContain('"rad 1\nrad 2"');
});
it("sorts by bus naturally, then name, without touching the input", () => {
  const input = [
    { ...anna, name: "Bo", bus: "Buss 10" },
    { ...anna, name: "Åsa", bus: "Buss 2" },
    { ...anna, name: "Cia", bus: "Buss 2" }
  ];
  const names = buildPassengerCsv(input).split("\n").slice(1).map((r) => r.split(",")[0]);
  expect(names).toEqual(["Cia", "Åsa", "Bo"]);
  expect(input.map((p) => p.name)).toEqual(["Bo", "Åsa", "Cia"]);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test test/admin/trip-helpers.test.ts test/admin/passenger-csv.test.ts`
Expected: FAIL, the modules don't exist.

- [ ] **Step 3: Implement both modules** with the signatures above. `tripHeading` matches `/ - \d{1,2} (januari|februari|mars|april|maj|juni|juli|augusti|september|oktober|november|december)$/`. Dates go through `formatSwedishTime`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test test/admin/trip-helpers.test.ts test/admin/passenger-csv.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/utils/adminTrips.ts src/utils/passengerCsv.ts test/admin/
git commit -m "Add helpers for the admin trip pages"
```

### Task 2: Admin queries return state, sport, seats and natural bus order

**Files:**
- Modify: `src/server/utils/admin/getEvents.ts`
- Modify: `src/server/utils/admin/getEvent.ts`
- Modify: `src/server/utils/admin/getEventParticipantById.ts`
- Modify: `src/pages/admin/index.tsx` (the "Kommande bussresor" count)
- Modify: `src/components/admin/EventTable/Columns.tsx` (read `row.passengerCount`, so the old overview compiles until Task 5 replaces it)
- Test: `test/admin/events.test.ts`

**Interfaces:**
- Consumes: `AdminBus`, `compareBusNames`, `isUpcoming` (Task 1).
- Produces: `admin.getEvents` returns `{ id: string; title: string; date: Date; active: boolean; sport: Sport | null; passengerCount: number; buses: AdminBus[] }[]` (buses in natural order). `admin.getEvent` additionally returns `active` and `sport`, with `buses` and `participants` in natural bus order. `admin.getEventParticipantById` returns `event.buses` in natural order. Later tasks type these as `RouterOutputs["admin"][...]`.

- [ ] **Step 1: Write the failing tests** in `test/admin/events.test.ts`, using `createEvent`, `createParticipant` and `adminCaller` from `test/helpers`:

  - `lists trips with their state, sport, seats taken and paid passenger count`: an event with buses `Buss 10` and `Buss 2` (49 seats each) and `sport: "BANDY"` (set with `prisma.vastraEvent.update`); on Buss 2 two paid and one `payment: "pending"` participant; on Buss 10 one paid and one paid-then-refunded participant (create a `stripeRefund` with `status: REFUNDED`, `participantId`, and `originalPaymentId` = that participant's payment). Plus a second event with `active: false`. Assert the first row equals `{ active: true, sport: "BANDY", passengerCount: 3, buses: [{ name: "Buss 2", seats: 49, passengers: 3 }, { name: "Buss 10", seats: 49, passengers: 1 }] }` (with `toMatchObject`), and the second row has `active: false, sport: null`.
  - `returns a trip with its state, sport and buses in natural order`: event with `Buss 10` then `Buss 2`, one paid participant on each; `admin.getEvent` returns `active: true`, `sport: null`, `buses.map(b => b.name)` = `["Buss 2", "Buss 10"]`, and `participants.map(p => p.bus)` = `["Buss 2", "Buss 10"]`.
  - `returns a passenger's trip buses in natural order`: same event; `admin.getEventParticipantById` on either participant gives `event.buses.map(b => b.name)` = `["Buss 2", "Buss 10"]`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test test/admin/events.test.ts`
Expected: FAIL on the missing fields and the bus order.

- [ ] **Step 3: Implement.** In `getEvents`, select participants with `{ ...paidPassengerQuery.where, busId: { not: null } }` (`select: { id: true }`) for `passengerCount`, and keep `busesWithBookedSeats()` for `passengers`. In `adminSingleEventFormatter`, add `active` and `sport` and sort `event.buses` with `compareBusNames` before building `buses` and `participants`. In `formatEventParticipant`, sort `event.buses` the same way. In `src/pages/admin/index.tsx`, count `events.filter((e) => e.active && isUpcoming(e.date))`. In `EventTable/Columns.tsx`, replace `row.participants.length` with `row.passengerCount`.

- [ ] **Step 4: Run the tests and the type check**

Run: `pnpm test test/admin/events.test.ts && pnpm exec tsc --noEmit`
Expected: PASS, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/server/utils/admin/ src/pages/admin/index.tsx src/components/admin/EventTable/Columns.tsx test/admin/events.test.ts
git commit -m "Return state, sport and seat counts from the admin trip queries"
```

### Task 3: Trips deleted in WordPress become inactive

**Files:**
- Modify: `src/server/wpGraphql/awayGames.gql`
- Regenerate: `src/types/wordpresstypes/graphql.ts` (`pnpm compile`; needs network access to the WordPress GraphQL endpoint in `codegen.ts`)
- Modify: `src/server/utils/cron.ts`
- Modify: `src/server/api/routers/cron.ts` (`syncEvents`)
- Test: `test/events/sync.test.ts`

**Interfaces:**
- Produces (`src/server/utils/cron.ts`):
  - `fetchAllAwayGames(client: typeof apolloClient): Promise<AwayGame[]>` — `apolloClient` from `~/server/utils/apolloClient` (type import); loops `GetAwayGamesDocument` with `after: endCursor` while `pageInfo.hasNextPage`, like `getAwayGuides` in `src/server/api/routers/wordpress.ts`. Any failed page throws. `AwayGame` is the existing node type in this file.
  - `deactivateMissingTrips(prisma: PrismaClient, fetchedIds: string[], now?: Date): Promise<string[]>` — sets `active: false` on events that are active, have `date > subDays(now, 7)`, and whose id is not in `fetchedIds`; returns their ids.

- [ ] **Step 1: Update the query.** `query GetAwayGames($after: String)`, add `after: $after` next to `first: 100`, and `pageInfo { hasNextPage endCursor }` beside `nodes`. Run `pnpm compile`. If the endpoint can't be reached, stop and report; don't hand-edit the generated file.

- [ ] **Step 2: Write the failing tests.** In `test/events/sync.test.ts`, give `wordpressReturns` a `pageInfo: { __typename: "RootQueryToAwaygameConnectionPageInfo", hasNextPage: false, endCursor: null }`, and add `wordpressReturnsPages(pages: (ReturnType<typeof awayGame>[] | "error")[])`: the msw handler reads `variables.after` from the request body (`undefined` → page 0, `"c<i>"` → page i), answers with that page, `hasNextPage: i < pages.length - 1` and `endCursor: "c<i+1>"`, or HTTP 500 for `"error"`. Add an `activeById()` helper like `refundableById`. Tests:
  - `marks a trip inactive when WordPress no longer returns it`: sync `[1, 2]`, then `[1]` → `{ "1": true, "2": false }`.
  - `brings a deleted trip back when WordPress returns it again`: sync `[1, 2]`, `[1]`, `[1, 2]` → both active.
  - `leaves trips that departed more than a week ago alone`: `createEvent({ id: "old", departure: subDays(new Date(), 10) })`; sync `[1]` → `old` still active.
  - `deactivates nothing when WordPress returns no trips`: sync `[1]`, then `[]` → `"1"` still active.
  - `reads every page before deciding what is missing`: sync `[1, 2]`, then `wordpressReturnsPages([[g1], [g2]])` → both active.
  - `deactivates nothing when a later page fails`: sync `[1, 2]`, then `wordpressReturnsPages([[g1], "error"])`; `await expect(cronCaller({ wordpress: apolloClient }).cron.syncEvents()).rejects.toThrow()`; then `"2"` still active.

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test test/events/sync.test.ts`
Expected: the new tests FAIL (trips are never deactivated; the paged response is ignored past page 1). The three existing tests still PASS.

- [ ] **Step 4: Implement** `fetchAllAwayGames` and `deactivateMissingTrips`. In `syncEvents`: fetch with `fetchAllAwayGames(ctx.apolloClient)` before any upsert; keep the existing 7-day filter, upserts and announcements; after the upserts, if no posts came back call `captureMessage("WordPress returned no away games")` and skip deactivation, otherwise call `deactivateMissingTrips(ctx.prisma, nodes.map((n) => n.id.toString()))` with all fetched posts (before the 7-day filter); revalidate `awayGamePaths` for the changed and the deactivated ids together.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test test/events/sync.test.ts`
Expected: PASS (all 9).

- [ ] **Step 6: Commit**

```bash
git add src/server/wpGraphql/awayGames.gql src/types/wordpresstypes/graphql.ts src/server/utils/cron.ts src/server/api/routers/cron.ts test/events/sync.test.ts
git commit -m "Make trips deleted in WordPress inactive"
```

### Task 4: Shared UI pieces: bus tile, seat bar, CSV button, add dialog

**Files:**
- Create: `src/components/admin/Bussresor/BusTile.tsx`
- Modify: `src/components/admin/PassengerTable/DownloadPassengerListCsv.tsx`
- Modify: `src/components/admin/PassengerTable/AddPassengerModal.tsx`
- Modify: `src/pages/admin/events/[id]/index.tsx` (new props only)

**Interfaces:**
- Consumes: `AdminBus`, `busLabel`, `isFull`, `buildPassengerCsv`, `downloadCsv` (Task 1); `admin.getEvent` (Task 2).
- Produces:
  - `BusTileContent({ bus }: { bus: Pick<AdminBus, "name" | "seats" | "passengers"> })` — name (small, muted), `busLabel` (orange-300 when full), 4 px bar (blue-500, orange-500 when full). No wrapper; callers wrap it in a `div`, `button` or `label`.
  - `SeatBar({ taken, seats, className }: { taken: number; seats: number; className?: string })` — 8 px track (slate-700), fill blue-500, orange-500 when `taken >= seats > 0`.
  - `DownloadPassengerListCsv({ eventId, title, passengers, className }: { eventId: string; title: string; passengers?: RouterOutputs["admin"]["getEvent"]["participants"]; className?: string })` — when `passengers` is missing it calls `api.useUtils().admin.getEvent.fetch({ id: eventId })` on click, disabled with the label "Laddar ner…" meanwhile, toast "Något gick fel, försök igen!" on error.
  - `AddPassengerModal({ eventId, buses, triggerClassName })` — new optional `triggerClassName`; on success also `await utils.admin.getEvents.invalidate()`.

- [ ] **Step 1:** Create `BusTile.tsx` with `BusTileContent` and `SeatBar`.
- [ ] **Step 2:** Rewrite `DownloadPassengerListCsv` on top of `buildPassengerCsv` / `downloadCsv` (no Blob on render, no mutation of query data).
- [ ] **Step 3:** Add `triggerClassName` and the `getEvents` invalidation to `AddPassengerModal`. Keep every field, the "Bus is full" toast and the disabled full buses.
- [ ] **Step 4:** Pass `eventId` to `DownloadPassengerListCsv` on the trip page.
- [ ] **Step 5: Check**

Run: `pnpm exec tsc --noEmit && pnpm lint`
Expected: no errors in the changed files. In the browser (`pnpm dev`), the current trip page still downloads the CSV with the same columns, and adding a passenger still works.

- [ ] **Step 6: Commit**

```bash
git add src/components/admin/Bussresor/BusTile.tsx src/components/admin/PassengerTable/ "src/pages/admin/events/[id]/index.tsx"
git commit -m "Add shared pieces for the admin trip pages"
```

### Task 5: Overview page `/admin/events`

**Files:**
- Modify (rewrite): `src/pages/admin/events/index.tsx`
- Create: `src/components/admin/Bussresor/UpcomingTripCard.tsx`
- Create: `src/components/admin/Bussresor/PastTrips.tsx`
- Create: `src/components/admin/Bussresor/HiddenCancelledNote.tsx`
- Delete: `src/components/admin/EventTable/` (no other users)

**Interfaces:**
- Consumes: Task 1 helpers; `admin.getEvents` (Task 2); `BusTileContent`, `SeatBar`, `DownloadPassengerListCsv`, `AddPassengerModal` (Task 4).
- Produces:
  - `type AdminTrip = RouterOutputs["admin"]["getEvents"][number]`, exported from `UpcomingTripCard.tsx`.
  - `UpcomingTripCard({ trip, now }: { trip: AdminTrip; now: Date })`.
  - `PastTrips({ trips, now }: { trips: AdminTrip[]; now: Date })` — receives all past trips, cancelled included; owns year, cancelled toggle, sorting and paging.
  - `HiddenCancelledNote({ cancelledCount, showing, onToggle }: { cancelledCount: number; showing: boolean; onToggle: () => void })` — renders nothing when `cancelledCount === 0`. Copy: showing → "Inställda resor visas." + "Dölj"; hidden → "1 inställd resa dold." / "N inställda resor dolda." + "Visa".

- [ ] **Step 1:** Rewrite the page per the spec's "Page 1": breadcrumb, `<h2>` "Bortaresor", "Kommande" section (cards in `grid-cols-[repeat(auto-fill,minmax(min(100%,440px),1fr))]`, `HiddenCancelledNote`, "Inga kommande resor." when empty), then `PastTrips`. Split with `isUpcoming`; upcoming sorted by date ascending.
- [ ] **Step 2:** Build `UpcomingTripCard` per the spec: date block, `tripHeading` as a `Link`, meta `[Sport · ]<weekday> <HH:mm> · <relativeDay>`, "X/Y anmälda" + "N bussar" / "1 buss", `SeatBar`, bus grid `repeat(auto-fill,minmax(76px,1fr))` when more than one bus, then the three actions at the bottom (`mt-auto`): CSV full width, then "Lägg till passagerare" and "Alla passagerare" in `grid-cols-[repeat(auto-fit,minmax(210px,1fr))]`; on mobile all three stack full width. Cancelled variant per the spec ("Inställd. Inte publicerad i WordPress." and "N passagerare kvar." when `passengerCount > 0`; no bar, no buttons, dashed border, struck-through heading that still links).
- [ ] **Step 3:** Build `PastTrips` with `useReactTable`: year `Select` from `pastYearOptions`, page size 10, columns and sorting ids `title`, `date`, `buses` (ties by date), `taken` (sum of `buses[].passengers`, ties by date), default `[{ id: "date", desc: true }]`, `aria-sort` on headers, whole row clickable plus a real link on the name. Below `md`: a card list from `table.getRowModel().rows` and a "Sortera" select (label above) with values `date-desc`, `date-asc`, `title-asc`, `taken-desc`, `buses-desc` and the spec's option labels. Footer: `HiddenCancelledNote` left, "Visar a–b av n" + "Föregående"/"Nästa" right. Changing the year, sort or cancelled toggle resets to page 1.
- [ ] **Step 4:** Delete `src/components/admin/EventTable/`.
- [ ] **Step 5: Check**

Run: `pnpm exec tsc --noEmit && pnpm lint`
Expected: no errors.

In the browser at 375, 768 and 1280 px, with a trip of 12 buses, a one-bus trip, a cancelled upcoming trip with passengers and a past year with more than 10 trips:
  - cards two per row at 1280, one at 375; 12-bus grid wraps; no sideways scroll (Review Focus 1);
  - "Lägg till passagerare" on a card: the card's "X/Y anmälda" updates without reload, and the trip page shows the passenger (Review Focus 2);
  - "Ladda ner passagerarlista" on a card for a trip not yet opened downloads on the first click, identical to the trip page's file (Review Focus 3);
  - the cancelled trip appears after "Visa", its heading opens the trip page, and it shows "N passagerare kvar." (Review Focus 4);
  - past-trip sort, year filter and paging, on desktop and with the mobile "Sortera" select.

- [ ] **Step 6: Commit**

```bash
git add src/pages/admin/events/index.tsx src/components/admin/Bussresor/ src/components/admin/EventTable
git commit -m "Rebuild the admin trip overview"
```

### Task 6: Trip page `/admin/events/[id]`

**Files:**
- Modify (rewrite): `src/pages/admin/events/[id]/index.tsx` (keep `getServerSideProps`)
- Create: `src/components/admin/Bussresor/TripBuses.tsx`
- Create: `src/components/admin/Bussresor/TripTravellerCounts.tsx`
- Create: `src/components/admin/Bussresor/PassengerList.tsx`
- Delete: `src/components/admin/PassengerTable/Columns.tsx`, `src/components/admin/PassengerTable/PassengerTable.tsx`

**Interfaces:**
- Consumes: Task 1 helpers; `admin.getEvent` (Task 2); `BusTileContent`, `SeatBar`, `DownloadPassengerListCsv`, `AddPassengerModal` (Task 4).
- Produces:
  - `type TripPassenger = RouterOutputs["admin"]["getEvent"]["participants"][number]`, exported from `PassengerList.tsx`.
  - `TripBuses({ buses, selectedBus, onSelectBus, children }: { buses: AdminBus[]; selectedBus: string | null; onSelectBus: (name: string | null) => void; children?: ReactNode })` — `children` is the mobile-only action block rendered under the hint (`md:hidden`).
  - `TripTravellerCounts({ passengers }: { passengers: TripPassenger[] })`.
  - `PassengerList({ eventId, passengers, buses, selectedBus, onSelectBus }: { eventId: string; passengers: TripPassenger[]; buses: AdminBus[]; selectedBus: string | null; onSelectBus: (name: string | null) => void })`.
  - The page owns `selectedBus` (a bus name, as the passenger rows carry `bus` as a name).

- [ ] **Step 1:** Rewrite the page per the spec's "Page 2": breadcrumb, `<h2>` event name, meta `[Sport · ]<weekday> <d> <month> <yyyy> · avgång <HH:mm>[ · <relativeDay> while upcoming]`, ending in red "· Inställd" when `!active`. Desktop header actions (`hidden md:flex`): `DownloadPassengerListCsv` with `passengers` and `AddPassengerModal`. The same two, full width, are `TripBuses`'s `children`.
- [ ] **Step 2:** `TripBuses`: heading with bus count, "X/Y anmälda", `SeatBar`, tiles as `button`s with `aria-pressed` in `grid-cols-[repeat(auto-fill,minmax(84px,1fr))]`; pressing the selected tile clears it; the hint text from the spec. `TripTravellerCounts`: "Resenärer N", then "Vuxna" and "Ungdomar" each with total, Medlemmar, Icke-medlemmar.
- [ ] **Step 3:** `PassengerList` with `useReactTable`: page size 25; bus filter on the `bus` column (equality), shared with the tiles; search as the table's global filter, case-insensitive substring on name, email and phone, phone compared with spaces and dashes removed on both sides (my call, left to the builder by the spec); sorting ids `name`, `bus` (`compareBusNames`, then name; default ascending), `type` (members first, then youth, then name), `booked` (`date`). Toolbar: "Buss" select ("Alla bussar (N)", then "Buss 3 (41/49)" / "Buss 1 (full)"; label above the field below `md`), search box with the spec's placeholder, "Visa alla bussar" while a bus is selected. Desktop table columns and content exactly as the spec's table (Övrigt under the name in orange; "Medlem"/"Ungdom" chips or "Vuxen"); row click pushes to the passenger page and the name is a `Link`. Below `md`: card list from the same rows and a "Sortera" select (label above) with values `bus-asc`, `name-asc`, `type-asc`, `booked-desc`, `booked-asc`. Footer "Visar a–b av n", "Föregående"/"Nästa"; empty result "Inga passagerare matchar.". Bus, search and sort changes reset to page 1.
- [ ] **Step 4:** Delete the old `Columns.tsx` and `PassengerTable.tsx`.
- [ ] **Step 5: Check**

Run: `pnpm exec tsc --noEmit && pnpm lint`
Expected: no errors.

In the browser at 375, 768 and 1280 px on a 12-bus trip with many passengers: tiles three per row on a phone; tile and dropdown filter stay in sync; search by name, email and phone (with and without spaces); every sort on desktop and mobile; paging; row click opens the passenger; on a phone the CSV and add buttons sit in the Bussar card and nothing scrolls sideways (Review Focus 1). On the cancelled trip from Task 5, the meta ends "· Inställd" (Review Focus 4). An unknown id gives a 404.

- [ ] **Step 6: Commit**

```bash
git add "src/pages/admin/events/[id]/index.tsx" src/components/admin/Bussresor/ src/components/admin/PassengerTable/
git commit -m "Rebuild the admin trip page"
```

### Task 7: Passenger page `/admin/events/[id]/[participant]`

**Files:**
- Modify (rewrite): `src/pages/admin/events/[id]/[participant].tsx`
- Create: `src/components/admin/Bussresor/SendConfirmationButton.tsx`
- Create: `src/components/admin/Bussresor/PassengerContactCard.tsx`
- Create: `src/components/admin/Bussresor/PassengerBusPicker.tsx`
- Create: `src/components/admin/Bussresor/PassengerTransfers.tsx`

**Interfaces:**
- Consumes: `admin.getEventParticipantById` (Task 2); `BusTileContent` (Task 4); `AdminBus`, `isFull` (Task 1); the existing `sendParticipantEmail`, `updateEventParticipant` and `changeBus` mutations and `updateParticipantSchema`.
- Produces:
  - `type AdminPassenger = RouterOutputs["admin"]["getEventParticipantById"]`, exported from `PassengerContactCard.tsx`.
  - `SendConfirmationButton({ participantId, disabled, className }: { participantId: string; disabled: boolean; className?: string })` — today's toast messages.
  - `PassengerContactCard({ passenger, onSaved, children }: { passenger: AdminPassenger; onSaved: () => Promise<unknown>; children?: ReactNode })` — `children` is the mobile-only block under "Spara ändringar" (`md:hidden`).
  - `PassengerBusPicker({ participantId, currentBusId, buses, onChanged }: { participantId: string; currentBusId: string | null; buses: AdminBus[]; onChanged: () => Promise<unknown> })` — the page maps `event.buses` to `AdminBus` with `passengers: bus._count.passengers`.
  - `PassengerTransfers({ transfers }: { transfers: AdminPassenger["transfers"] })` — renders nothing when empty.

- [ ] **Step 1:** Rewrite the page per the spec's "Page 3": breadcrumb with the event name linking to the trip page, `<h2>` name with "Medlem"/"Ungdom" chips or "Vuxen", meta "<bus> · anmäld <d> <mon> <yyyy> kl. <HH:mm>", `SendConfirmationButton` in the header on desktop only (`hidden md:inline-flex`), disabled without an email. Two cards side by side (stacked below `md`), then `PassengerTransfers`. Keep the loading and "Deltagare hittades inte." states.
- [ ] **Step 2:** `PassengerContactCard`: one react-hook-form form (`updateParticipantSchema`), labelled "E-post" and "Telefon" inputs, "Spara ändringar" disabled until dirty (full width below `md`), today's toasts, `onSaved` after success; then `children` (the page passes a full-width `SendConfirmationButton`); then "Övrigt (från bokningen)" read-only when there's a note.
- [ ] **Step 3:** `PassengerBusPicker`: heading "Buss" with "Fulla bussar går inte att välja"; a `fieldset` with a visually hidden legend "Välj buss" and one radio `label` per bus in `grid-cols-[repeat(auto-fill,minmax(84px,1fr))]`, wrapping `BusTileContent`; current bus preselected; disabled when `isFull(bus) && bus.id !== currentBusId`; no "Nuvarande" label. Button "Byt buss" while the selection is the current bus, "Byt till <name>" otherwise, disabled until it differs, full width below `md`; today's toasts; `onChanged` after success.
- [ ] **Step 4: Check**

Run: `pnpm exec tsc --noEmit && pnpm lint`
Expected: no errors.

In the browser at 375 and 1280 px: edit and save email and phone; "Spara ändringar" disabled until changed; send the confirmation email (and disabled for a passenger without email); change to a free bus; full buses can't be picked; a passenger on a full bus still sees their own bus selected; transfers listed newest first and wrapping on a phone; on a phone the email button sits under "Spara ändringar" and both it and "Byt buss" are full width.

- [ ] **Step 5: Commit**

```bash
git add "src/pages/admin/events/[id]/[participant].tsx" src/components/admin/Bussresor/
git commit -m "Rebuild the admin passenger page"
```

### Task 8: Whole-branch check

**Files:** none new.

- [ ] **Step 1: Run everything**

Run: `pnpm exec tsc --noEmit && pnpm lint && pnpm test`
Expected: all pass.

- [ ] **Step 2: Walk the three pages in a browser** at 375, 768 and 1280 px with the data set from Task 5, and tick off the spec's "Must keep" list and the five Review Focus items above. Note anything that doesn't match the spec instead of quietly changing the spec's behaviour.

- [ ] **Step 3: Confirm the old components are gone**

Run: `grep -rn "EventTable\|PassengerTable/Columns\|PassengerTable/PassengerTable" src`
Expected: no output.
