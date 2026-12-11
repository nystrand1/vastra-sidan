import type { PrismaClient } from "~/generated/prisma/client";
import { captureException } from "@sentry/nextjs";
import { sendTripCancelledEmails } from "~/server/utils/email/sendTripCancelledEmails";
import { isBusCancelled } from "./isCancelled";
import { refundSeat } from "./refundSeat";
import { seatsToRefund } from "./seatsToRefund";

type Cancellable = { cancelledAt: Date | null; cancelReason: string | null };

/**
 * A payment that was already being processed when its bus was cancelled can't be stopped, and
 * lands afterwards. Its seats on a cancelled bus (or trip) are refunded in full, and their
 * travellers get the cancellation email instead of a confirmation.
 *
 * @returns the ids of the seats refunded here; the others are a normal booking
 */
export const refundLateBooking = async (
  prisma: PrismaClient,
  participants: {
    id: string;
    bus: ({ id: string; name: string } & Cancellable) | null;
    event: { name: string; date: Date } & Cancellable;
  }[]
): Promise<Set<string>> => {
  const late = participants.filter((p) => isBusCancelled(p.bus, p.event));
  if (late.length === 0) return new Set();

  const seats = await seatsToRefund(prisma, { participantIds: late.map((p) => p.id) });
  for (const seat of seats) {
    const outcome = await refundSeat(prisma, {
      participantId: seat.participantId,
      payment: seat.payment,
      amount: seat.amount,
      attempt: seat.attempt
    });
    if (outcome.status === "refused" || outcome.status === "unreachable") {
      // Recorded (or not) like any cancellation refund; an admin retries it from the trip page
      captureException(outcome.error, { extra: { participantId: seat.participantId } });
    }
  }

  // One email per cancelled bus, or one for the whole trip
  const byBus = new Map<string, typeof late>();
  for (const p of late) {
    const key = p.event.cancelledAt ? "trip" : p.bus!.id;
    byBus.set(key, [...(byBus.get(key) ?? []), p]);
  }
  for (const [key, group] of byBus) {
    const { event, bus } = group[0]!;
    const ids = new Set(group.map((p) => p.id));
    await sendTripCancelledEmails(
      seats.filter((seat) => ids.has(seat.participantId)),
      {
        eventName: event.name,
        eventDate: event.date,
        busNames: new Map(bus ? [[bus.id, bus.name]] : []),
        wholeTrip: key === "trip",
        reason: (key === "trip" ? event.cancelReason : bus?.cancelReason) ?? null
      }
    );
  }
  return new Set(late.map((p) => p.id));
};
