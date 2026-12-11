# Cancel a bus or a whole trip, with full refunds

## Why
Sometimes a bus doesn't get enough signups to run, or a trip falls through. Today the site has
no way to cancel one: the only refund in the code is a traveller cancelling their own seat, so an
admin has to refund everyone by hand in the Stripe dashboard. People are then out their money for
the 5–10 working days a card refund takes, and nobody is told anything by the site.

## Goals
- An admin cancels one bus ("Ställ in bussen") or a whole trip ("Ställ in resa") in one click.
- Every paid traveller on it gets their full price back, Stripe fee included (the association
  pays the fee).
- Everyone affected is told by email, and by push if they have trip notifications on.
- A cancelled bus or trip stays cancelled: it can't be booked, and the WordPress sync can't
  bring it back.

## Non-goals
- Pay-later signups with a minimum number of travellers (see Approaches).
- Writing the cancellation back to WordPress.
- Undoing a cancellation. To run a bus again, add a new bus in WordPress.
- Cancelling automatically at a deadline. An admin always decides.
- Closing out a refund that keeps failing (e.g. a closed card) as "paid back another way". It
  stays failed on the Återbetalningar card; the admin pays the traveller another way.

## Approaches considered
**What to build**
1. *Pay-later signups:* sign up for free until a bus reaches its minimum (WordPress already has
   an unused `requiredSeats` field per bus), then email payment links with 24 h to pay. Dropped:
   it only saves the Stripe fee on buses that get cancelled. For 25 travellers × 250 kr that's
   25 × (1.5 % × 250 + 1.80) ≈ **139 kr per cancelled bus** (Swish: 25 × (1 % × 250 + 3.00) =
   137.50 kr). Stripe charges nothing to refund a card but keeps the original fee, so the fee is
   paid once, not twice. That isn't worth a few days of work and a more complicated booking flow,
   in which "booked" no longer means "paid" in about ten places.
2. **Admin cancel with full refunds (chosen):** fixes the real pain, the manual refunding, in
   about 1–2 days, reusing the per-traveller refund plumbing from self-cancellation.

**Where the cancellation is stored**
1. **On the site's side only (chosen):** `cancelledAt` and `cancelReason` columns that the
   WordPress sync never writes, like the rewind's match link today. Every trip page, list and
   seat check reads the site's database, never WordPress, so this alone stops the sync from
   bringing a cancelled trip or bus back.
2. *Also tick an "Inställd" box in WordPress:* rejected. It needs write access to WordPress and
   an ACF field set up by hand, and it can fail halfway if WordPress is down. It also gives two
   places that say whether a trip is cancelled, and the site's own record would have to win
   anyway.

## Design

**Data**
- `VastraEvent.cancelledAt DateTime?`, `VastraEvent.cancelReason String?`
- `Bus.cancelledAt DateTime?`, `Bus.cancelReason String?`
- The sync's types leave these columns out, so `upsertEvent`/`upsertBus` never write them (same
  pattern as `siriusMatchId`).
- `PushKind.TRIP_CANCELLED`, with once-keys `bus-cancelled:<busId>` and `trip-cancelled:<eventId>`.

**Two trip states** (agreed with the admin redesign, `2026-12-09-admin-bussresor-design.md`)
- **Inställd:** `cancelledAt` is set, because an admin cancelled the trip here and everyone was
  refunded. It can't come back.
- **Inte publicerad:** `active === false` (unpublished, private or deleted in WordPress) and not
  cancelled. Bookings are left alone, and the trip comes back if it's published again.
- When both apply, **Inställd wins** in every label. Whether a trip is listed on the public
  site still follows `active`, as today (my call: an editor who hid a trip meant to hide it).
  The trip's own page and the travellers' bookings still say "Inställd".
- The redesign already labels unpublished trips "Inte publicerad" (overview card, past-trips
  table, trip page header). This feature adds a "Ställ in resa" button to the overview card of
  an unpublished trip ("**Inte publicerad** i WordPress. N passagerare kvar.") when there are
  passengers to refund.
- A bus is cancelled only through "Ställ in bussen". Its tile shows "Inställd" instead of
  "n/seats".

**Admin: `/admin/events/[id]`** (placed in the redesigned pages, checked against them as built)
- "Ställ in resa" sits in the trip page header, next to "Ladda ner passagerarlista" and "Lägg
  till passagerare", styled as a danger button. On a phone it sits with them in the Bussar card.
- "Ställ in bussen": the bus tiles are filter toggles, so the button can't sit inside one. It
  appears under the tiles while a bus is selected ("Ställ in Buss 3").
- Both are shown only before departure, and only for buses and trips that aren't already
  cancelled.
- A confirm dialog shows how many travellers will be refunded and the total amount, and takes an
  optional reason (e.g. "För få anmälda", "Matchen flyttad"). The reason goes into the emails and
  shows on the trip page.
- An "Återbetalningar" card on the trip page shows how many refunds are done, on their way and
  failed, with "Försök igen" for the failed ones. It's needed because the passenger list counts
  only paid travellers who haven't been refunded, so after a cancellation they drop out of it.
- The passenger page's bus picker disables cancelled buses, the same way it disables full ones.
- Procedures: `admin.cancelBus({ busId, reason? })`, `admin.cancelEvent({ eventId, reason? })`.
  Running either one again on a cancelled bus or trip is the retry: it refunds only who isn't
  refunded yet.

