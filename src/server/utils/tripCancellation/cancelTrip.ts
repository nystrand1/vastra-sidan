import { Prisma, type PrismaClient, StripePaymentStatus } from "~/generated/prisma/client";
import { captureException } from "@sentry/nextjs";
import { TRPCError } from "@trpc/server";
import type Stripe from "stripe";
import { cancelPendingPayment } from "~/server/utils/busCapacity";
import { sendTripCancelledEmails } from "~/server/utils/email/sendTripCancelledEmails";
import { participantRefundState } from "~/server/utils/refunds";
import { tripCancelledCopy } from "~/server/utils/push/copy";
import { sendPush } from "~/server/utils/push/send";
import { awayGamePaths, revalidatePages } from "~/server/utils/revalidate";
import { inParallel } from "./inParallel";
import { refundSeat } from "./refundSeat";
import { type SeatToRefund, seatsToRefund } from "./seatsToRefund";

type Ctx = { prisma: PrismaClient; stripe: Stripe };

export type CancelTarget = { busId: string } | { eventId: string };

/** How many refunds run at once. A 12-bus trip has ~600 travellers. */
const REFUND_CONCURRENCY = 5;

/**
 * The refund job running for each trip. Jobs for the same trip run one after another, so two
 * never ask for the same traveller's refund at once; each one finds its seats when it starts.
 */
const jobs = new Map<string, Promise<void>>();

/** Resolves once every refund job started so far has finished. */
export const cancellationsSettled = async () => {
  while (jobs.size > 0) {
    await Promise.all(jobs.values());
  }
};

/** Whether refunds for a trip are being made right now. */
export const isRefunding = (eventId: string) => jobs.has(eventId);

/**
 * Runs `job` in the background, after any job already running for the trip. Admins cancel from a
 * web request, which must answer within the proxy timeout (60 s); a full trip's refunds take longer.
 */
const startJob = (eventId: string, job: () => Promise<void>) => {
  const run = (jobs.get(eventId) ?? Promise.resolve())
    .then(job)
    .catch((error) => {
      captureException(error, { extra: { eventId } });
    });
  jobs.set(eventId, run);
  void run.finally(() => {
    if (jobs.get(eventId) === run) jobs.delete(eventId);
  });
};

/** Refunds the seats, a few at a time. A failure is recorded per seat; the admin retries. */
const refundSeats = (prisma: PrismaClient, seats: SeatToRefund[]) =>
  inParallel(seats, REFUND_CONCURRENCY, async (seat) => {
    try {
      await refundSeat(prisma, {
        participantId: seat.participantId,
        payment: seat.payment,
        amount: seat.amount,
        attempt: seat.attempt
      });
    } catch (error) {
      captureException(error, { extra: { participantId: seat.participantId } });
    }
  });

/**
 * Sets `cancelledAt` and the reason on the target's buses (and on the trip, for a whole trip),
 * with the buses locked, so nothing can be booked on them from here on.
 *
 * @returns the trip and the buses, and which of them this call cancelled (none on a repeat).
 */
const markCancelled = (prisma: PrismaClient, target: CancelTarget, reason: string | null) =>
  prisma.$transaction(
    async (tx) => {
      const event =
        "eventId" in target
          ? await tx.vastraEvent.findUnique({
              where: { id: target.eventId },
              include: { buses: { select: { id: true } } }
            })
          : (
              await tx.bus.findUnique({
                where: { id: target.busId },
                include: { event: { include: { buses: { select: { id: true } } } } }
              })
            )?.event;
      if (!event) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "eventId" in target ? "Event not found" : "Bus not found"
        });
      }
      if (event.date <= new Date()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Resan har redan avgått" });
      }

      const busIds = ("eventId" in target ? event.buses.map((b) => b.id) : [target.busId]).sort();
      if (busIds.length > 0) {
        await tx.$queryRaw`SELECT id FROM Bus WHERE id IN (${Prisma.join(busIds)}) ORDER BY id FOR UPDATE`;
      }
      // Read after the lock (READ COMMITTED), so a cancellation that got the lock first is seen
      const buses = await tx.bus.findMany({
        where: { id: { in: busIds } },
        select: { id: true, name: true, cancelledAt: true }
      });
      const newlyCancelled = buses.filter((bus) => !bus.cancelledAt);
      const cancelledAt = new Date();
      if (newlyCancelled.length > 0) {
        await tx.bus.updateMany({
          where: { id: { in: newlyCancelled.map((bus) => bus.id) } },
          data: { cancelledAt, cancelReason: reason }
        });
      }
      let tripNewlyCancelled = false;
      if ("eventId" in target) {
        const { count } = await tx.vastraEvent.updateMany({
          where: { id: event.id, cancelledAt: null },
          data: { cancelledAt, cancelReason: reason }
        });
        tripNewlyCancelled = count > 0;
      }
      return { event, busIds, newlyCancelled, tripNewlyCancelled };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }
  );

