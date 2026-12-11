import { type Prisma, type PrismaClient, StripePaymentStatus } from "~/generated/prisma/client";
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

/** Which seats: those on the given buses, or the given travellers. */
export type SeatScope = { busIds: string[] } | { participantIds: string[] };

const succeeded = { status: StripePaymentStatus.SUCCEEDED };

const seatInclude = {
  event: true,
  bus: { select: { id: true, name: true, cancelledAt: true, cancelReason: true } },
  stripeRefunds: { select: { stripeRefundId: true, status: true, createdAt: true } },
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
} satisfies Prisma.ParticipantInclude;

export type PaidSeatRow = Prisma.ParticipantGetPayload<{ include: typeof seatInclude }>;

/** The paid seats in scope that also match `where`, oldest booking first. */
export const paidSeatRows = (
  prisma: PrismaClient,
  scope: SeatScope,
  where: Prisma.ParticipantWhereInput = {}
): Promise<PaidSeatRow[]> =>
  prisma.participant.findMany({
    where: {
      ...("busIds" in scope ? { busId: { in: scope.busIds } } : { id: { in: scope.participantIds } }),
      ...where,
      stripePayments: { some: succeeded }
    },
    include: seatInclude,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  });

/** The seat as its refund and its email need it; null without a payment or a bus. */
export const toSeat = (participant: PaidSeatRow): SeatToRefund | null => {
  const [payment] = participant.stripePayments;
  if (!payment || !participant.busId) return null;
  // payAmount is in SEK (older bookings may lack it)
  const price = participant.payAmount ?? getParticipantCost(participant, participant.event);
  return {
    participantId: participant.id,
    name: participant.name,
    email: participant.email,
    busId: participant.busId,
    amount: payment.amount <= 0 ? 0 : Math.round(price * 100),
    attempt: participantRefundState(participant.stripeRefunds).failedAttempts,
    payment: {
      id: payment.id,
      stripePaymentId: payment.stripePaymentId,
      payerEmail: payment.payerEmail
    },
    originalBuyerEmail: participant.transfers[0]?.fromEmail ?? null
  };
};

/**
 * The paid seats on the given buses (or the given travellers) that still have money to get back:
 * not cancelled, and with no refund done or on its way. A refund that failed is included again.
 */
export const seatsToRefund = async (
  prisma: PrismaClient,
  scope: SeatScope
): Promise<SeatToRefund[]> =>
  (await paidSeatRows(prisma, scope, { cancellationDate: null })).flatMap((participant) => {
    const { refunded, pending } = participantRefundState(participant.stripeRefunds);
    const seat = refunded || pending ? null : toSeat(participant);
    return seat ? [seat] : [];
  });
