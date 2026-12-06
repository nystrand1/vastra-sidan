import { captureMessage } from "@sentry/nextjs";
import { addHours } from "date-fns";
import { SiriusTeam, type PrismaClient, type SiriusMatch } from "~/generated/prisma/client";
import { fetchBandyMatches } from "~/server/utils/rewind/sources/profixio";
import { fetchFootballMatches } from "~/server/utils/rewind/sources/theSportsDb";
import { type SiriusMatchInput } from "~/server/utils/rewind/sources/types";
import { matchOpponent, opponentFromEventName, teamKey } from "~/server/utils/rewind/teams";

/** A trip's match kicks off between departure and this many hours after it. */
export const LINK_WINDOW_HOURS = 36;

/** What one sync of a competition returns in full: a source's matches for one team, competition and season */
const scopeOf = (m: SiriusMatchInput) =>
  ({ source: m.source, team: m.team, competition: m.competition, season: m.season }) satisfies Partial<SiriusMatchInput>;

/**
 * Stores matches, updating ones already stored (a rescheduled match keeps its external id). `matches`
 * is everything the source returned: a stored match of the same source, team, competition and season
 * that isn't among them was re-keyed or replayed there, and is flagged rather than deleted, so links to
 * it stay. A competition with no matches returned (an outage) flags nothing.
 */
export const upsertSiriusMatches = async (prisma: PrismaClient, matches: SiriusMatchInput[]): Promise<number> => {
  for (const match of matches) {
    await prisma.siriusMatch.upsert({
      where: { source_externalId: { source: match.source, externalId: match.externalId } },
      create: match,
      update: { ...match, missingFromSourceSince: null }
    });
  }
  const scopes = new Map(matches.map((m) => [JSON.stringify(scopeOf(m)), scopeOf(m)]));
  for (const scope of scopes.values()) {
    const returned = matches.filter((m) => JSON.stringify(scopeOf(m)) === JSON.stringify(scope)).map((m) => m.externalId);
    await prisma.siriusMatch.updateMany({
      where: { ...scope, externalId: { notIn: returned }, missingFromSourceSince: null },
      data: { missingFromSourceSince: new Date() }
    });
  }
  return matches.length;
};

/**
 * The match a trip went to: same opponent, kicking off within the window after departure, still listed
 * by its source. Should the men's and the women's team both play that opponent then, the men's match.
 */
export const findMatchForEvent = (
  event: { name: string; date: Date },
  matches: SiriusMatch[]
): SiriusMatch | null => {
  const opponent = teamKey(opponentFromEventName(event.name));
  const latest = addHours(event.date, LINK_WINDOW_HOURS);
  return (
    matches
      // Trips are away trips: a home match the same weekend (Hammarby and Västerås play both sports) never fits
      .filter(
        (m) =>
          !m.siriusHome &&
          m.missingFromSourceSince === null &&
          matchOpponent(m) === opponent &&
          m.kickoff >= event.date &&
          m.kickoff <= latest
      )
      .sort(
        (a, b) =>
          Number(b.team === SiriusTeam.HERR) - Number(a.team === SiriusTeam.HERR) || a.kickoff.getTime() - b.kickoff.getTime()
      )[0] ?? null
  );
};

/** Kicked off and has a result: a trip linked to it went to it, whatever its name says now */
const played = (match: SiriusMatch | null) => !!match && match.kickoff <= new Date() && match.siriusGoals !== null;

/**
 * Links every trip not linked by hand to its match, which also sets its sport. A trip with no
 * match gets neither: it counts in no rewind until an admin sets it. A trip already linked to a
 * match that has been played keeps it, even if it no longer fits.
 */
export const linkEventsToMatches = async (
  prisma: PrismaClient,
  where: { id?: string } = {}
): Promise<{ linked: number; unlinked: number }> => {
  const events = await prisma.vastraEvent.findMany({
    where: { ...where, matchLinkedManually: false },
    select: { id: true, name: true, date: true, siriusMatchId: true, sport: true, siriusMatch: true }
  });
  if (events.length === 0) return { linked: 0, unlinked: 0 };
  const dates = events.map((e) => e.date.getTime());
  const matches = await prisma.siriusMatch.findMany({
    where: {
      kickoff: {
        gte: new Date(Math.min(...dates)),
        lte: addHours(new Date(Math.max(...dates)), LINK_WINDOW_HOURS)
      }
    }
  });
  let linked = 0;
  let unlinked = 0;
  for (const event of events) {
    const match = findMatchForEvent(event, matches);
    // A renamed trip or a changed alias must not take a match already played out of past rewinds
    if (!match && played(event.siriusMatch)) continue;
    const siriusMatchId = match?.id ?? null;
    const sport = match?.sport ?? null;
    if (siriusMatchId === event.siriusMatchId && sport === event.sport) continue;
    await prisma.vastraEvent.update({ where: { id: event.id }, data: { siriusMatchId, sport } });
    if (match) linked++;
    else unlinked++;
  }
  return { linked, unlinked };
};

const syncSource = async (
  prisma: PrismaClient,
  name: string,
  fetchMatches: () => Promise<SiriusMatchInput[]>
): Promise<number | "failed"> => {
  try {
    return await upsertSiriusMatches(prisma, await fetchMatches());
  } catch (error) {
    // Stored matches stay: a source being down or changing its page must not empty a season
    captureMessage(`Rewind: ${name} sync failed: ${error instanceof Error ? error.message : String(error)}`);
    return "failed";
  }
};

/** The daily job: fetches Sirius matches from both sources, then links trips to them. */
export const syncSiriusMatches = async (
  prisma: PrismaClient,
  { seasons = {} }: { seasons?: { football?: string[]; bandy?: string[] } } = {}
) => {
  const football = await syncSource(prisma, "football", () => fetchFootballMatches({ seasons: seasons.football }));
  const bandy = await syncSource(prisma, "bandy", () => fetchBandyMatches({ seasons: seasons.bandy }));
  const { linked, unlinked } = await linkEventsToMatches(prisma);
  return { football, bandy, linked, unlinked };
};
