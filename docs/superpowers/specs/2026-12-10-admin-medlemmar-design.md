# Admin · Medlemmar — design

Design A ("Tabellen först") from the canvas "Admin – Medlemmar: 3 förslag"
(https://claude.ai/artifact/2NjPtpW9sZiZPn5stwXUJ1, artboards `Main`, `AMedlem`, `ANy` and their
phone versions), plus three new features: a season picker with a "not renewed" list, membership
and payment history, and editing a member's name.

## Why

Admins use `/admin/members` to look people up, add honorary members and export the list. Today:

- The list only shows members who are active right now. Last season's members and people who
  haven't renewed can't be found or exported.
- Search is split into an email box and a name box, phone can't be searched, and the type filter
  has no "Heders" option.
- The member page hides the email and phone fields when they're empty, so they can't be filled
  in. Its two save icons both save the whole form. The name can't be changed.
- A member whose membership has ended can't be opened at all (404).
- The CSV doesn't quote fields, so a comma in a name shifts the columns.
- Honorary members show "Blev medlem 1997-04-29", a placeholder date.
- The pages don't match the trip pages that were just rebuilt (cards, spacing, phone layout).

## Goals

- One list with a "Visa" picker: active members (default), any earlier season, or "Har inte
  förnyat efter <season>". Counts, the type filter, search, sorting, paging and the CSV all follow
  the picker.
- One search box for name, email or phone.
- A member page that works for every member, current or not, with contact details (name
  included) saved by one button, the family, and every membership with its payment.
- Adding a member from admin adds an honorary member.
- Cards, spacing and phone layout match the trip and passenger pages.

## Non-goals

- Changing the family owner, removing someone from a family, deleting a member.
- The member's bus trips on the member page.
- A members check on the trip pages.
- Any change to the public sign-up, Stripe, refunds or the WordPress sync.
- The `/admin` start page's member count (keeps using `getActiveMembers`).

## Anti-goals (a failure even if it "works")

- An admin opens a member from the list and gets a 404.
- Saving contact details silently fails, or overwrites another member, when the email is taken.
- The CSV changes columns or their order.
- A past season's "Blev medlem" shows this year's payment date.
- On a phone, adding a member or downloading the list needs sideways scrolling or zooming.

## Approaches

Three designs were drawn: A puts the table first, B is a search box with a side panel, and C groups
the list by household. **A was picked.** It is closest to today's page and to the rebuilt trip
pages, and it suits working through the whole list, which the season picker and "not renewed"
list are for. B would suit one-off lookups best, but it needs a split view that no other admin
page has. C's household grouping makes counting and the CSV harder to read.

Of the six features suggested on the canvas, 1 (season picker and "not renewed"), 2 (history)
and 3 (edit name) are in. Family owner changes, removing from a family and deleting are left
for later, because they touch payments and families.

## Definitions used throughout

- **Season** = all non-honorary `Membership` rows that share a `wordpressId` (the sync creates
  FAMILY, REGULAR and YOUTH for each WordPress membership). Its name is the rows' `name`
  ("Medlemskap 2026"), and its end is their latest `endDate`. A season has **ended** when its end
  is before now. Honorary memberships are not seasons.
- **Active member** = has a membership with `startDate ≤ now ≤ endDate`, as today's
  `getActiveMembers`. Their **row membership** is the active membership with the latest `endDate`.
