import { type PrismaClient, StripePaymentStatus } from "~/generated/prisma/client";
import { getParticipantCost } from "~/server/utils/event";
import { participantRefundState } from "~/server/utils/refunds";

export type SeatToRefund = {
  participantId: string;
  name: string;
  email: string;
  busId: string;
  /** The full price, in öre. 0 for a free booking. */
  amount: number;
  /** `participantRefundState(rows).failedAttempts`, for the refund's idempotency key */
  attempt: number;
  payment: { id: string; stripePaymentId: string; payerEmail: string | null };
  /** Who held the seat before it was first transferred: the person who bought it. */
  originalBuyerEmail: string | null;
};

const succeeded = { status: StripePaymentStatus.SUCCEEDED };

/**
 * The paid seats on the given buses (or the given travellers) that still have money to get back:
 * not cancelled, and with no refund done or on its way. A refund that failed is included again.
 */
export const seatsToRefund = async (
  prisma: PrismaClient,
  where: { busIds: string[] } | { participantIds: string[] }
): Promise<SeatToRefund[]> => {
  const participants = await prisma.participant.findMany({
    where: {
      ...("busIds" in where
        ? { busId: { in: where.busIds } }
        : { id: { in: where.participantIds } }),
      cancellationDate: null,
      stripePayments: { some: succeeded }
    },
    include: {
      event: true,
      stripeRefunds: { select: { stripeRefundId: true, status: true } },
      stripePayments: {
        where: succeeded,
        select: { id: true, stripePaymentId: true, payerEmail: true, amount: true },
        take: 1
      },
      transfers: {
        select: { fromEmail: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 1
      }
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  });

  return participants.flatMap((participant) => {
    const [payment] = participant.stripePayments;
    const refundState = participantRefundState(participant.stripeRefunds);
    if (!payment || !participant.busId || refundState.refunded || refundState.pending) {
      return [];
    }
    // payAmount is in SEK (older bookings may lack it)
    const price = participant.payAmount ?? getParticipantCost(participant, participant.event);
    return [
      {
        participantId: participant.id,
        name: participant.name,
        email: participant.email,
        busId: participant.busId,
        amount: payment.amount <= 0 ? 0 : Math.round(price * 100),
        attempt: refundState.failedAttempts,
        payment: {
          id: payment.id,
          stripePaymentId: payment.stripePaymentId,
          payerEmail: payment.payerEmail
        },
        originalBuyerEmail: participant.transfers[0]?.fromEmail ?? null
      }
    ];
  });
};
