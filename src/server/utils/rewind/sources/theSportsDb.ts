import { MatchSource, Sport } from "~/generated/prisma/client";
import { env } from "~/env.mjs";
import { FOOTBALL_COMPETITIONS, type FootballCompetition } from "~/server/utils/rewind/config";
import { isSirius, teamKey } from "~/server/utils/rewind/teams";
import { type SiriusMatchInput } from "./types";

interface TsdbEvent {
  idEvent: string;
  dateEvent: string;
  strTime: string | null;
  strHomeTeam: string;
  strAwayTeam: string;
  intHomeScore: string | null;
  intAwayScore: string | null;
  strVenue: string | null;
}

const goals = (value: string | null) => (value === null || value === "" ? null : Number(value));

const toMatch = (event: TsdbEvent, competition: FootballCompetition): SiriusMatchInput => {
  const siriusHome = isSirius(event.strHomeTeam);
  const homeGoals = goals(event.intHomeScore);
  const awayGoals = goals(event.intAwayScore);
  return {
    source: MatchSource.THESPORTSDB,
    externalId: event.idEvent,
    sport: Sport.FOTBOLL,
    team: competition.team,
    competition: competition.competition,
    competitionType: competition.competitionType,
    season: competition.season,
    // TheSportsDB times are UTC
    kickoff: new Date(`${event.dateEvent}T${event.strTime || "12:00:00"}Z`),
    homeTeam: event.strHomeTeam,
    awayTeam: event.strAwayTeam,
    venue: event.strVenue || null,
    siriusHome,
    opponent: teamKey(siriusHome ? event.strAwayTeam : event.strHomeTeam),
    siriusGoals: siriusHome ? homeGoals : awayGoals,
    opponentGoals: siriusHome ? awayGoals : homeGoals
  };
};

/** Seasons touching this calendar year: "2026", "2025-2026" and "2026-2027" in 2026. */
const currentSeasons = (now = new Date()) => {
  const year = now.getFullYear();
  return FOOTBALL_COMPETITIONS.map((c) => c.season).filter((season) =>
    season.split("-").some((y) => Number(y) === year)
  );
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Every Sirius match of the configured football competitions. Asks one round at a time: the free
 * key caps the other endpoints (last games 1, season 15, day 3), but returns a whole round.
 * Requests are spaced out to stay under the free tier's ~30 a minute.
 */
export const fetchFootballMatches = async ({
  seasons = currentSeasons(),
  // Scripts run with SKIP_ENV_VALIDATION, which skips env.mjs's defaults
  delayMs = env.THESPORTSDB_DELAY_MS ?? 2100
}: { seasons?: string[]; delayMs?: number } = {}): Promise<SiriusMatchInput[]> => {
  const matches: SiriusMatchInput[] = [];
  const competitions = FOOTBALL_COMPETITIONS.filter((c) => seasons.includes(c.season));
  let first = true;
  for (const competition of competitions) {
    for (const round of competition.rounds) {
      if (!first) await sleep(delayMs);
      first = false;
      const url = new URL(
        `https://www.thesportsdb.com/api/v1/json/${env.THESPORTSDB_API_KEY ?? "123"}/eventsround.php`
      );
      url.search = new URLSearchParams({
        id: competition.leagueId,
        r: String(round),
        s: competition.season
      }).toString();
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`TheSportsDB: ${response.status} for ${competition.competition} ${competition.season} round ${round}`);
      }
      const { events } = (await response.json()) as { events: TsdbEvent[] | null };
      for (const event of events ?? []) {
        if (isSirius(event.strHomeTeam) || isSirius(event.strAwayTeam)) {
          matches.push(toMatch(event, competition));
        }
      }
    }
  }
  // Sirius plays every season it's asked for, so nothing at all means an outage, a restricted key or
  // a renamed team: fail (and reach Sentry) instead of quietly reporting 0
  if (competitions.length > 0 && matches.length === 0) {
    throw new Error(`TheSportsDB: no Sirius matches in ${seasons.join(", ")}`);
  }
  return matches;
};
