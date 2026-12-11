import type { PrismaClient } from "~/generated/prisma/client";
import { captureException } from "@sentry/nextjs";
import { isBusCancelled } from "./isCancelled";
import { refundSeat } from "./refundSeat";
import { seatsToRefund } from "./seatsToRefund";
import { sendCancellationNotices } from "./sendCancellationNotices";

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
    bus: { cancelledAt: Date | null } | null;
    event: { cancelledAt: Date | null };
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

  await sendCancellationNotices(prisma, { participantIds: late.map((p) => p.id) });
  return new Set(late.map((p) => p.id));
};
