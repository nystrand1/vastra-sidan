import { CompetitionType, type PrismaClient } from "~/generated/prisma/client";
import { mean, median } from "~/utils/ticketSales";
import { competitions, opponentOf, type Game } from "./ticketOverview";

/** The games played (or to be played) at home in a season: a calendar year, as Allsvenskan. */
const gamesIn = (prisma: PrismaClient, season: number) =>
  prisma.fotballGame.findMany({
    where: {
      date: {
        gte: new Date(Date.UTC(season, 0, 1)),
        lt: new Date(Date.UTC(season + 1, 0, 1))
      }
    },
    select: {
      id: true,
      date: true,
      homeTeam: true,
      awayTeam: true,
      location: true
    },
    orderBy: { date: "asc" }
  });

/**
 * Tickets sold at kickoff, or so far for a game not yet played: the latest reading before kickoff.
 * A 0 once sales have started is one of Sirius' blips, and a game reading 0 throughout was sold
 * elsewhere, so only readings above 0 count.
 */
const soldBeforeKickoff = async (prisma: PrismaClient, game: Game) => {
  const reading = await prisma.ticketSalesRecord.findFirst({
    where: {
      fotballGameId: game.id,
      createdAt: { lt: game.date },
      ticketsSold: { gt: 0 }
    },
    orderBy: { createdAt: "desc" },
    select: { ticketsSold: true }
  });
  return reading?.ticketsSold ?? null;
};

const seasonGames = async (
  prisma: PrismaClient,
  season: number,
  now: number
) => {
  const games = await gamesIn(prisma, season);
  const competitionOf = await competitions(prisma, games);
  return Promise.all(
    games.map(async (game) => {
      const competition = competitionOf.get(game.id) ?? null;
      return {
        id: game.id,
        kickoff: game.date.getTime(),
        opponent: opponentOf(game),
        competition: competition?.name ?? null,
        isLeague: competition?.type === CompetitionType.LEAGUE,
        upcoming: game.date.getTime() > now,
        sold: await soldBeforeKickoff(prisma, game)
      };
    })
  );
};

type SeasonGame = Awaited<ReturnType<typeof seasonGames>>[number];

/** The league games already played that sold tickets here: what the season's numbers are made of. */
const counted = (games: SeasonGame[]) =>
  games.filter(
    (g): g is SeasonGame & { sold: number } =>
      g.isLeague && !g.upcoming && g.sold !== null
  );

/** /biljettstatistik's season view: every home game's tickets and the league games' average. */
export const getSeasonOverview = async (
  prisma: PrismaClient,
  season: number,
  now = Date.now()
) => {
  const [games, previousGames] = await Promise.all([
    seasonGames(prisma, season, now),
    seasonGames(prisma, season - 1, now)
  ]);
  const league = counted(games);
  const sold = league.map((g) => g.sold);
  const previousSold = counted(previousGames).map((g) => g.sold);
  const byTickets = [...league].sort((a, b) => b.sold - a.sold);
  const rounded = (n: number | null) => (n === null ? null : Math.round(n));
  const pick = (g: (typeof league)[number] | undefined) =>
    g ? { id: g.id, opponent: g.opponent, sold: g.sold } : null;

  return {
    season,
    games,
    league: {
      games: league.length,
      average: rounded(mean(sold)),
      median: median(sold),
      total: sold.reduce((sum, s) => sum + s, 0),
      highest: pick(byTickets[0]),
      lowest: pick(byTickets[byTickets.length - 1])
    },
    previousAverage: rounded(mean(previousSold)),
    withoutSales: games.filter((g) => !g.upcoming && g.sold === null).length
  };
};

export type SeasonOverview = Awaited<ReturnType<typeof getSeasonOverview>>;
