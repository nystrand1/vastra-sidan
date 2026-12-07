import {
  CompetitionType,
  Sport,
  SiriusTeam,
  type PrismaClient
} from "~/generated/prisma/client";
import { isSirius, matchOpponent, teamKey } from "~/server/utils/rewind/teams";
import {
  CHART_DAYS,
  DAY_MS,
  HOUR_MS,
  MIN_GAMES_FOR_AVERAGE,
  hasSales,
  hourlyBeforeKickoff,
  mean,
  median,
  soldAt,
  soldDaysBefore,
  soldPerDayBeforeKickoff,
  toTimeline,
  type SalesTimeline
} from "~/utils/ticketSales";

/** A FotballGame and a synced match are the same game within this of each other, against the same opponent. */
const SAME_GAME_WITHIN_MS = 36 * HOUR_MS;

export interface Game {
  id: string;
  date: Date;
  homeTeam: string;
  awayTeam: string;
  location: string;
}

export const opponentOf = (game: Game) =>
  isSirius(game.homeTeam) ? game.awayTeam : game.homeTeam;

/**
 * The competition of each ticket-sales game, from the matches synced for the rewind. Games with
 * no synced match are friendlies.
 */
export const competitions = async (prisma: PrismaClient, games: Game[]) => {
  const matches = await prisma.siriusMatch.findMany({
    where: {
      sport: Sport.FOOTBALL,
      team: SiriusTeam.MEN,
      siriusHome: true,
      missingFromSourceSince: null
    },
    select: {
      kickoff: true,
      homeTeam: true,
      awayTeam: true,
      siriusHome: true,
      competition: true,
      competitionType: true
    }
  });
  return new Map(
    games.map((game) => {
      const opponent = teamKey(opponentOf(game));
      const match = matches.find(
        (m) =>
          Math.abs(m.kickoff.getTime() - game.date.getTime()) <=
            SAME_GAME_WITHIN_MS && matchOpponent(m) === opponent
      );
      return [
        game.id,
        match ? { name: match.competition, type: match.competitionType } : null
      ];
    })
  );
};

/**
 * Each game's sales timeline. With `lastDays`, only the readings that many days before kickoff are
 * loaded: enough for the charts and the season average.
 */
const timelines = async (
  prisma: PrismaClient,
  games: Game[],
  now: number,
  lastDays?: number
) => {
  if (games.length === 0) return new Map<string, SalesTimeline>();
  const records = await prisma.ticketSalesRecord.findMany({
    where: {
      OR: games.map((g) => ({
        fotballGameId: g.id,
        ...(lastDays
          ? {
              createdAt: { gte: new Date(g.date.getTime() - lastDays * DAY_MS) }
            }
          : {})
      }))
    },
    select: { fotballGameId: true, createdAt: true, ticketsSold: true }
  });
  const byGame = new Map<
    string,
    { createdAt: number; ticketsSold: number }[]
  >();
  for (const r of records) {
    const list = byGame.get(r.fotballGameId!) ?? [];
    list.push({ createdAt: r.createdAt.getTime(), ticketsSold: r.ticketsSold });
    byGame.set(r.fotballGameId!, list);
  }
  return new Map(
    games.map((g) => [
      g.id,
      toTimeline(byGame.get(g.id) ?? [], g.date.getTime(), now)
    ])
  );
};

const year = (date: Date) => date.getUTCFullYear();

/**
 * Everything /biljettstatistik shows for one game: its sales against the previous league game
 * and the league season's average, counted in days before kickoff.
 */
