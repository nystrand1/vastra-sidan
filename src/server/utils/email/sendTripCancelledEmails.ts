import { captureException } from "@sentry/nextjs";
import { render } from "react-email";
import TripCancelled, {
  type TripCancelledProps,
  tripCancelledSubject
} from "~/components/emails/TripCancelled";
import { env } from "~/env.mjs";
import type { SeatToRefund } from "~/server/utils/tripCancellation/seatsToRefund";
import { inParallel } from "~/server/utils/tripCancellation/inParallel";
import { normaliseEmail } from "~/utils/email";
import { sendSesEmail } from "./sendSesEmail";

/** SES limits how many emails a second we may send; a full trip has hundreds. */
const EMAIL_CONCURRENCY = 5;

type Person = {
  email: string;
  heldSeats: string[];
  refund: { amount: number; seats: string[] } | null;
  moneyGoesTo: TripCancelledProps["moneyGoesTo"];
};

/**
 * Who the money for a seat goes back to: whoever paid, else (older bookings) the person who held
 * it before its first transfer, else the holder.
 */
const recipientOf = (seat: SeatToRefund) =>
  normaliseEmail(seat.payment.payerEmail ?? seat.originalBuyerEmail ?? seat.email);

/** One entry per person (normalised email): the seats they hold, and what they get back. */
export const peopleToEmail = (seats: SeatToRefund[]): Person[] => {
  const people = new Map<string, Person>();
  const person = (email: string) => {
    let p = people.get(email);
    if (!p) {
      p = { email, heldSeats: [], refund: null, moneyGoesTo: null };
      people.set(email, p);
    }
    return p;
  };

  for (const seat of seats) {
    const holder = person(normaliseEmail(seat.email));
    holder.heldSeats.push(seat.name);
    if (seat.amount <= 0) continue;

    const recipient = person(recipientOf(seat));
    recipient.refund ??= { amount: 0, seats: [] };
    recipient.refund.amount += seat.amount / 100;
    recipient.refund.seats.push(seat.name);
  }
  // Said only to a holder who gets nothing back themselves
  for (const seat of seats) {
    const holder = people.get(normaliseEmail(seat.email))!;
    if (seat.amount > 0 && !holder.refund) {
      holder.moneyGoesTo = seat.originalBuyerEmail ? "buyer" : "payer";
    }
  }
  return [...people.values()];
};

/**
 * Emails everyone on the cancelled buses, and whoever paid for their seats, once each. Best effort:
 * a failed email is reported and the rest still go out.
 */
export const sendTripCancelledEmails = async (
  seats: SeatToRefund[],
  context: {
    eventName: string;
    eventDate: Date;
    busNames: Map<string, string>;
    wholeTrip: boolean;
    reason: string | null;
  }
): Promise<void> => {
  const busName = (busId: string) =>
    context.wholeTrip ? null : (context.busNames.get(busId) ?? null);
  // One bus per call unless the whole trip is cancelled
  const name = seats[0] ? busName(seats[0].busId) : null;

  await inParallel(peopleToEmail(seats), EMAIL_CONCURRENCY, async (p) => {
    try {
      await sendSesEmail({
        to: p.email,
        subject: tripCancelledSubject(context.eventName, name),
        body: await render(
          TripCancelled({
            eventName: context.eventName,
            eventDate: context.eventDate,
            busName: name,
            reason: context.reason,
            heldSeats: p.heldSeats,
            refund: p.refund,
            moneyGoesTo: p.moneyGoesTo,
            websiteUrl: env.WEBSITE_URL
          })
        )
      });
    } catch (error) {
      captureException(error);
    }
  });
};
