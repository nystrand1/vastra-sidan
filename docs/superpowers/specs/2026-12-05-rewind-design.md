# Rewind ("Året med Västra Sidan") — design

Status: approved 2026-12-05

Delivery: both sports in one go. Football 2026 opens as soon as it's ready (December is nice to have,
not a deadline); bandy 2025/26 and 2026/27 config are included. How far back older years go is
still open: the owner will check the booking data, and the backfill extends once they have.

## Intent

A personal, Spotify Wrapped–style summary of a signed-in user's away trips with Västra Sidan.
It should be fun to click through and easy to share (Instagram stories), so it doubles as
promotion for the association's away trips.

There are two rewinds, one per sport, because the seasons don't line up:

| Rewind   | Period                                  | Opens                                 |
| -------- | --------------------------------------- | ------------------------------------- |
| Football | Calendar year (= the Allsvenskan season) | Early December, once Allsvenskan is over |
| Bandy    | Season, 1 Aug – 31 Jul (e.g. "2025/26"), which includes the Svenska Cupen group games in Aug–Sep | After the Elitserien final in March |

## Goals

- Show, per sport and period: number of away trips, kilometres travelled, time travelled,
  points seen Sirius take, plus the extra stats below.
- Decide automatically whether a trip was football or bandy, and what the result was, from
  free external sources.
- A share image per rewind, made for an Instagram story.

## Non-goals (for now)

- European qualifiers (Champions/Europa/Conference League): no results, no flight support.
  Revisit once it's known how those away games turn out. A European trip gets no match, so
  it lands on the admin list and stays out of the rewind until someone deals with it.
- Flights in general. Only bus and train exist (`isTrainEvent` in `src/utils/transport.ts`).
- Paid data sources.
- Showing anything about other named people (travel companions etc.).

## Anti-goals

- A rewind that shows wrong numbers with confidence. When a trip can't be matched, leave it
  out and put it on an admin list, rather than guessing its result.
- Calling external sources when someone opens their rewind. All data is synced in advance.
- A public URL that exposes someone's personal rewind.

## Which trips count

A trip is one `VastraEvent` the user travelled to (counted once even if they hold several seats).
It counts when the user **holds** a seat on it:

- `Participant.email` = the user's (normalised) email,
- with a `SUCCEEDED` `StripePayment`,
- and `cancellationDate` is null and the seat isn't refunded.

