import { TRPCError } from "@trpc/server";
import { addDays, subDays } from "date-fns";
import { type PrismaClient, type Sport } from "~/generated/prisma/client";
import { oneWayKm } from "~/server/utils/rewind/distances";
import { suggestSport } from "~/server/utils/rewind/suggestSport";
import { linkEventsToMatches } from "~/server/utils/rewind/syncMatches";
import { opponentFromEventName, teamKey } from "~/server/utils/rewind/teams";

/** Past trips with their match and sport, newest first: what the rewind will count. */
export const getRewindTrips = async (prisma: PrismaClient) => {
  const events = await prisma.vastraEvent.findMany({
    where: { date: { lte: new Date() } },
    orderBy: { date: "desc" },
    select: { id: true, name: true, description: true, date: true, sport: true, siriusMatchId: true, matchLinkedManually: true }
  });
  const matchIds = events.flatMap((e) => (e.siriusMatchId ? [e.siriusMatchId] : []));
  const matches = new Map(
    (await prisma.siriusMatch.findMany({ where: { id: { in: matchIds } } })).map((m) => [m.id, m])
  );
  return events.map((event) => {
    const match = (event.siriusMatchId && matches.get(event.siriusMatchId)) || null;
    const opponentKey = match?.opponent ?? teamKey(opponentFromEventName(event.name));
    return {
      eventId: event.id,
      name: event.name,
      date: event.date,
      sport: event.sport,
      manual: event.matchLinkedManually,
      match: match && {
        id: match.id,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        siriusGoals: match.siriusGoals,
        opponentGoals: match.opponentGoals,
        kickoff: match.kickoff
      },
      suggestedSport: event.sport ? null : suggestSport(event),
      missingDistance: !!event.sport && oneWayKm(event.sport, opponentKey) === null
    };
  });
};

/** Sirius matches kicking off within three days of a trip's departure, to link it by hand. */
export const getSiriusMatchCandidates = async (prisma: PrismaClient, eventId: string) => {
  const event = await prisma.vastraEvent.findUnique({ where: { id: eventId } });
  if (!event) throw new TRPCError({ code: "NOT_FOUND", message: "Resan hittades inte" });
  return prisma.siriusMatch.findMany({
    where: { kickoff: { gte: subDays(event.date, 3), lte: addDays(event.date, 3) } },
    orderBy: { kickoff: "asc" }
  });
};

/**
 * Links a trip by hand. A match sets the sport too; a sport alone is for a trip with no match;
 * neither hands the trip back to the daily sync.
 */
export const linkTrip = async (
  prisma: PrismaClient,
  { eventId, siriusMatchId, sport }: { eventId: string; siriusMatchId: string | null; sport: Sport | null }
) => {
  const event = await prisma.vastraEvent.findUnique({ where: { id: eventId } });
  if (!event) throw new TRPCError({ code: "NOT_FOUND", message: "Resan hittades inte" });

  if (siriusMatchId) {
    const match = await prisma.siriusMatch.findUnique({ where: { id: siriusMatchId } });
    if (!match) throw new TRPCError({ code: "NOT_FOUND", message: "Matchen hittades inte" });
    await prisma.vastraEvent.update({
      where: { id: eventId },
      data: { siriusMatchId: match.id, sport: match.sport, matchLinkedManually: true }
    });
    return;
  }
  if (sport) {
    await prisma.vastraEvent.update({
      where: { id: eventId },
      data: { siriusMatchId: null, sport, matchLinkedManually: true }
    });
    return;
  }
  await prisma.vastraEvent.update({
    where: { id: eventId },
    data: { siriusMatchId: null, sport: null, matchLinkedManually: false }
  });
  await linkEventsToMatches(prisma, { id: eventId });
};