/**
 * Tells the travellers with notifications on: one push for the whole trip, or one per bus this
 * call cancelled. Sent before the refunds start, because the trip audience leaves out seats with
 * a refund on its way. A failure is reported, never stops the cancellation.
 */
const pushCancellation = async (
  prisma: PrismaClient,
  marked: Awaited<ReturnType<typeof markCancelled>>,
  reason: string | null
) => {
  const { event, newlyCancelled, tripNewlyCancelled } = marked;
  const common = {
    kind: "TRIP_CANCELLED" as const,
    path: "/mina-bussresor",
    urgency: "high" as const,
    eventId: event.id
  };
  const pushes = tripNewlyCancelled
    ? [
        {
          ...common,
          onceKey: `trip-cancelled:${event.id}`,
          ...tripCancelledCopy(event, null, reason),
          audience: { type: "trip" as const, eventId: event.id },
          audienceLabel: `Resenärer: ${event.name}`
        }
      ]
    : newlyCancelled.map((bus) => ({
        ...common,
        onceKey: `bus-cancelled:${bus.id}`,
        ...tripCancelledCopy(event, bus.name, reason),
        audience: { type: "trip" as const, eventId: event.id, busId: bus.id },
        audienceLabel: `Resenärer: ${event.name}, ${bus.name}`,
        busId: bus.id
      }));
  for (const push of pushes) {
    try {
      await sendPush(prisma, push);
    } catch (error) {
      captureException(error);
    }
  }
};

/**
 * Cancels the unpaid bookings holding seats on the buses, so they can't be paid any more. One the
 * customer is paying right now can't be cancelled: if it's paid, the webhook refunds it.
 */
const releaseHolds = async ({ prisma, stripe }: Ctx, busIds: string[]) => {
  const pending = await prisma.stripePayment.findMany({
    where: {
      status: StripePaymentStatus.CREATED,
      participants: {
        some: {
          busId: { in: busIds },
          stripePayments: {
            none: {
              status: { in: [StripePaymentStatus.SUCCEEDED, StripePaymentStatus.CANCELED] }
            }
          }
        }
      }
    },
    select: {
      stripePaymentId: true,
      amount: true,
      payerEmail: true,
      participants: { select: { id: true } }
    }
  });
  for (const payment of pending) {
    try {
      await cancelPendingPayment(prisma, stripe, payment);
    } catch (error) {
      captureException(error);
    }
  }
};

/**
 * "Ställ in bussen" / "Ställ in resa": cancels a bus, or a whole trip with all its buses, and gives
 * every paid traveller on it their full price back (Stripe fee included). The 36-hour rule and
 * `refundable` don't apply: they are for travellers cancelling themselves.
 *
 * Running it again on a cancelled bus or trip refunds only who isn't refunded yet.
 *
 * @returns how many travellers get money back. The refunds are made in the background.
 */
