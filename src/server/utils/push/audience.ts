import {
  StripePaymentStatus,
  type PrismaClient,
  type PushDevice
} from "~/generated/prisma/client";
import { participantRefundState } from "~/server/utils/refunds";
import { normaliseEmail } from "~/utils/email";
import type { PushTopic } from "~/utils/push";

export type PushAudience =
  | { type: "topic"; topic: PushTopic }
  | { type: "trip"; eventId: string; busId?: string }
  | { type: "user"; userId: string }
  | { type: "device"; deviceId: string };

/**
 * The emails of everyone with a live seat on a trip (or one of its buses): the holder, and the
 * payer too while the seat has never been transferred (as in `getMyBookings`). Cancelled, unpaid
 * and refunded (or refunding) seats don't count. Normalised and unique.
 */
export const tripHolderEmails = async (
  prisma: PrismaClient,
  eventId: string,
  busId?: string
): Promise<string[]> => {
  const succeeded = { status: StripePaymentStatus.SUCCEEDED };
  const seats = await prisma.participant.findMany({
    where: {
      eventId,
      ...(busId ? { busId } : {}),
      cancellationDate: null,
      stripePayments: { some: succeeded }
    },
    select: {
      email: true,
      stripeRefunds: { select: { stripeRefundId: true, status: true } },
      transfers: { select: { id: true }, take: 1 },
      stripePayments: { where: succeeded, select: { payerEmail: true } }
    }
  });

  const emails = new Set<string>();
  for (const seat of seats) {
    const { refunded, pending } = participantRefundState(seat.stripeRefunds);
    if (refunded || pending) continue;
    emails.add(normaliseEmail(seat.email));
    if (seat.transfers.length === 0) {
      for (const { payerEmail } of seat.stripePayments) {
        if (payerEmail) emails.add(normaliseEmail(payerEmail));
      }
    }
  }
  return [...emails];
};

/** The devices an audience reaches. A user's own devices get the push whatever their topics. */
export const resolveRecipients = async (
  prisma: PrismaClient,
  audience: PushAudience
): Promise<PushDevice[]> => {
  switch (audience.type) {
    case "topic":
      return prisma.pushDevice.findMany({ where: { [audience.topic]: true } });
    case "user":
      return prisma.pushDevice.findMany({ where: { userId: audience.userId } });
    case "device":
      return prisma.pushDevice.findMany({ where: { id: audience.deviceId } });
    case "trip": {
      const emails = await tripHolderEmails(
        prisma,
        audience.eventId,
        audience.busId
      );
      if (emails.length === 0) return [];
      const users = await prisma.user.findMany({
        where: { email: { in: emails } },
        select: { id: true }
      });
      if (users.length === 0) return [];
      return prisma.pushDevice.findMany({
        where: { myTrips: true, userId: { in: users.map((u) => u.id) } }
      });
    }
  }
};
