# Member price from the membership, not a tick box — design

Date: 2026-12-11
Status: Proposed

## Why

On an away-trip booking the booker ticks "Medlem" for each passenger, and the server prices the
seat from that tick without checking it. Nothing is known to be going wrong, but member price
runs on trust. Now that members can sign in, the site can also fill the boxes in for them.

## Goals

- The server decides member price for each passenger from that passenger's email: member price
  when the email belongs to a member with a membership that has not ended at the time of booking.
  This is the rule `isMemberEmail` already uses, so a 2026 membership counts for a January 2027
  trip that is open for booking.
- A membership gives member price to one seat per trip. A parent who books two children with
  their own email gets member price for one seat, not three.
- The form shows each passenger's member status as soon as their email is filled in, and the
  total follows it. This works the same for every passenger, signed in or not.
- "Ungdom" is ticked automatically when the email has a current youth membership (same age rule:
  up to and including the year you turn 20).

## Non-goals

- Proving the traveller is the person who owns the email. The confirmation and the cancellation
  link go to that inbox, which is the deterrent.
- Checking age. "Ungdom" stays a box the booker ticks. Family memberships do not say which family
  members are young, so they never tick it.
- Transfers of an already paid seat, the price list on the trip pages, and the confirmation email
  stay as they are.

## Anti-goals

- A member booking with another email than their membership's gets member price. They do not,
  and that is intended.
- Several seats at member price on one member's email.
- A lookup that tells anyone who has booked which trip.
- A lookup that lets someone run through a list of emails to find members.

## Approaches

Both approaches price on the server from the email; they differ in how the form learns the status
before payment.

1. **Check as you type (chosen).** The form asks the server about each email once it looks
   complete and gets yes/no back (member, youth membership). Status, "Ungdom" and the total update
   at once for every passenger. Costs a small leak (is this email a current member?), held down by
   a per-IP limit and a yes/no answer.
2. **Signed-in only.** No lookup while typing. The signed-in user's status comes from the session
   (`isMember`); everyone else sees "Medlemspris räknas när du betalar" and the real total only in
   the payment window. Nothing leaks, but group bookings and signed-out bookers see a total that
   changes at payment.

Dropped: a lookup only for signed-in users. Anyone can make an account with an email, so it guards
little more than 1 and is worse for signed-out bookers.

## Design

### Server

- A helper in `src/server/utils/member/` gives `{ member, youth }` for an email: `member` is a
  membership whose `endDate` has not passed (as `isMemberEmail`, which can build on it), `youth` is
  one of those memberships being `YOUTH`. Memberships are attached only when their payment
  succeeds and removed on refund, so the database is the truth.
- A public query `eventPayment.membershipStatus({ email })` answers `{ member, youth }`, or
  `null` when the caller is over the limit. It is not behind `membershipProcedure`: members
  exist in the database whether or not sign-up is open. It takes no trip and never says whether
  the email has booked one; that shows only in the payment window's total.
- The limit is per IP: 100 lookups an hour, in memory, like the per-email sign-in limits in
  `src/server/utils/accounts/emailLimits.ts`. The IP is read from `x-forwarded-for` behind the
  local proxy (as Better Auth does) and added to the tRPC context. Callers without a request
  (tests, the SSR helper) are not limited.
- `requestStripePayment` no longer takes `member`. It looks up each passenger's email and prices
  from that; `youth` still comes from the form. One seat per membership per trip:
  - in one booking, only the first passenger with a given email gets member price;
  - none does if that email already holds a member-priced seat on the trip (`member: true`,
    same email, and `seatHoldingPassengerWhere()`, so paid or waiting for payment, not refunded or
    released). Cancelling or transferring that seat frees it.
  
  Matching the passenger's name against the member's was considered and dropped: nicknames and
  spelling would turn real members away. `Participant.member` is saved from the lookup, so
  the "Medlem" badge on the admin passenger list is now checked. A form cached from before the
  release still sends `member`; Zod strips it.
- `requestStripePayment` returns the amount with the client secret, and the payment window shows
  that amount, so a form that could not look a member up never shows a wrong total there.

### Form (`AwayGameForm`)

```
Passagerare 2
Email:  anna@exempel.se
✓ Medlem!
☐ Ungdom (t.o.m. året man fyller 20)
                               Summa: 350 kr
```

- The "Medlem" checkbox goes. Under the email, nothing until it looks complete; then
  "Verifierar medlemskap..." until the lookup answers, and then "Medlem!", "Inte medlem",
  "Medlemskapet är redan använt på denna resa" (the membership already holds a member seat on
  this trip, paid or waiting for payment), or, when the lookup answered `null` or failed,
  "Medlemspris räknas när du betalar". (Copy changed after review, 2026-12-15.)
- A passenger whose email is already used by an earlier passenger in the form gets no lookup of
  its own. When that email is a member's, it shows "Medlemspriset kan bara nyttjas en gång per
  medlem och resa". Passenger 1 is prefilled from the account, so a signed-in member normally
  keeps the member seat.
- Children on a family membership get member price with their own email, the one on the
  membership; typing it shows "Medlem".
- "Ungdom" is ticked when the lookup says youth, unless the booker has already changed that box.
  If it was ticked automatically and the email changes to one without a youth membership, it is
  unticked again.
- The total prices each passenger from their status; an unknown status counts as non-member.

### Admin

Adding a passenger by hand (`admin.addParticipant`) keeps the manual "Medlem" tick: admins may
know something the database does not.

## Tests

- Booking: member price only for an email with a current membership; an ended membership gives
  full price; a sent `member: true` is ignored; youth membership with "Ungdom" ticked gives youth
  member price; `Participant.member` is saved from the lookup.
- One seat per membership: three passengers on one member's email give one member price; a
  second booking on the same trip with that email gets none while the first seat is held, and
  gets it again once that seat is cancelled or its hold has expired.
- `membershipStatus`: member, youth member, not a member, ended membership; over the limit
  answers `null`.
- Existing tests that book with `member: true` seed a member with that email instead.

## Left to the builder

Debounce timing, the exact Swedish wording and styling of the status line, and how the limit
counter is shared with `emailLimits.ts`.