This includes seats transferred **to** the user (the seat row now carries their email) and
excludes seats they transferred **away** (the seat row carries the new holder's email).
Seats the user only paid for, held by someone else, don't count for the payer.
`getMyBookings` (`src/server/utils/user/getMyBookings.ts`) has the same building blocks; reuse
its filters rather than writing new ones. Whether "refunded" needs a check beyond
`cancellationDate` is for the builder to confirm against `refunds.ts` / `transferBooking.ts`.

## Data sources (verified 2026-12-05)

### Football: TheSportsDB, free key `123`

- Sirius: team id `134724`. Allsvenskan: league `4347`, season `"2026"`.
  Svenska Cupen: league `4756`, season `"2025-2026"`.
- Use `eventsround.php?id={league}&r={round}&s={season}`. It returns a full round (up to 50
  matches); the free key caps the other endpoints (`eventslast` 1, `eventsseason` 15,
  `eventsday` 3). Allsvenskan: rounds 1–30 (all 30 Sirius games for 2025 and 2026 verified).
  Svenska Cupen: group rounds 1–3, knockout rounds 125 (quarter-final), 150 (semi-final),
  200 (final).
- Fields: `idEvent`, `dateEvent`, `strTime` (UTC), `strHomeTeam`, `strAwayTeam`,
  `intHomeScore`, `intAwayScore`, `strVenue` (sometimes empty), `strStatus`.
- Free tier: ~30 requests/minute, key shared with others. Space calls ~2 s apart and skip
  rounds whose Sirius match is already stored as finished. API key in env
  (`THESPORTSDB_API_KEY`, default `123`) so a paid key can be swapped in.
- Team names are inconsistent between seasons ("Djurgaarden"/"Djurgården", "Malmo FF",
  "IFK Gothenburg"); normalise through an alias table.

### Bandy: Profixio (Svenska Bandyförbundet), server-rendered HTML, no key

- The **classic** team page lists every Sirius match in a competition:
  `https://www.profixio.com/app/leagueid{leagueId}/teams/{teamId}`.
  (The newer `/app/lx/...` pages only render 25 matches; don't use them for the match list.)
- Each row: match id (8 digits), weekday, date **without year** ("Oct 11"), time, home, away,
  then home and away goals when played, or the arena when not. Playoff rows have an extra
  round label ("1/4 - B1 (1/5)") before the teams. The year comes from the season
  (Aug–Dec → first year, Jan–Jul → second). Times are Swedish local time.
- Known IDs (league / Sirius team):
  - Elitserien Herr 2025/26: `17893` / `1447886` (33 matches: 26 league + 7 playoff)
  - Elitserien Herr 2026/27: `28500` / `1584303`
  - Svenska Cupen Herr 2026/27: `28559` / `1606518`
  New seasons' IDs are on `https://www.profixio.com/app/lx/SBF?t=competitions`.
- My call: keep these IDs in a small config constant in code, one entry per season and
  competition, updated once a season. Auto-discovery from the competitions page is possible
  but more fragile; leave it as a later improvement.
- The scraper must fail loudly (Sentry) if the page structure changes, and never wipe stored
  matches when a scrape returns nothing.

### Rejected sources

Allsvenskan's undocumented GraphQL feed (could break silently, no cup games), SvFF's Fogis
(needs the club to apply), Sportradar (paid), scraping svenskfotboll.se (blocked by
robots.txt).

## Approaches considered

1. **TheSportsDB for football + Profixio scraping for bandy.** Free, working today. Chosen.
2. Allsvenskan's GraphQL feed for football + Profixio. Undocumented, no cup games.
3. Ask IK Sirius for Fogis Club access + Profixio. Most solid, but depends on the club.

Each source sits behind its own small adapter, so switching football to option 3 later means
replacing one file.

## Data model

New enum `Sport { FOOTBALL, BANDY }` and enum `CompetitionType { LEAGUE, CUP, PLAYOFF }`.

New model `SiriusMatch` (every Sirius match, home and away):

- `id` (cuid), `source` (`THESPORTSDB` | `PROFIXIO`), `externalId` (unique per source)
- `sport`, `competition` (e.g. "Allsvenskan", "Svenska Cupen", "Elitserien"),
  `competitionType`, `season` ("2026", "2025/26")
- `kickoff` (DateTime, UTC), `homeTeam`, `awayTeam`, `venue?`
- `siriusGoals?`, `opponentGoals?`, `siriusHome` (Boolean), `opponent` (normalised name)
- timestamps

`VastraEvent` gets:

- `siriusMatchId String?` (no relation at DB level, `relationMode = "prisma"`)
- `sport Sport?` — set from the linked match, or by an admin for an unmatched trip.
  Never set from a guess.
- `matchLinkedManually Boolean @default(false)` — the sync never changes a manual link
  (covers both an admin-picked match and an admin-set sport with no match)

Distances are not stored in the database: see below.

## Syncing and linking

New cron procedure `cron.syncSiriusMatches` (key-authenticated like the others):

1. Football: fetch the current Allsvenskan season's rounds and the Svenska Cupen seasons
   touching the current year; upsert `SiriusMatch`.
2. Bandy: fetch each configured Profixio team page for the current and previous season;
   upsert.
3. Link: for each `VastraEvent` without a manual link, find the `SiriusMatch` whose
   normalised opponent equals the event's opponent and whose kickoff falls between the trip's
   departure (`VastraEvent.date`) and 36 hours after it. Set `siriusMatchId` and `sport`.
   The opponent comes from the event name (`"{enemyTeam} - {dd MMMM}"`, built in
   `src/server/utils/cron.ts`) through the alias table.
4. Unmatched past trips stay out of every rewind until an admin links a match or sets the
   sport (my call, following the anti-goal: a European game or anything else that isn't a
   Sirius match must not quietly count). The admin list shows a suggested sport for each
   (keyword "bandy"/"fotboll" in name or description, then month: Nov–Mar bandy, Apr–Oct
   football) to make confirming quick; the suggestion is computed on the fly, not stored.
   A trip with an admin-set sport and no match counts as a trip, kilometres and time, but
   contributes nothing to results.

Cron jobs are WP-Cron events in the WordPress theme (`deploy/README.md`, "Operating"), so the
new job needs a WordPress-side entry, run daily. That is outside this repo.

One-off backfill: a script in `scripts/` (run with `pnpm script`) that runs the sync for
past seasons back as far as booking data goes. How far that is is still open (the owner
will check).

Admin: a list of past trips with their linked match, sport and result, filterable to
"unmatched/guessed", where an admin can pick a match or set the sport by hand.

## Distance and time

- Always measured from Uppsala to the opponent's city.
- A hand-maintained table in code (`src/server/utils/rewind/distances.ts`): normalised
  opponent (per sport, as clubs share names across sports) → `{ city, km }`, one-way road
  kilometres. About 40 entries; the builder fills it from a route planner.
- Trip distance = 2 × km. Trip time = distance ÷ 75 km/h (bus and train alike).
- Unknown opponent: the trip still counts, kilometres and time are left out, and the admin
  list flags the missing entry.

## Stats

Core (the four asked for):

1. Away trips this year/season.
2. Kilometres travelled (rounded, "ca 4 200 km"), with a comparison for fun
   (e.g. "som Uppsala–Rom").
3. Time travelled (hours).
4. Points seen: league games only, 3/1/0 for football, 2/1/0 for bandy. Cup and playoff games
   count in the win/draw/loss record but give no points.

Extra (my proposal, the builder may drop any that turn out awkward):

5. Win/draw/loss record and goals seen.
6. Biggest win seen.
7. Longest trip.
8. Most visited opponent/ground.
9. Trips per month (a small bar chart).
10. Lucky charm: Sirius' win rate on the user's trips vs on all away games that period.
11. Rank among travellers ("en av topp 10 %"), as a percentile only, never names.
12. Bus vs train.
13. Booking habit: how early before departure they usually book.
14. First trip on record ("Din första resa med oss: …") when it's in the data.

Users with no trips that period see a friendly empty state pointing to `/bortaresor`.

## Pages and sharing

- Routes (Pages Router, Swedish): `/aret-som-gatt` lists the rewinds available to the user;
  `/aret-som-gatt/fotboll/2026` and `/aret-som-gatt/bandy/2025-26` show one. Signed-in only;
  others are sent to `/loggain`.
- Full-screen, swipeable cards, one stat per card, sport-specific colours and copy, ending in
  a summary card with "Dela".
- Share image: one 1080×1920 summary per rewind, generated on the server for the signed-in
  user only (e.g. `next/og` `ImageResponse` in an API route), never at a public URL. On mobile
  "Dela" uses the Web Share API with the image file; elsewhere it downloads.
- Server: `user.getRewind({ sport, period })` (`userProcedure`), logic in
  `src/server/utils/user/getRewind.ts`.

## Release gating

- Feature flag `NEXT_PUBLIC_ENABLE_REWIND` in `src/utils/featureFlags.ts` / `src/env.mjs`.
- A config constant lists each rewind with its `opensAt` date. Football: early December.
  Bandy: set by hand once the final's date is known. Admins can view any rewind before it opens.

## Testing

Integration tests in `test/` with the existing helpers:

- Trip counting rules (held seat, transferred to/away, cancelled, refunded, payer-only).
- Linking (date window, aliases, manual link kept), points rules per sport and competition type.
- Source adapters against saved fixtures: TheSportsDB JSON via MSW, Profixio HTML (a saved
  copy of a team page, including a playoff row and an unplayed row).

## Left to the builder

- Card design, animation library and exact copy (Swedish).
- The distance table's values.
- How the admin list looks.
- Whether the sync for older seasons runs from the script only or also from admin.
