import { type PrismaClient, StripeRefundStatus } from "~/generated/prisma/client";
import { captureException } from "@sentry/nextjs";
import { createRefundIntent } from "~/utils/stripeHelpers";

export type SeatRefundOutcome =
  | { status: "free" | "requested" | "in-progress" }
  | { status: "refused" | "unreachable"; error: unknown };

/**
 * Gives one traveller's money back, through Stripe, and records it in StripeRefund (append-only,
 * see ~/server/utils/refunds.ts). Used when a traveller cancels and when an admin cancels a bus.
 *
 * - `amount` 0 (a free booking): nothing to send back. Recorded as refunded at once ("free").
 * - Stripe takes it: a CREATED row; the webhook records how it went and sets `cancellationDate`
 *   ("requested").
 * - The same refund is being asked for right now, with the same key but other parameters (e.g. the
 *   traveller cancelling while an admin cancels the bus): nothing recorded ("in-progress").
 * - Stripe refuses: an ERROR row, so the next attempt uses a new key ("refused").
 * - Stripe can't be reached: nothing recorded, so a retry with the same key gets the refund if it
 *   was made after all ("unreachable").
 *
 * The key is `cancel-<participantId>-<attempt>`: asking twice at once gets the same refund from
 * Stripe, while a retry after a failed refund gets a new one.
 */
export const refundSeat = async (
  prisma: PrismaClient,
  {
    participantId,
    payment,
    amount,
    attempt
  }: {
    participantId: string;
    payment: { id: string; stripePaymentId: string };
    /** In öre */
    amount: number;
    /** `participantRefundState(rows).failedAttempts` */
    attempt: number;
  }
): Promise<SeatRefundOutcome> => {
  if (amount <= 0) {
    await prisma.$transaction([
      prisma.stripeRefund.create({
        data: {
          stripeRefundId: `no-refund-${participantId}`,
          amount: 0,
          status: StripeRefundStatus.REFUNDED,
          participantId,
          originalPaymentId: payment.id
        }
      }),
      prisma.participant.update({
        where: { id: participantId },
        data: { cancellationDate: new Date() }
      })
    ]);
    return { status: "free" };
  }

  let refund;
  try {
    refund = await createRefundIntent({
      paymentIntentId: payment.stripePaymentId,
      amount,
      idempotencyKey: `cancel-${participantId}-${attempt}`,
      metadata: { participantId }
    });
  } catch (error) {
    const errorType = (error as { type?: string }).type;
    if (errorType === "StripeIdempotencyError") {
      return { status: "in-progress" };
    }
    captureException(error);
    if (errorType === "StripeConnectionError") {
      return { status: "unreachable", error };
    }
    await prisma.stripeRefund.create({
      data: {
        stripeRefundId: `refused-${participantId}-${attempt}`,
        amount,
        status: StripeRefundStatus.ERROR,
        errorMessage: (error as Error).message,
        participantId,
        originalPaymentId: payment.id
      }
    });
    return { status: "refused", error };
  }

  // The webhook may already have recorded the outcome; this row is still added (append-only)
  await prisma.stripeRefund.create({
    data: {
      stripeRefundId: refund.id,
      amount,
      status: StripeRefundStatus.CREATED,
      participantId,
      originalPaymentId: payment.id
    }
  });
  return { status: "requested" };
};