**What cancelling a bus does, in order**
1. With the bus row locked, set `cancelledAt` and the reason. From here nothing can book it.
2. Cancel any unpaid booking still holding a seat on the bus (`cancelPendingPayment`). If that
   booking also has travellers on another bus, it's cancelled whole and they book again: they
   hadn't paid.
3. Send the push to the bus's travellers *before* refunding. The trip audience leaves out
   refunded and pending seats, so after the refunds it would be empty.
4. For each traveller on the bus who has paid and isn't already cancelled or refunded:
   - paid: refund the full `payAmount` (with the existing fallback for older bookings) against
     their payment, with `metadata.participantId` and an idempotency key per traveller and
     attempt, and record a CREATED `StripeRefund` row. The existing webhook records the outcome
     and sets `cancellationDate`.
   - free (0 kr, added by an admin): record a no-refund row and set `cancellationDate`, like
     `cancelBooking` does.
   - Stripe refuses: record an ERROR row; the admin can retry.
   - The 36-hour rule and `refundable: false` don't apply: those rules are for travellers
     cancelling themselves.
   - A seat already refunded from the Stripe dashboard isn't refunded again: the webhook ties a
     dashboard refund that completes a trip payment to the seats still booked on it (split by
     price) and frees them. A partial dashboard refund can't be tied to a person; it's reported
     to Sentry and left as before.
5. Emails, sent before the refunds by the same background job (see Builder's calls). Each seat
   is marked once its email is sent (`cancelNoticeSentAt`), so a retry or a second cancel emails
   only who wasn't told. The copy says the money will be paid back, not that it's on its way:
   - every seat holder: "Bussen är inställd" with the reason, and where the money goes;
   - whoever gets the money, when that isn't the holder (the payer of a group booking, or the
     original buyer of a transferred seat): one email listing the seats refunded and the amount.
     A transferred seat's new holder is told the money went to the original buyer.
6. Revalidate the trip pages.

"Ställ in resa" sets the trip's `cancelledAt` and does the same for all its buses, with one push
and one email per person, not one per bus.

**The rest of the site**
- Booking (`requestStripePayment`), changing bus (traveller and admin), an admin adding a
  traveller, and transferring a seat are all refused for a cancelled bus or trip.
- Trip page: a cancelled trip shows "Resan är inställd" and the reason, with no booking form. A
  cancelled bus shows as "Inställd" and can't be picked.
- `/bortaresor`: a cancelled trip stays in the list marked "Inställd" until its date passes.
  Cancelled buses don't count toward the trip's seats.
- Start page: a cancelled trip isn't listed under "Kommande bortaresor" (your call, after
  review). Cancelled buses don't count toward a listed trip's seats.
- `/mina-bussresor` and the manage-booking page show a cancelled seat as "Inställd", with the
  refund on its way or done.
- Webhook: if a payment succeeds for seats on a cancelled bus (someone paying the moment it was
  cancelled), treat it as a paid booking: refund those seats in full right away and send them the
  cancellation email. Seats in the same payment on a bus that still runs keep their booking and
  get the normal confirmation.
- Push: `sendTripNotifications` (few seats, cancellation reminder) and the extra-bus announcement
  skip cancelled trips and buses.
- Admin trip list: cancelled trips are marked "Inställd".

## Builder's calls
- Refunds run in a background job, five at a time, not inside the admin request. Apache's
  `ProxyTimeout` is 60 s and a 12-bus trip has ~600 travellers. The request marks the buses
  cancelled, releases unpaid holds, sends the push and answers with how many refunds started.
  Jobs for the same trip run one after another. Each job first emails everyone on the cancelled
  buses not told yet (`Participant.cancelNoticeSentAt`, set after the email), then refunds who
  isn't refunded yet. So a retry, or cancelling again, makes up for a job cut short by a restart.
  The emails go before the refunds: seconds instead of minutes for a full trip.
- Two more admin procedures: `admin.getCancellation` (the dialog's figures and the
  "Återbetalningar" card, which refetches every 3 s while the job runs) and
  `admin.retryCancellationRefunds` ("Försök igen"). Running `cancelBus`/`cancelEvent` again
  still works as a retry too.
- The refund is `refundSeat`, shared with the traveller's own `cancelBooking`, with the same
  idempotency key (`cancel-<participantId>-<attempt>`). A traveller cancelling while the admin
  cancels the bus gets one refund: Stripe rejects the second request because the amount differs.
- A payment that lands on a cancelled bus is refunded in the webhook itself (a few seats at
  most), and the payer's summary leaves those seats and their amount out.
- Emails go out five at a time, for SES's sending rate.
- A traveller who had cancelled themselves before the bus was cancelled gets no email and keeps
  seeing their own cancellation ("Avbokad"), not "Inställd. Du får tillbaka hela beloppet."
- Email and push copy, in Swedish, following `EventSignUp` and the existing push copy.
- A traveller who cancelled themselves before the bus was cancelled keeps their refund minus
  the fee. They aren't topped up.
- Tests in `test/events/cancel-bus.test.ts`, driven by `fakeStripe`:
  - a single paid booking;
  - a group split across buses (only the cancelled bus is refunded);
  - a free booking;
  - a transferred seat (the original buyer is refunded and both people are emailed);
  - an unpaid hold is released;
  - a refund failure, then a retry;
  - a double click gives one refund per traveller;
  - booking or changing to a cancelled bus is refused;
  - a sync after cancelling leaves the bus and trip cancelled;
  - the push is sent once;
  - a payment that succeeds after cancelling is refunded;
  - cancelling a trip covers all its buses.