export const cancelTrip = async (
  ctx: Ctx,
  target: CancelTarget,
  reason: string | null
): Promise<{ toRefund: number }> => {
  const marked = await markCancelled(ctx.prisma, target, reason);
  const { event, busIds } = marked;
  await revalidatePages(awayGamePaths([event.id]));
  await pushCancellation(ctx.prisma, marked, reason);

  await releaseHolds(ctx, busIds);

  const toRefund = (await seatsToRefund(ctx.prisma, { busIds })).length;
  startJob(event.id, async () => {
    const seats = await seatsToRefund(ctx.prisma, { busIds });
    await refundSeats(ctx.prisma, seats);
    // Once, for the buses this call cancelled, whatever came of the refunds: the copy says the
    // money will come back, and a refund that failed is retried by an admin
    const newlyCancelled = new Map(marked.newlyCancelled.map((bus) => [bus.id, bus.name]));
    await sendTripCancelledEmails(
      seats.filter((seat) => newlyCancelled.has(seat.busId)),
      {
        eventName: event.name,
        eventDate: event.date,
        busNames: newlyCancelled,
        wholeTrip: "eventId" in target,
        reason
      }
    );
    await revalidatePages(awayGamePaths([event.id]));
  });
  return { toRefund };
};

/** The buses of a trip that are cancelled: all of them when the whole trip is. */
const cancelledBusIds = (event: {
  cancelledAt: Date | null;
  buses: { id: string; cancelledAt: Date | null }[];
}) => event.buses.filter((bus) => event.cancelledAt || bus.cancelledAt).map((bus) => bus.id);

const findTrip = async (prisma: PrismaClient, eventId: string) => {
  const event = await prisma.vastraEvent.findUnique({
    where: { id: eventId },
    include: { buses: { select: { id: true, cancelledAt: true } } }
  });
  if (!event) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Event not found" });
  }
  return event;
};

/** "Försök igen": asks again for the refunds that failed, or never started, on a trip's cancelled buses. */
export const retryCancellationRefunds = async (
  ctx: Ctx,
  eventId: string
): Promise<{ toRefund: number }> => {
  const busIds = cancelledBusIds(await findTrip(ctx.prisma, eventId));
  if (busIds.length === 0) return { toRefund: 0 };

  const toRefund = (await seatsToRefund(ctx.prisma, { busIds })).length;
  startJob(eventId, async () => {
    await refundSeats(ctx.prisma, await seatsToRefund(ctx.prisma, { busIds }));
    await revalidatePages(awayGamePaths([eventId]));
  });
  return { toRefund };
};

export type CancellationOverview = {
  /** Per bus that isn't cancelled: who would get money back, and how much in total (SEK). */
  toRefund: { busId: string; travellers: number; amount: number }[];
  /** The paid seats on cancelled buses. `left`: failed, or not tried yet. */
  refunds: { done: number; pending: number; left: number; running: boolean };
};

/** What the admin trip page shows: the cancel dialog's figures and the "Återbetalningar" card. */
export const cancellationOverview = async (
  prisma: PrismaClient,
  eventId: string
): Promise<CancellationOverview> => {
  const event = await findTrip(prisma, eventId);
  const cancelled = new Set(cancelledBusIds(event));

  const running = event.buses.filter((bus) => !cancelled.has(bus.id));
  const seats = await seatsToRefund(prisma, { busIds: running.map((bus) => bus.id) });
  const toRefund = running.map((bus) => {
    const onBus = seats.filter((seat) => seat.busId === bus.id);
    return {
      busId: bus.id,
      travellers: onBus.length,
      amount: onBus.reduce((sum, seat) => sum + seat.amount, 0) / 100
    };
  });

  const paidOnCancelled = await prisma.participant.findMany({
    where: {
      busId: { in: [...cancelled] },
      stripePayments: { some: { status: StripePaymentStatus.SUCCEEDED } }
    },
    select: {
      cancellationDate: true,
      stripeRefunds: { select: { stripeRefundId: true, status: true } }
    }
  });
  const refunds = { done: 0, pending: 0, left: 0, running: isRefunding(eventId) };
  for (const seat of paidOnCancelled) {
    const state = participantRefundState(seat.stripeRefunds);
    if (state.refunded) refunds.done++;
    else if (state.pending) refunds.pending++;
    else if (!seat.cancellationDate) refunds.left++;
  }
  return { toRefund, refunds };
};
