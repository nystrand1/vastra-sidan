import type { StripeRefund } from "~/generated/prisma/client";
import { participantRefundState } from "~/server/utils/refunds";

/** Shown when someone tries to book, change, transfer or cancel a seat on a cancelled bus. */
export const BUS_CANCELLED_MESSAGE = "Bussen är inställd";

/** Whether a bus is cancelled: on its own ("Ställ in bussen"), or with its whole trip ("Ställ in resa"). */
export const isBusCancelled = (
  bus: { cancelledAt: Date | null } | null,
  event: { cancelledAt: Date | null }
): boolean => !!bus?.cancelledAt || !!event.cancelledAt;

/** When the bus stopped running: the earlier of its own and its trip's cancellation, or null. */
export const busCancelledAt = (
  bus: { cancelledAt: Date | null } | null,
  event: { cancelledAt: Date | null }
): Date | null => {
  const times = [bus?.cancelledAt, event.cancelledAt].filter((t): t is Date => !!t);
  return times.length > 0 ? new Date(Math.min(...times.map((t) => t.getTime()))) : null;
};

/**
 * Whether the seat was still booked when its bus was cancelled: the traveller hadn't cancelled it,
 * or asked for a refund, before. Only such seats are refunded in full and told about it.
 */
export const wasBookedWhenCancelled = (
  seat: {
    cancellationDate: Date | null;
    stripeRefunds: Pick<StripeRefund, "stripeRefundId" | "status" | "createdAt">[];
  },
  cancelledAt: Date
): boolean => {
  if (seat.cancellationDate && seat.cancellationDate < cancelledAt) return false;
  const before = participantRefundState(
    seat.stripeRefunds.filter((refund) => refund.createdAt < cancelledAt)
  );
  return !before.refunded && !before.pending;
};