- **Season member** (for season S) = has a non-honorary membership whose `wordpressId` is S's,
  or is an honorary member. The row membership is the honorary membership if they have one, so
  an honorary member who also paid for S counts once, under Heders, as in the active view;
  otherwise it is the S membership. Honorary members count in every season, including ones before
  they became honorary: there is no date per member for that (decided 2026-12-11). (Honorary rows
  are filtered by type, not by `wordpressId`, in case a hand-made one reused a season's id.)
- **Not renewed after S** = a non-honorary season member of S who has no membership with
  `endDate ≥ now`, so nothing active and nothing bought for later. Honorary members never appear
  here. Offered only for the latest ended season.
- **Payment for a membership.** Only the member's SUCCEEDED `StripePayment`s count. Card payments
  are deduplicated by `stripePaymentId`, as `getMyMemberships` does. Admin rows
  (`admin-comp-<ownerId>`) can repeat one id across seasons, so they count one by one.
  - **Linked:** a payment whose `membershipId` is the membership. If there are several, take one
    that isn't refunded, then the newest.
  - **Unlinked:** payments made before `membershipId` existed have it null. So do admin rows made
    before 2026-11-22 (the backfill never set it), and `addFamilyMember` connects all of the
    owner's payments to a new family member. Go through the member's non-honorary memberships
    without a linked payment, oldest `endDate` first. Give each the oldest unused null payment
    that isn't refunded and was created between that membership's `startDate` and `endDate` (it
    could only be bought while on sale). Otherwise the membership has no payment.
  - A payment linked to some other membership is never used as an unlinked one. Honorary
    memberships only ever get a linked payment.
- **Blev medlem** = the creation time of the row membership's payment. If there's no payment, show
  "Hedersmedlem" for an honorary membership and "–" otherwise. When sorting, rows without a date
  come last in both directions.
- **Admin-added payment** = `stripePaymentId` starts with `admin-comp-` (always 0 kr).
- **Refunded** = the payment has a `StripeRefund` with status `REFUNDED`.
- **Type labels**:

  | Type | Label | Chip colours |
  |---|---|---|
  | REGULAR | Ordinarie | blue |
  | YOUTH | Ungdom | orange |
  | FAMILY | Familj | teal |
  | HONORARY | Heders | yellow |

  The CSV keeps today's long names: "Ordinarie medlemskap", "Ungdomsmedlemskap",
  "Familjemedlemskap", "Hedersmedlemskap" (`friendlyMembershipNames`).
- **Family owner** = a member on a FAMILY row membership whose `familyMemberShipOwnerId` is null.
  **Family name** = the owner's last name. **Families** = the number of family owners in the
  current rows. Past-season views use today's family links. A member who joined another family
  since then shows that family's name. This is a known limit.
- **Dates** are Swedish without the abbreviation dot ("1 feb 2025", "14 mars 2026"), as on the
  trip pages. Strip the dot from the date part only, so "kl." keeps its dot.

## Look (same as the trip and passenger pages)

- Page: `mx-auto flex w-full max-w-6xl flex-col gap-6 pb-10`, with no side padding of its own
  (the site layout gives 16 px on a phone and 32 px from `md`). Header: breadcrumb
  (`text-sm text-slate-400`), `<h2 className="text-3xl">` title, meta line
  (`text-sm text-slate-400`), `gap-2`. Desktop actions sit on the right of the header,
  `hidden md:flex`.
- Card: `flex flex-col gap-4 rounded-xl bg-slate-800 p-4`, no border. Heading:
  `<h3 className="text-xl font-semibold">`. Cards side by side: `grid gap-4 md:grid-cols-2
  md:items-start`.
- Inside cards:
  - Selectable tiles: `rounded-md border p-2`, `border-slate-700 bg-slate-900`, and
    `border-blue-500 bg-slate-700` when selected.
  - Rows on a phone: `rounded-lg border border-slate-700 bg-slate-900 p-3`.
  - Desktop tables: wrapped in `rounded-md border border-slate-600`.
  - Dividers: `border-t border-slate-600 pt-4`.
- Chips: `rounded-full bg-<c>-500/20 px-2 py-0.5 text-xs text-<c>-300`, with c = blue, orange,
  teal or yellow. "Ägare" uses slate.
- Buttons and fields are at least `h-11`. Dialogs use the shared `Dialog`, as "Lägg till
  passagerare" does: a title, the fields, then one full-width submit button.
- "Mobile" = below `md`. On mobile the header actions move into the first card, as on the trip
  page (Bussar card) and the passenger page (contact card).

## Page 1: `/admin/members`

Header: the breadcrumb "Admin / Medlemmar", the title "Medlemsregister", and a meta line that names
the view: "Aktiva medlemskap", the season name, or "Har inte förnyat efter <season>". Desktop
actions: **Ladda ner medlemslista** (outline, Download icon) and **Lägg till hedersmedlem**
(primary, UserPlus icon).

**Overview card.** Heading "<n> medlemmar" (or "1 medlem"), with the view label on the right. Below
it are five tiles: Alla, Ordinarie, Ungdom, Familj (with "<k> familjer" underneath) and Heders.
Each tile has its type's colour dot, the label and the count for the current view, before search.
Clicking a tile filters the list to that type, and "Alla" clears the filter. The tiles use
`repeat(auto-fit,minmax(120px,1fr))`, so they wrap. Under them: "Klicka på en typ för att bara
visa dem." On mobile the two actions sit at the bottom of this card, behind a divider:
"Lägg till hedersmedlem" first, both full width.

**List card** ("Medlemslista"):

- Toolbar:
  - **Sök**: one input with the placeholder "Namn, e-post eller telefon". It matches the name
    case-insensitively, or the email, or, when the query has a digit, the phone with spaces and
    dashes removed on both sides. Known limit: "070…" doesn't find a phone stored as
    "+46 70…".
  - **Visa**: a select with "Aktiva medlemmar" (the default), then every season by name with the
    newest end first, then "Har inte förnyat efter <latest ended season>" if a season has ended.
  - On mobile only, **Sortera** offers "Namn A–Ö", "Senast blev medlem", "Först blev medlem" and
    "Typ".
  - Labels sit above the fields.
- Desktop table: Namn (sortable), Typ (chip, sortable), E-post, Telefon, Blev medlem (sortable,
  `d MMM yyyy`). A family row shows "Familj <name>" under the name, with " · ägare" on the owner's
  row. The whole row is clickable, and the name is also a link. Headers carry `aria-sort`. The
  default sort is by name, ascending, and type sorts in the order Ordinarie, Ungdom, Familj,
  Heders, then by name.
- Mobile: the same rows as cards (name and chip, the family line, "<email> · <phone>",
  "Blev medlem <date>" or "Hedersmedlem").
- 25 rows per page, with "Visar a–b av n" and "Föregående"/"Nästa". When search is on, the line
  reads "<n> träffar" ("1 träff").
- Changing the view, the type, the search or the sort goes back to page 1. An empty result shows
  "Inga medlemmar matchar.".
- A fresh load shows active members, all types, no search, sorted by name.

**CSV** = the rows left after the view, type and search, all pages, sorted by name A–Ö.
The columns stay exactly as today: `Namn,Email,Telefon,Typ av medlemskap`, a `'` before the
phone, the long type name, and the file name `medlemslista.csv`. Fields are quoted only if they
contain `,`, `"`, a newline or a carriage return, with quotes doubled (the passenger CSV's rule).

## Page 2: `/admin/members/[id]`

Opens for any member, active or not. An unknown id shows "Medlemmen finns inte."

**Header.**

- The breadcrumb "Admin / Medlemmar / <name>", then the title: the name, the type chip and an
  "Ägare" chip for a family owner.
- The meta line, by case:
  - With a payment: "<membership name> – <Typ> · blev medlem <d MMM yyyy> kl. <HH:mm>".
  - Honorary without a payment: "<membership name> · Hedersmedlem".
  - Any other active membership without a payment: "<membership name> – <Typ>".
  - No active membership: "Inget aktivt medlemskap". The title then has no type chip.
- Desktop actions for an active member only: **Skicka medlemslänk** (Mail icon, toast as today)
  and **Visa medlemskort** (IdCard icon, link `/medlem/<token>`).

**Kontaktuppgifter card.**

- Fields: Förnamn, Efternamn, E-post, Telefon, always shown even when empty.
- One **Spara ändringar** button, `md:w-fit`, disabled until something changes. The toasts are
  today's: "Uppdaterar...", "Uppdaterad!", and on failure the server's message for a taken email,
  otherwise "Något gick fel, försök igen senare.".
- Rules: first and last name are required ("Ange förnamn", "Ange efternamn"), the email must be
  valid, and the phone may be empty.
- If the email belongs to another member, nothing is saved and the error reads "E-postadressen
  används redan av en annan medlem.".
- On mobile, the two actions follow the button, full width (active member only).

**Familj <name> card.** Shown only when the active membership is FAMILY.

- Heading on the left; "<n> av 4 familjemedlemmar" on the right.
- One row per other family member: the name, an "Ägare" chip on the owner only, and
  "<email> · <phone>". Each row has an **Öppna** button (outline) to that member's page.
- Only members who hold the owner's current family membership are listed, the owner included.
  The server counts the same people when it checks the limit of 4. Members linked to the owner
  in an earlier season who haven't renewed are left out.
- **Lägg till familjemedlem** (outline, UserPlus icon) opens today's add-family-member dialog. It
  shows while there are fewer than 4. The dialog keeps the same fields and toasts, with a
  full-width "Lägg till" button.

**Medlemskap och betalningar card.** One row per membership the member holds, newest end first.
A refund removes the membership from the members (the Stripe webhook does that), so add one row
for each refunded payment linked to a membership the member no longer holds. *(My call: an admin
looking at payments wants to see refunds.)* Desktop is a table and mobile is row cards. Columns:

| Column | Content |
|---|---|
| Medlemskap | `name` |
| Typ | chip |
| Betalning | "<kr> kr · Stripe"; for an admin-added payment, "0 kr · Admin"; " · Återbetald" appended when refunded; no payment: "Hedersmedlem" for honorary, else "Ingen betalning hittad" |
| Datum | the payment's date, else the membership's `startDate`, as `d MMM yyyy` |

Kronor = `amount / 100`, Swedish number format, without decimals when whole. Under the table:
"Alla medlemskap och återbetalningar, senaste först."

## Adding an honorary member

Today the code lets admins add any membership that's on sale. The product owner confirmed
(2026-12-10) that only honorary memberships should be added from admin, and that honorary
membership is one hand-made, open-ended row (the sync never creates one). So honorary members
always appear under "Aktiva medlemmar" and in every season, and the "Visa" picker needs no
honorary entries. After each membership sync the honorary row takes the newest season's card.

**Lägg till hedersmedlem** opens a dialog titled "Lägg till hedersmedlem". At the top is a block
showing the honorary membership, with its name and "Utan betalning". If several honorary
memberships are on sale, a "Medlemskap" select replaces the block. If there are none, the dialog
shows "Det finns inget hedersmedlemskap att lägga till just nu." and no form.

Fields: Förnamn, Efternamn, E-post, with the hint "Finns e-postadressen redan i registret får den
medlemmen hedersmedlemskapet." underneath, and Mobilnummer. There's a full-width submit
"Lägg till hedersmedlem" and the note "Bekräftelsemail med medlemslänk skickas till
medlemmen.".

Server behaviour:

- `getAvailableMemberships` returns only HONORARY memberships that are on sale.
- `addMember` takes one person. It refuses a membership that isn't HONORARY ("Bara
  hedersmedlemskap kan läggas till här") or isn't on sale (today's message).
- It also refuses a member who already holds that exact membership ("Har redan detta
  medlemskap"). The check is by membership id, so an existing REGULAR member can be made
  honorary.
- Otherwise it works as today: `findOrCreateMember`, an `admin-comp-<id>` payment of 0 with
  `membershipId`, connecting the membership, and the confirmation email.
- The family branch of `addMember` goes away. Adding someone to an existing family is still done
  from the member page.

The list and the overview counts refresh after adding. The toasts are today's: "Medlem tillagd" on
success, "Medlemmen har redan detta medlemskap." for "Har redan detta medlemskap", the server's
message for the two refusals above, otherwise "Något gick fel, försök igen!" (reported to Sentry
as today).

## Data and API changes

- `admin.getMemberSeasons` (new query) → `{ wordpressId, name, endDate, ended }[]`, newest end
  first.
- `admin.getMemberList` (new query), input `{ kind: "active" } | { kind: "season", wordpressId }
  | { kind: "notRenewed", wordpressId }` → `MemberListRow[]` (see the plan).
- `admin.getMemberById` works for any member and adds `firstName`, `lastName` and `history`.
  `activeMembership` becomes nullable and `becameMemberAt` nullable (no more 1997 date).
- `admin.updateMember` also takes `firstName` and `lastName`. An email that is taken gives
  `CONFLICT` with the message above.
- `admin.getAvailableMemberships` and `admin.addMember` change as above.
  `adminAddMemberSchema` loses `membershipType` and `additionalMembers`.
- No schema migration.

## Must keep

- **List:**
  - The counts per type and the number of families.
  - Search by name and email.
  - Filtering by type.
  - Sorting by name, type and Blev medlem.
  - Paging.
  - Clicking a row to open the member.
  - The CSV columns.
- **Member page:**
  - Edit email and phone.
  - **Skicka medlemslänk** and **Visa medlemskort**.
  - The family list with the owner marked, links to each family member, and adding a family
    member up to 4.
- Admin-only access: every procedure is an `adminProcedure`.

## Testing

- **Unit tests** for the pure helpers:
  - Payment matching, including old unlinked payments across two seasons.
  - Labels and amounts.
  - Search (name, email, phone with and without spaces or dashes, letters never matching phone
    digits).
  - The CSV (quoting, the `'` before the phone, column order).
- **DB tests** (testcontainer):
  - The three views, including honorary members in the active view.
  - `becameMemberAt` per view.
  - Opening a member without an active membership, and their history.
  - Updating the name, and the email conflict.
  - Honorary-only adding.
- **By hand in a browser** at 375, 768 and 1280 px:
  - The list in each view.
  - Search by phone.
  - The CSV with a comma in a name.
  - Adding an honorary member.
  - A family owner, a family member and an expired member.
  - Saving a name, and saving a taken email.

## Left to the builder

- Component and file names under `src/components/admin/Medlemmar/`.
- How each page's components are split.
- Whether the list filters and sorts on the client. My call: yes, as `PastTrips` does, because
  the views are at most a few hundred rows.
