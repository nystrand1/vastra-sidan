import { captureException } from "@sentry/nextjs";
import { addHours } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import type { PrismaClient } from "~/generated/prisma/client";
import { busesWithBookedSeats } from "~/server/utils/busCapacity";
import { cancelReminderCopy, fewSeatsCopy } from "./copy";
import { sendPush } from "./send";

/** Pushes say "few seats left" at this many free seats or fewer. */
export const FEW_SEATS_THRESHOLD = 10;

/** Refunds and changes close this long before departure. */
const CANCEL_DEADLINE_HOURS = 36;
/** The reminder goes out once departure is between `CANCEL_DEADLINE_HOURS` and this many hours away. */
const REMINDER_WINDOW_HOURS = 48;

const QUIET_FROM_HOUR = 21;
const QUIET_UNTIL_HOUR = 8;

/** No pushes at night in Stockholm. */
export const isQuietHours = (now: Date): boolean => {
  const hour = toZonedTime(now, "Europe/Stockholm").getHours();
  return hour < QUIET_UNTIL_HOUR || hour >= QUIET_FROM_HOUR;
};

/**
 * Pushes about trips that are filling up or whose cancellation deadline is near.
 * Run often: the once-only keys make repeats harmless. Returns how many pushes were sent.
 */
export const sendTripNotifications = async (
  prisma: PrismaClient,
  now = new Date()
): Promise<{ fewSeats: number; cancelReminders: number }> => {
  const sent = { fewSeats: 0, cancelReminders: 0 };
  if (isQuietHours(now)) return sent;

  const events = await prisma.vastraEvent.findMany({
    where: { active: true, cancelledAt: null, date: { gt: now } },
    include: { buses: { ...busesWithBookedSeats().buses, where: { cancelledAt: null } } }
  });

  for (const event of events) {
    try {
      const freeSeats = event.buses.reduce(
        (sum, bus) => sum + bus.seats - bus._count.passengers,
        0
      );
      const bookedSeats = event.buses.reduce((sum, bus) => sum + bus._count.passengers, 0);
      // Nothing to warn about before anyone has booked, however small the trip
      if (bookedSeats > 0 && freeSeats > 0 && freeSeats <= FEW_SEATS_THRESHOLD) {
        // The bus count is in the key, so an extra bus that fills up warns again
        const result = await sendPush(prisma, {
          kind: "FEW_SEATS",
          onceKey: `few-seats:${event.id}:${event.buses.length}`,
          ...fewSeatsCopy(event, freeSeats),
          path: `/bortaresor/${event.id}`,
          audience: { type: "topic", topic: "awayGames" },
          audienceLabel: "Bortaresor",
          eventId: event.id
        });
        if (result) sent.fewSeats++;
      }

      const deadline = addHours(event.date, -CANCEL_DEADLINE_HOURS);
      const windowStart = addHours(now, CANCEL_DEADLINE_HOURS);
      const windowEnd = addHours(now, REMINDER_WINDOW_HOURS);
      if (event.refundable && event.date > windowStart && event.date <= windowEnd) {
        const result = await sendPush(prisma, {
          kind: "CANCEL_REMINDER",
          onceKey: `cancel-reminder:${event.id}`,
          ...cancelReminderCopy(event),
          path: "/mina-bussresor",
          audience: { type: "trip", eventId: event.id },
          audienceLabel: `Resenärer: ${event.name}`,
          eventId: event.id,
          // Worthless once the deadline has passed
          ttlSeconds: Math.floor((deadline.getTime() - now.getTime()) / 1000)
        });
        if (result) sent.cancelReminders++;
      }
    } catch (error) {
      captureException(error);
    }
  }
  return sent;
};
