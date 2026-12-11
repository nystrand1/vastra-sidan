import type { PrismaClient } from "~/generated/prisma/client";
import { sendTripCancelledEmails } from "~/server/utils/email/sendTripCancelledEmails";
import { busCancelledAt, wasBookedWhenCancelled } from "./isCancelled";
import { type PaidSeatRow, paidSeatRows, type SeatScope, toSeat } from "./seatsToRefund";

/**
 * Emails everyone on cancelled buses in scope who hasn't been told yet: each seat's traveller and
 * whoever paid for it, once per person, whatever came of the refund (the copy says the money will
 * come back). A seat the traveller had cancelled themselves before isn't included.
 *
 * Each seat is marked told after its emails, so a job lost to a restart is made up by the next
 * retry; a crash in the middle may tell a few people twice. One email per bus, or one for the
 * whole trip when it is cancelled.
 */
export const sendCancellationNotices = async (
  prisma: PrismaClient,
  scope: SeatScope
): Promise<void> => {
  const due = (await paidSeatRows(prisma, scope, { cancelNoticeSentAt: null })).filter((row) => {
    const cancelledAt = busCancelledAt(row.bus, row.event);
    return !!cancelledAt && wasBookedWhenCancelled(row, cancelledAt);
  });

  const groups = new Map<string, PaidSeatRow[]>();
  for (const row of due) {
    const key = row.event.cancelledAt ? `trip:${row.eventId}` : `bus:${row.busId}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  for (const rows of groups.values()) {
    const { event, bus } = rows[0]!;
    const wholeTrip = !!event.cancelledAt;
    await sendTripCancelledEmails(
      rows.flatMap((row) => toSeat(row) ?? []),
      {
        eventName: event.name,
        eventDate: event.date,
        busNames: new Map(bus ? [[bus.id, bus.name]] : []),
        wholeTrip,
        reason: (wholeTrip ? event.cancelReason : bus?.cancelReason) ?? null
      }
    );
    await prisma.participant.updateMany({
      where: { id: { in: rows.map((row) => row.id) }, cancelNoticeSentAt: null },
      data: { cancelNoticeSentAt: new Date() }
    });
  }
};
