# Admin · Bortaresor: overview, trip page and passenger page

Visual reference: the design canvas "Admin – Bortaresor: 3 förslag", design B
(https://claude.ai/artifact/WzQqyfccPrQ75dA2tbFbi3, private to the owner). Artboards:
`B · Kommande som kort`, `B · Alla passagerare (resans sida)`, `B · Passagerare (en resenär)`
and the three `Mobil · …` artboards. Designs A and C on the canvas are not being built.

## Why

Admins open `/admin/events` mainly to do two things before a trip:

1. **Add bus hosts (bussvärdar)** as passengers. There is no host model and there won't be one;
   a host is just a passenger added by an admin (0 kr, via `addParticipant`).
2. **Download the passenger list (CSV)**, print it, and check people off as they board.

Today the list shows every trip ever, unpublished ones included, in one flat table with no seat
counts, and both actions are two clicks away on the trip page. Trips with 10–12 buses are
normal for big games, and the trip page's bus filter is a plain dropdown. The pages also work
poorly on a phone, which is where admins are when people board.

## Goals

- Upcoming trips are on top, each with its seat count and the two main actions right on it.
- Unpublished trips (drafts, made private or deleted in WordPress) are hidden by default but
  one click away.
- Every page works at 12 buses and ~600 passengers.
- Every page works on a phone (375 px wide) as well as on desktop.
- Everything the three pages do today still works (list below under "Must keep").

## Non-goals

- No bus host model, role or flag. Hosts are passengers.
- No check-in UI. `checkInParticipant` and `Participant.checkedIn` stay unused.
- No changes to booking, payments, refunds or seat holds. The WordPress sync changes in one way
  only: deleted trips become inactive (below).
- No server-side paging or filtering; the data is small enough for the client.
- No new tRPC mutations.

## Anti-goals (a failure even if it "works")

- An admin can't find an unpublished trip, or can't open its passenger list.
- The CSV changes columns or order, so a printed list looks different from before.
- An admin can add a passenger to a full bus, or move someone onto one.
- On a phone, downloading the list or adding a passenger needs horizontal scrolling or zooming.

## Approaches considered

My call; the request handed over the how.

1. **Rebuild the three pages with the existing stack (chosen).** Tailwind with the existing
   shadcn primitives (`Button`, `Dialog`, `Select`, `Input`, `Card`), lucide icons, and
   `@tanstack/react-table` for sorting, filtering and paging in both tables. The mobile card
   lists render from the same `table.getRowModel()` rows, so desktop and mobile can't disagree.
   Data comes from the existing `admin.getEvents` and `admin.getEvent` queries with a few
   added fields.
2. **Hand-rolled sort/filter/page state without tanstack.** Rejected: tanstack is already used
   on these pages and does all of it.
3. **Move filtering and paging to the server.** Rejected: one trip has at most ~600 paid
   passengers and there are a few dozen trips a year. Client-side is simpler and instant.

## Definitions used throughout

- **Unpublished** = `VastraEvent.active === false`, which means the trip was unpublished (draft),
  made private or deleted in WordPress. The first two already sync as inactive: `active` is true
  only for status `publish` (`src/server/utils/cron.ts`, `awayGameToEvent`). Deleting needs the
  sync change below. Shown as "Inte publicerad". "Inställd" is kept for a trip an admin cancels
  and refunds on the site (a planned feature); when both apply, "Inställd" wins.
- **Upcoming** = the trip's departure day (Europe/Stockholm) is today or later. A trip stays
  under "Kommande" for the whole departure day, so it's still on top while people board.
  **Past** = everything else. Put this in one helper and use it on `/admin` too (below).
- **Seats taken** on a bus = `bus._count.passengers` from `busesWithBookedSeats()` / `getEvent`
  (paid, plus bookings waiting for payment). This is what the capacity checks in
  `withFreeSeat` use, and what today's bus dropdowns show.
- **"X/Y anmälda"** = sum of seats taken / sum of seats over the trip's buses.
- A bus is **full** when seats taken ≥ seats. Full shows as "Full" in orange instead of the
  count, with an orange bar. A trip is full when all its buses are.
- **Passengers** (lists, counts by type, CSV) = paid passengers (`paidPassengerQuery`) who have
  a bus, as today: `getEvent` builds its list from the buses' passengers. Admin-added passengers
  (0 kr, `admin-comp-` payment) count as paid. Seats taken can be higher than the list: an
  unpaid booking (which can hold several seats) counts until it is paid, or cancelled by
  `releaseExpiredSeatHolds`, which runs from the cron job and before `addParticipant` /
  `changeBus` but not before the read queries. So a bus can read "Full" and still accept a
  passenger once the stale hold is released. This is today's behaviour; keep it.
- **Sport** = `VastraEvent.sport` shown as "Bandy" / "Fotboll". When it is `null`, leave it out
  of the text. Never guess it (`suggestSport` is for the rewind only).
- **Bus order** = natural sort by name (`localeCompare(b, "sv", { numeric: true })`), so
  "Buss 2" comes before "Buss 10". Use it everywhere buses or passengers are sorted by bus.
- **Card heading** = the event name with a trailing " - <day> <month>" removed. The sync builds
  names as `${enemyTeam} - ${formatSwedishTime(date, "dd MMMM")}` (`awayGameToEvent`), so the
  day is zero-padded ("Västerås SK - 05 januari"), while test factories use "Kalmar - 1 maj":
  accept one or two digits. If the name doesn't end that way, show it in full.

## Data changes

### `getEvents` / `adminEventFormatter` (`src/server/utils/admin/getEvents.ts`)

Return this per event (replaces the current shape; the only other user is `/admin`, which
reads `date` only):

```ts
{
  id: string;
  title: string;            // event.name
  date: Date;
  active: boolean;
  sport: "FOOTBALL" | "BANDY" | null;
  passengerCount: number;   // paid passengers with a bus: the same set as the trip page's list
  buses: { id: string; name: string; seats: number; passengers: number }[];
                            // passengers = seats taken (bus._count.passengers), natural bus order
}
```

`buses[].passengers` has the same meaning and name as in `adminSingleEventFormatter`, so
`AddPassengerModal` can take these buses unchanged.

Count `passengerCount` from the buses' paid passengers (as `getEvent` does), not from
`event.participants`, so a paid participant without a bus can't make the overview and the trip
page disagree. Use `_count` instead of loading the rows if that's easy; it isn't required.

### `getEvent` / `adminSingleEventFormatter` (`src/server/utils/admin/getEvent.ts`)

Add `active` and `sport` to the returned event. Sort `buses` (and so the flattened
`participants`) in natural bus order instead of the current plain `name: "asc"`.

### `getEventParticipantById` / `formatEventParticipant`

No new fields needed: the page needs `event.name`, `event.id`, `event.buses` (with
`availableSeats`, `_count.passengers`, `seats`, `name`), `bus`, `member`, `youth`, `createdAt`,
`note`, `transfers`, `email`, `phone`, all already returned. Sort `event.buses` naturally,
on the client or in the formatter.

### Sync: deleted trips become inactive (`syncEvents` in `src/server/api/routers/cron.ts`)

Today a trip trashed or deleted in WordPress is simply missing from the GraphQL result, and its
`VastraEvent` keeps `active: true`. The public pages filter on `active: true`
(`src/server/api/routers/public.ts`, `src/server/utils/public/getStartPage.tsx`), so such a trip
stays on the site and can still be booked. After this change:

- After the upserts, set `active: false` on every `VastraEvent` that is active, departs within
  the window the sync already handles (later than 7 days ago, the same cut-off as its existing
  filter), and whose id is not among the fetched posts. Compare against all fetched posts,
  before the 7-day filter.
- Guards, so a bad fetch can't cancel real trips:
  - If WordPress returns no posts at all, deactivate nothing and report it to Sentry.
  - The query asks for `first: 100`. Add `pageInfo { hasNextPage endCursor }` to
    `src/server/wpGraphql/awayGames.gql` and fetch every page (run `npm run compile` to
    regenerate the types). If paging fails part-way, deactivate nothing.
- Add the deactivated trips to the pages revalidated at the end of the sync (`awayGamePaths`).
- A trip restored in WordPress comes back as active on the next sync through the normal upsert.
- Paid bookings on a deleted trip are left alone (no refunds, no emails), as when a trip is
  unpublished today.

### `/admin` (`src/pages/admin/index.tsx`)

The "upcoming trips" count uses the shared Upcoming helper and leaves out unpublished trips.

## Shared pieces

- **Passenger CSV.** Split `DownloadPassengerListCsv` into a pure `buildPassengerCsv(passengers)`
  plus a download helper, so the overview can use it too. Keep exactly today's columns
  (`Namn, Email, Telefon, Medlem, Ungdom, Buss, Övrigt`), the `'` before the phone number,
  "Ja"/"Nej", and the file name `<title>-passagerarlista.csv`. Changes:
  - Quote fields (RFC 4180), so a comma in a name or in Övrigt no longer shifts columns.
  - Sort by natural bus order, then name. Today it sorts by bus only, in plain string order,
    and mutates the query data.
  - Create the Blob when the button is clicked, not on every render.
- **Add passenger dialog.** Reuse `AddPassengerModal` with all its fields, its "Bus is full"
  handling, and full buses disabled in the bus select. Changes: let the caller pass the
  trigger's `className` (it must be full width in some places), and on success invalidate
  `admin.getEvents` as well as `admin.getEvent`. Keep the toast messages.
- **Bus tile.** Bus name (small, muted), "n/seats" or "Full" (orange), and a 4 px bar
  (blue, orange when full). Used as a static tile on overview cards, as a filter toggle on the
  trip page, and as a radio option on the passenger page.
- **Breakpoint.** "Mobile" below Tailwind `md` (768 px). Buttons and form controls are at least
  44 px tall on every screen.
- **Page heading.** `AdminLayout` already renders an `<h1>` "Admin - <name>" above every admin
  page. Leave it as it is (other admin pages aren't in scope). On these three pages, the title
  described below as "h1" is an `<h2>` styled as the page title, under the breadcrumb.

## Page 1: Overview `/admin/events`

Header: breadcrumb "Admin / Bortaresor", h1 "Bortaresor". Then two sections.

### Kommande

Heading "Kommande" with the number of trips shown ("4 resor", "1 resa"). Upcoming trips,
earliest first, as cards in a grid: `repeat(auto-fill, minmax(min(100%, 440px), 1fr))`, so
two side by side on desktop and one on a phone.

Each card (active trip):

- Date block (day number, 3-letter month), the card heading as a link to the trip page, and a
  meta line: `[Sport · ]<weekday> <HH:mm> · <idag | imorgon | om N dagar>`.
- "X/Y anmälda" (left) and "N bussar" / "1 buss" (right), then a bar for the whole trip.
- If the trip has more than one bus: a grid of bus tiles, `repeat(auto-fill, minmax(76px, 1fr))`
  (12 buses fit in three rows on desktop, four tiles per row on a phone).
- Three actions, at the bottom of the card (`margin-top: auto`, so cards in a row line up):
  - **Ladda ner passagerarlista** (primary, full width). Fetches `admin.getEvent` for the trip
    (`utils.admin.getEvent.fetch`) and downloads the CSV. Show a loading state on the button.
  - **Lägg till passagerare** (opens the add dialog for this trip, using the card's buses).
  - **Alla passagerare** (link to `/admin/events/<id>`).
  On desktop the last two sit side by side under the first (`repeat(auto-fit, minmax(210px, 1fr))`,
  so they stack when the card is narrow). On a phone all three stack, full width.
- No status badge.

Unpublished upcoming trips are hidden. Under the cards: "1 opublicerad resa dold." /
"N opublicerade resor dolda." with a "Visa" link. When shown, the line reads "Opublicerade resor
visas." with "Dölj". An unpublished card has reduced opacity, no seat bar, no buttons, and the
text "**Inte publicerad** i WordPress." followed by "N passagerare kvar." when `passengerCount` > 0 (my call: so admins see
there are people to contact or refund; it includes admin-added passengers, so it doesn't say
"betalda"). If there are no unpublished upcoming trips, don't show the line.

If there are no upcoming trips at all, show "Inga kommande resor."

### Tidigare resor

Heading "Tidigare resor" with the number of trips shown, and an "År" select on the right:
each year that has past trips, newest first, then "Alla år". Default: the current year if it
has past trips, otherwise the newest year that does.

Desktop: a table, sortable by every column, 10 rows per page.

| Column  | Content | Sort |
|---------|---------|------|
| Match   | Event name as a link to the trip page, sport after it (small, muted) when known | name |
| Datum   | `<weekday> <d> <mon> <yyyy>` | date (default, newest first) |
| Bussar  | Number of buses | count, then date |
| Anmälda | Small bar plus "X/Y"; an unpublished trip shows "Inte publicerad" in amber instead | seats taken, then date |

The whole row is clickable, as today; the name is also a real link for the keyboard.
Header buttons carry `aria-sort`.

Mobile: the same rows as a list of tappable cards (heading + sport, "date · N bussar", bar +
"X/Y anmälda" or "Inte publicerad"), with a "Sortera" select above the list, label above the field:
"Datum, senaste först", "Datum, äldsta först", "Match A–Ö", "Flest anmälda", "Flest bussar".

Unpublished past trips are hidden with the same "… dolda · Visa" line, shown under the table on
the left. On the right: "Visar 1–10 av 37", "Föregående", "Nästa". Changing the year, the
sort or the unpublished toggle goes back to page 1.

## Page 2: Trip `/admin/events/[id]`

Keep `getServerSideProps` (404 for an unknown id).

### Header

Breadcrumb "Admin / Bortaresor / <name>", h1 = event name, meta line:
`[Sport · ]<weekday> <d> <month> <yyyy> · avgång <HH:mm>[ · om N dagar]`. No status badge.
An unpublished trip ends the meta line with "· Inte publicerad" in amber text (my call: not a
badge, just so nobody adds hosts to an unpublished trip by mistake).

Desktop: **Ladda ner passagerarlista** (primary) and **Lägg till passagerare** on the right of
the header. On a phone they are not in the header; they sit in the Bussar card (below).

### Bussar card (wide) and Resenärer card (narrow), side by side; stacked on a phone

**Bussar** "N bussar" heading, "X/Y anmälda" on the right, a bar for the trip, then one bus
tile per bus in `repeat(auto-fill, minmax(84px, 1fr))` (three per row on a phone). Each tile
is a toggle button (`aria-pressed`) that filters the passenger list to that bus; pressing the
selected tile again clears the filter. Under the tiles: "Klicka på en buss för att bara visa
dess passagerare." On a phone, the two header buttons follow here, full width, stacked, above
a divider.

**Resenärer** "N" (paid passengers) heading, then the four counts the page has today, grouped:
"Vuxna" (total, then Medlemmar, Icke-medlemmar) and "Ungdomar" (same).

### Passenger list card

Toolbar:
- **Buss** select: "Alla bussar (N)" then one option per bus, "Buss 3 (41/49)" or
  "Buss 1 (full)". Shares its state with the tiles. On a phone the label sits above the field and
  the select is full width.
- **Search** box, placeholder "Sök namn, e-post eller telefon": case-insensitive substring
  match on name, email and phone. Replaces today's separate Namn and Email filters.
- "Visa alla bussar" link, only while a bus is selected.

Desktop table, 25 rows per page, whole row clickable to the passenger page:

| Column  | Content | Sort |
|---------|---------|------|
| Namn    | Name (link); Övrigt underneath in small orange text when set | name |
| Buss    | Bus name | natural bus order, then name (default) |
| Telefon | Phone | — |
| E-post  | Email | — |
| Typ     | "Medlem" chip (blue) and/or "Ungdom" chip (orange); "Vuxen" in muted text when neither | members first, then youth, then name |
| Anmäld  | Booking date, `<d> <mon>` | date |

This replaces today's separate Medlem and Ungdom Ja/Nej columns with the one Typ column, and
shows Övrigt, which the table didn't before (the CSV always had it).

Mobile: the same rows as cards (name and chips; Övrigt; "Buss · phone"; "email · anmäld date"),
with a "Sortera" select above, label above the field: "Buss", "Namn A–Ö", "Medlemmar först",
"Senast anmäld", "Först anmäld".

Footer: "Visar 1–25 av 533", "Föregående", "Nästa". Changing the bus, search or sort goes back
to page 1. Empty result: "Inga passagerare matchar."

## Page 3: Passenger `/admin/events/[id]/[participant]`

### Header

Breadcrumb "Admin / Bortaresor / <event name>" (the event name links to the trip page). h1 =
name, then a "Medlem" chip when a member and "Ungdom" chip when youth, or "Vuxen" in muted
text. Meta line: "<bus name> · anmäld <d> <mon> <yyyy> kl. <HH:mm>".

Desktop: **Skicka bekräftelsemail** on the right of the header. On a phone it moves into the
Kontaktuppgifter card (below). Disabled when the passenger has no email, as today.

### Kontaktuppgifter card and Buss card, side by side; stacked on a phone

**Kontaktuppgifter**
- "E-post" and "Telefon" inputs with labels, one form, one **Spara ändringar** button,
  disabled until something changed (`updateEventParticipant`). This replaces today's two
  save icons, which both submitted the whole form anyway.
- On a phone: **Spara ändringar** full width, then **Skicka bekräftelsemail** full width under it.
- "Övrigt (från bokningen)": read-only text, only when the booking has a note.

**Buss**
- Heading "Buss", with "Fulla bussar går inte att välja" on the right.
- One bus tile per bus as a radio option (a `fieldset` with a visually hidden legend "Välj
  buss"), `repeat(auto-fill, minmax(84px, 1fr))`. The passenger's current bus starts
  selected. A full bus is disabled (dimmed, "Full"), except the passenger's own bus.
- **Byt buss** button, disabled until a different bus is selected; then it reads
  "Byt till <bus name>" (`changeBus`). Full width on a phone.
- No "Nuvarande" (current) label: the selected tile plus the disabled button say it.

### Överlåtelser card

Only when the booking has transfers, newest first as today: "<d> <mon> <yyyy> kl. <HH:mm>",
"<from name> <from email>" → "<to name> <to email>". Wraps onto several lines on a phone.

Feedback stays as toasts (react-hot-toast), with today's messages for saving, sending the
email and changing bus.

## Must keep (today's features, all still there)

- **Overview:** every trip reachable (unpublished ones via the toggle), sort by name, date,
  number of buses and number of passengers, paging, click a row to open the trip.
- **Trip page:** CSV with the same columns; add passenger with first name, last name, email,
  phone, bus, Övrigt, Medlem, Ungdom and the full-bus error; the four member/youth counts; filter
  by name, email (now one search box) and bus; sort by name, bus, booking date, member and
  youth (now one Typ column); paging; click a row to open the passenger; 404 for unknown ids.
- **Passenger page:** edit email and phone; change bus with full buses disabled; Övrigt;
  transfers; send the confirmation email (disabled without an email).

## Testing

- Integration tests (vitest, `adminCaller` and factories in `test/helpers`, like
  `test/rewind/admin.test.ts`): `admin.getEvents` returns `active`, `sport`, `passengerCount`
  and buses with seats taken in natural order; refunded and unpaid passengers aren't counted
  in `passengerCount`; `admin.getEvent` returns `active`, `sport` and naturally sorted buses.
- Sync tests (extend `test/events/sync.test.ts`, which mocks WordPress with msw): a trip missing
  from the result becomes inactive; a trip more than 7 days old that is missing is left alone;
  an empty result deactivates nothing; a result spread over two pages deactivates nothing that
  is on page two; a trip that comes back is active again.
- Unit tests for the pure helpers: Upcoming (including a trip departing earlier today),
  card heading, natural bus sort, and `buildPassengerCsv` (quoting, column order, sort order).
- By hand in a browser at 375, 768 and 1280 px: an upcoming trip with 12 buses, a trip with one
  bus, an unpublished trip with and without paid passengers, a past year with more than 10 trips,
  adding a passenger from an overview card and from the trip page, downloading the CSV from
  both, changing bus to a full bus (refused) and to a free one.

## Left to the builder

- Component structure and file names (e.g. `src/components/admin/Bussresor/…`), and whether
  the overview cards and past-trip table live in one file or several.
- Exact Tailwind classes. The mockup's colours are Tailwind's slate (900 ground, 800 cards
  with no border, like the site's other cards, 700/600 borders on tiles and dividers, 400 muted
  text), blue-500 bars, orange-500/300 for full, and the site's
  existing primary for primary buttons; use the theme tokens the admin already uses where
  they exist.
- How the Swedish dates are formatted, as long as it goes through the existing
  `formatSwedishTime` / date-fns setup and Europe/Stockholm time.
- Whether phone search ignores spaces and dashes.
- Loading and error states, following the existing pages ("Laddar…").
- Whether the bus tiles on the passenger page preview the +1/−1 when a different bus is picked
  (the mockup does; optional).