export const getTicketOverview = async (
  prisma: PrismaClient,
  gameId: string,
  now = Date.now()
) => {
  const games = await prisma.fotballGame.findMany({
    select: {
      id: true,
      date: true,
      homeTeam: true,
      awayTeam: true,
      location: true
    },
    orderBy: { date: "asc" }
  });
  const game = games.find((g) => g.id === gameId);
  if (!game) return null;

  const competitionOf = await competitions(prisma, games);
  const isLeague = (g: Game) =>
    competitionOf.get(g.id)?.type === CompetitionType.LEAGUE;
  const competition = competitionOf.get(game.id) ?? null;

  // Friendlies are only compared with themselves: they sell differently, often elsewhere
  const leagueThisSeason = isLeague(game)
    ? games.filter(
        (g) =>
          g.id !== game.id && isLeague(g) && year(g.date) === year(game.date)
      )
    : [];

  const current = (await timelines(prisma, [game], now)).get(game.id)!;
  // The average and the last-week share only count league games already played
  const played = [
    ...(
      await timelines(
        prisma,
        leagueThisSeason.filter((g) => g.date.getTime() <= now),
        now,
        CHART_DAYS + 1
      )
    ).values()
  ].filter(hasSales);

  // The latest earlier league game that sold tickets, read whole for the same-time comparison
  let previousGame: Game | undefined;
  let previous: SalesTimeline | null = null;
  if (isLeague(game)) {
    for (const candidate of games
      .filter((g) => g.date < game.date && isLeague(g))
      .reverse()) {
      const timeline = (await timelines(prisma, [candidate], now)).get(
        candidate.id
      )!;
      if (hasSales(timeline)) {
        previousGame = candidate;
        previous = timeline;
        break;
      }
    }
  }

  const upcoming = game.date.getTime() > now;
  // A game sold only elsewhere reads 0 throughout: nothing to show
  const tracked = hasSales(current);
  // The moment the numbers are read at: the latest reading, or kickoff once played
  const refTime = current.validUntil;
  const refDaysLeft = (current.kickoff - refTime) / DAY_MS;
  const sold = tracked ? soldAt(current, refTime) : null;
  const before = (timeline: SalesTimeline, msBefore: number) =>
    soldAt(timeline, refTime - msBefore);
  const diff = (then: number | null) =>
    sold === null || then === null ? null : sold - then;
  const previousAtSameTime = previous
    ? soldAt(previous, previous.kickoff - (current.kickoff - refTime))
    : null;

  const lastWeekShares = played.flatMap((t) => {
    const final = soldAt(t, t.kickoff);
    const weekBefore = soldDaysBefore(t, 7);
    return final && weekBefore !== null ? [(final - weekBefore) / final] : [];
  });

  const currentHourly = hourlyBeforeKickoff(current);
  const previousHourly = previous ? hourlyBeforeKickoff(previous) : null;
  const curve = currentHourly.map((value, i) => {
    const hoursLeft = CHART_DAYS * 24 - i;
    const daysLeft = hoursLeft / 24;
    let average: number | null = null;
    if (hoursLeft % 24 === 0) {
      const values = played.flatMap((t) => {
        const v = soldDaysBefore(t, daysLeft);
        return v === null ? [] : [v];
      });
      average =
        values.length >= MIN_GAMES_FOR_AVERAGE
          ? Math.round(mean(values)!)
          : null;
    }
    return {
      daysLeft,
      current: value,
      previous: previousHourly?.[i] ?? null,
      average
    };
  });

  const previousDaily = previous ? soldPerDayBeforeKickoff(previous) : null;
  const daily = soldPerDayBeforeKickoff(current).map(
    ({ daysLeft, sold: s }, i) => ({
      daysLeft,
      current: s,
      previous: previousDaily?.[i]?.sold ?? null
    })
  );

  return {
    game: {
      id: game.id,
      homeTeam: game.homeTeam,
      awayTeam: game.awayTeam,
      kickoff: game.date.getTime(),
      location: game.location,
      competition: competition?.name ?? null,
      isLeague: isLeague(game),
      upcoming
    },
    updatedAt: tracked
      ? current.readings[current.readings.length - 1]!.createdAt
      : null,
    refDaysLeft: tracked ? refDaysLeft : null,
    sold,
    lastDay: diff(before(current, DAY_MS)),
    lastWeek: diff(before(current, 7 * DAY_MS)),
    previous: previousGame
      ? {
          id: previousGame.id,
          opponent: opponentOf(previousGame),
          kickoff: previousGame.date.getTime(),
          soldAtSameTime: previousAtSameTime
        }
      : null,
    lastWeekShare: median(lastWeekShares),
    lastWeekShareGames: lastWeekShares.length,
    curve,
    daily
  };
};

export type TicketOverview = NonNullable<
  Awaited<ReturnType<typeof getTicketOverview>>
>;
