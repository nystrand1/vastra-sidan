import type { PrismaClient } from "~/generated/prisma/client";
import { extraBusCopy, newTripCopy } from "./copy";
import { sendPush } from "./send";

export type TripSnapshot = { active: boolean; busIds: string[] };

/** A bus added this soon after the trip was announced is part of the announcement. */
export const EXTRA_BUS_GRACE_MS = 3_600_000;

const AUDIENCE = { type: "topic", topic: "awayGames" } as const;
const AUDIENCE_LABEL = "Bortaresor";

/** What the trips look like now, to compare with after a sync. */
export const snapshotTrips = async (
  prisma: PrismaClient,
  eventIds: string[]
): Promise<Map<string, TripSnapshot>> => {
  const events = await prisma.vastraEvent.findMany({
    where: { id: { in: eventIds } },
    select: { id: true, active: true, buses: { select: { id: true } } }
  });
  return new Map(
    events.map((e) => [e.id, { active: e.active, busIds: e.buses.map((b) => b.id) }])
  );
};

/** Pushes about trips that were published, or got another bus, in the sync. */
export const announceSyncedTrips = async (
  prisma: PrismaClient,
  before: Map<string, TripSnapshot>,
  eventIds: string[],
  now = new Date()
): Promise<void> => {
  const events = await prisma.vastraEvent.findMany({
    where: { id: { in: eventIds }, active: true, cancelledAt: null, date: { gt: now } },
    include: { buses: { where: { cancelledAt: null }, orderBy: { name: "asc" } } }
  });

  for (const event of events) {
    if (event.buses.length === 0) continue;
    const previous = before.get(event.id);
    const common = {
      audience: AUDIENCE,
      audienceLabel: AUDIENCE_LABEL,
      path: `/bortaresor/${event.id}`,
      eventId: event.id
    };

    if (!previous || !previous.active || previous.busIds.length === 0) {
      await sendPush(prisma, {
        ...common,
        kind: "NEW_TRIP",
        onceKey: `new-trip:${event.id}`,
        ...newTripCopy(event)
      });
      continue;
    }

    const added = event.buses.filter((b) => !previous.busIds.includes(b.id));
    if (added.length === 0) continue;

    const announced = await prisma.pushMessage.findUnique({
      where: { onceKey: `new-trip:${event.id}` },
      select: { createdAt: true }
    });
    if (
      announced &&
      now.getTime() - announced.createdAt.getTime() < EXTRA_BUS_GRACE_MS
    ) {
      continue;
    }
    // One push, however many buses were added
    await sendPush(prisma, {
      ...common,
      kind: "EXTRA_BUS",
      onceKey: `extra-bus:${added[0]!.id}`,
      busId: added[0]!.id,
      ...extraBusCopy(event)
    });
  }
};
