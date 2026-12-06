import { formatInTimeZone } from "date-fns-tz";
import {
  CompetitionType,
  Sport,
  StripePaymentStatus,
  type Prisma,
  type PrismaClient,
  type SiriusMatch,
  type VastraEvent
} from "~/generated/prisma/client";
import { participantRefundState } from "~/server/utils/refunds";
import { findRewind, periodLabel, periodRange, type RewindId } from "~/server/utils/rewind/config";
import { oneWayKm } from "~/server/utils/rewind/distances";
import { suggestSport } from "~/server/utils/rewind/suggestSport";
import { opponentFromEventName, teamAbbreviation, teamKey } from "~/server/utils/rewind/teams";
import { normaliseEmail } from "~/utils/email";
import { REWIND_KM_PER_HOUR } from "~/utils/rewindAssumptions";
import { isTrainEvent } from "~/utils/transport";

const DAY_MS = 24 * 60 * 60 * 1000;
const TIME_ZONE = "Europe/Stockholm";

export interface Rewind {
  sport: Sport;
  period: string;
  label: string;
  trips: number;
  /** Round trips added up; null when trips were made but none has a known distance */
  km: number | null;
  hours: number | null;
  tripsMissingDistance: number;
  points: number;
  record: { won: number; drawn: number; lost: number };
  goals: { scored: number; conceded: number };
  biggestWin: { opponent: string; siriusGoals: number; opponentGoals: number; date: Date } | null;
  /** `km` is the round trip */
  longestTrip: { opponent: string; city: string; km: number } | null;
  /**
   * Of the opponents visited this period, the one the user has travelled to most, earlier seasons
   * included (Sirius plays each team away about once a season). Only from two trips. `since` is the
   * first of them.
   */
  topOpponent: { opponent: string; trips: number; thisPeriod: number; since: Date } | null;
  /** Trips per calendar month, January first */
  perMonth: number[];
  /** Sirius' win rate (0-1) on the user's trips, and on every away game that period */
  luckyCharm: { withYou: number; overall: number } | null;
  /** "One of the top N % of travellers", only for the top half */
  topPercent: number | null;
  /** How many other people (by email) were on the user's trips that period */
  travelledWith: number;
  /** Everyone who travelled with Västra Sidan that period, by email, and on how many trips */
  season: { travellers: number; trips: number };
  transport: { bus: number; train: number };
  medianDaysBookedAhead: number | null;
  /** The user's first trip this period */
  firstTrip: { opponent: string; date: Date } | null;
  /** Where the user went that period, each city once in the order first visited; for the map */
  destinations: { city: string; lat: number; lng: number; trips: number; opponents: string[] }[];
  /** The results of the user's matches that period, in date order */
  results: { opponent: string; abbreviation: string; siriusGoals: number; opponentGoals: number; result: Result }[];
  /**
   * The title Sirius won that period. `sawItWon` is the period's last league game, where the title
   * was decided, when the user went to it; `message` is what their card then says.
   */
  champions: {
    title: string;
    message: string;
    sawItWon: { opponent: string; date: Date; siriusGoals: number | null; opponentGoals: number | null } | null;
  } | null;
  /**
   * When the user went to every Sirius away game in the league that period. `travellers` is how
   * many did (the user included).
   */
  perfectSeason: { competition: string; matches: number; travellers: number } | null;
}

const heldSeatInclude = {
  event: true,
  stripeRefunds: { select: { stripeRefundId: true, status: true } },
  transfers: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 }
} satisfies Prisma.ParticipantInclude;

type HeldSeat = Prisma.ParticipantGetPayload<{ include: typeof heldSeatInclude }>;

/**
 * Paid seats that are still held: not cancelled, not refunded (or being refunded), on trips that
 * have left. A seat transferred to someone carries their email, so it counts for them and no
 * longer for whoever gave it away; a seat someone paid for counts for whoever holds it.
 */
const heldSeats = async (prisma: PrismaClient, where: Prisma.ParticipantWhereInput): Promise<HeldSeat[]> => {
  const seats = await prisma.participant.findMany({
    where: {
      AND: [
        where,
        {
          cancellationDate: null,
          stripePayments: { some: { status: StripePaymentStatus.SUCCEEDED } },
          event: { date: { lte: new Date() } }
        }
      ]
    },
    include: heldSeatInclude
  });
  return seats.filter((seat) => {
    const refund = participantRefundState(seat.stripeRefunds);
    return !refund.refunded && !refund.pending;
  });
};

/** When the seat's holder got it: when it was booked, or handed over to them */
const heldSince = (seat: HeldSeat) => (seat.transfers[0] ?? seat).createdAt.getTime();

type Result = "won" | "drawn" | "lost";

const resultOf = (match: SiriusMatch): Result | null => {
  if (match.siriusGoals === null || match.opponentGoals === null) return null;
  if (match.siriusGoals > match.opponentGoals) return "won";
  return match.siriusGoals === match.opponentGoals ? "drawn" : "lost";
};

const POINTS: Record<Sport, Record<Result, number>> = {
  [Sport.FOTBOLL]: { won: 3, drawn: 1, lost: 0 },
  [Sport.BANDY]: { won: 2, drawn: 1, lost: 0 }
};

const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
};

const winRate = (matches: SiriusMatch[]) => {
  const results = matches.map(resultOf).filter((r): r is Result => r !== null);
  return results.length === 0 ? null : results.filter((r) => r === "won").length / results.length;
};

interface CountedTrip {
  event: VastraEvent;
  match: SiriusMatch | null;
  date: Date;
}

/**
 * The trips of one sport, from seats: each event once, with its match. `guessUnlinked` also takes
 * trips with no sport whose sport `suggestSport` guesses, e.g. from before trips were linked to
 * matches: only for counting destinations, never for results.
 */
const tripsOfSport = async (
  prisma: PrismaClient,
  seats: HeldSeat[],
  sport: Sport,
  { guessUnlinked = false } = {}
): Promise<CountedTrip[]> => {
  const ofSport = (event: VastraEvent) =>
    event.sport === sport || (guessUnlinked && event.sport === null && suggestSport(event) === sport);
  const events = new Map(seats.filter((s) => ofSport(s.event)).map((s) => [s.event.id, s.event]));
  const matchIds = [...events.values()].flatMap((e) => (e.siriusMatchId ? [e.siriusMatchId] : []));
  const matches = new Map(
    (await prisma.siriusMatch.findMany({ where: { id: { in: matchIds } } })).map((m) => [m.id, m])
  );
  return [...events.values()]
    .map((event) => {
      const match = (event.siriusMatchId && matches.get(event.siriusMatchId)) || null;
      return { event, match, date: match?.kickoff ?? event.date };
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime());
};

/** The trips of one sport and period. */
const countedTrips = async (prisma: PrismaClient, seats: HeldSeat[], id: RewindId) => {
  const { from, to } = periodRange(id);
  return (await tripsOfSport(prisma, seats, id.sport)).filter((t) => t.date >= from && t.date < to);
};

const opponentKey = (trip: CountedTrip) =>
  trip.match?.opponent ?? teamKey(opponentFromEventName(trip.event.name));

/** See `Rewind.topOpponent`. */
const topOpponentFor = async (
  prisma: PrismaClient,
  seats: HeldSeat[],
  id: RewindId,
  trips: CountedTrip[]
): Promise<Rewind["topOpponent"]> => {
  const { to } = periodRange(id);
  const visited = new Map<string, { opponent: string; thisPeriod: number }>();
  for (const trip of trips) {
    const key = opponentKey(trip);
    // The name of the latest trip this period
    visited.set(key, { opponent: opponentFromEventName(trip.event.name), thisPeriod: (visited.get(key)?.thisPeriod ?? 0) + 1 });
  }
  const history = new Map<string, { trips: number; since: Date }>();
  for (const trip of await tripsOfSport(prisma, seats, id.sport, { guessUnlinked: true })) {
    const key = opponentKey(trip);
    if (trip.date >= to || !visited.has(key)) continue;
    const seen = history.get(key);
    history.set(key, { trips: (seen?.trips ?? 0) + 1, since: seen?.since ?? trip.date });
  }
  const [top] = [...history]
    .map(([key, { trips: count, since }]) => ({ ...visited.get(key)!, trips: count, since }))
    .sort((a, b) => b.trips - a.trips || b.thisPeriod - a.thisPeriod);
  return top && top.trips >= 2
    ? { opponent: top.opponent, trips: top.trips, thisPeriod: top.thisPeriod, since: top.since }
    : null;
};

/** See `Rewind.perfectSeason`. `everyone` is every held seat on the period's trips. */
const perfectSeasonFor = (awayMatches: SiriusMatch[], trips: CountedTrip[], everyone: HeldSeat[]): Rewind["perfectSeason"] => {
  const league = awayMatches.filter((m) => m.competitionType === CompetitionType.LEAGUE);
  const wentToAll = (attended: Set<string | null>) => league.every((m) => attended.has(m.id));
  if (league.length === 0 || !wentToAll(new Set(trips.map((t) => t.match?.id ?? null)))) return null;
  const matchesByEmail = new Map<string, Set<string | null>>();
  for (const seat of everyone) {
    const key = normaliseEmail(seat.email);
    matchesByEmail.set(key, (matchesByEmail.get(key) ?? new Set()).add(seat.event.siriusMatchId));
  }
  const travellers = [...matchesByEmail.values()].filter(wentToAll).length;
  return { competition: league[0]!.competition, matches: league.length, travellers };
};

/** Everyone's held seats on this sport's trips that period */
const periodSeats = async (prisma: PrismaClient, id: RewindId) => {
  const { from, to } = periodRange(id);
  // Every held seat on this sport's trips around the period; the exact period is checked per trip
  const seats = await heldSeats(prisma, {
    event: { sport: id.sport, date: { gte: new Date(from.getTime() - 2 * DAY_MS), lt: to } }
  });
  const periodTrips = new Set((await countedTrips(prisma, seats, id)).map((t) => t.event.id));
  return seats.filter((seat) => periodTrips.has(seat.eventId));
};

/** How the user's trips rank among everyone's that period: the share of travellers at or above them. */
const topPercentFor = (seats: HeldSeat[], trips: CountedTrip[]) => {
  if (trips.length === 0) return null;
  const tripsByEmail = new Map<string, Set<string>>();
  for (const seat of seats) {
    const key = normaliseEmail(seat.email);
    tripsByEmail.set(key, (tripsByEmail.get(key) ?? new Set()).add(seat.eventId));
  }
  const counts = [...tripsByEmail.values()].map((s) => s.size);
  const ahead = counts.filter((c) => c > trips.length).length;
  const percent = Math.ceil((100 * (ahead + 1)) / counts.length);
  return percent <= 50 ? percent : null;
};

/** A signed-in user's rewind: their away trips with Västra Sidan in one sport and period. */
export const getRewind = async (prisma: PrismaClient, email: string, id: RewindId): Promise<Rewind> => {
  const userEmail = normaliseEmail(email);
  const mySeats = await heldSeats(prisma, { email: userEmail });
  const trips = await countedTrips(prisma, mySeats, id);
  const { from, to } = periodRange(id);

  const record = { won: 0, drawn: 0, lost: 0 };
  const goals = { scored: 0, conceded: 0 };
  let points = 0;
  let biggestWin: Rewind["biggestWin"] = null;
  let longestTrip: Rewind["longestTrip"] = null;
  let km = 0;
  let tripsMissingDistance = 0;
  const perMonth: number[] = Array.from({ length: 12 }, () => 0);
  const transport = { bus: 0, train: 0 };
  const daysAhead: number[] = [];
  const destinations = new Map<string, Rewind["destinations"][number]>();
  const results: Rewind["results"] = [];

  for (const { event, match, date } of trips) {
    const opponent = opponentFromEventName(event.name);
    const key = match?.opponent ?? teamKey(opponent);

    const destination = oneWayKm(id.sport, key);
    if (destination) {
      const { city, lat, lng } = destination;
      const visited = destinations.get(city) ?? { city, lat, lng, trips: 0, opponents: [] };
      destinations.set(city, {
        ...visited,
        trips: visited.trips + 1,
        opponents: visited.opponents.includes(opponent) ? visited.opponents : [...visited.opponents, opponent]
      });
      km += 2 * destination.km;
      if (!longestTrip || 2 * destination.km > longestTrip.km) {
        longestTrip = { opponent, city: destination.city, km: 2 * destination.km };
      }
    } else {
      tripsMissingDistance++;
    }

    const result = match ? resultOf(match) : null;
    if (match && result) {
      record[result]++;
      results.push({
        opponent,
        abbreviation: teamAbbreviation(id.sport, opponent),
        siriusGoals: match.siriusGoals!,
        opponentGoals: match.opponentGoals!,
        result
      });
      goals.scored += match.siriusGoals!;
      goals.conceded += match.opponentGoals!;
      if (match.competitionType === CompetitionType.LEAGUE) points += POINTS[id.sport][result];
      const margin = match.siriusGoals! - match.opponentGoals!;
      if (
        margin > 0 &&
        (!biggestWin ||
          margin > biggestWin.siriusGoals - biggestWin.opponentGoals ||
          (margin === biggestWin.siriusGoals - biggestWin.opponentGoals && match.siriusGoals! > biggestWin.siriusGoals))
      ) {
        biggestWin = { opponent, siriusGoals: match.siriusGoals!, opponentGoals: match.opponentGoals!, date: match.kickoff };
      }
    }

    perMonth[Number(formatInTimeZone(date, TIME_ZONE, "M")) - 1]!++;
    if (isTrainEvent(event)) transport.train++;
    else transport.bus++;

    const bookedAt = Math.min(...mySeats.filter((s) => s.eventId === event.id).map(heldSince));
    daysAhead.push(Math.floor((event.date.getTime() - bookedAt) / DAY_MS));
  }

  const knownDistance = trips.length - tripsMissingDistance;
  const totalKm = trips.length > 0 && knownDistance === 0 ? null : km;

  const awayMatches = await prisma.siriusMatch.findMany({
    where: { sport: id.sport, siriusHome: false, kickoff: { gte: from, lt: to } }
  });
  const withYou = winRate(trips.flatMap((t) => (t.match ? [t.match] : [])));
  const overall = winRate(awayMatches);

  const champions = findRewind(id)?.champions;
  // The title was decided at the period's last league game
  const lastLeagueGame = champions
    ? await prisma.siriusMatch.findFirst({
        where: { sport: id.sport, competitionType: CompetitionType.LEAGUE, kickoff: { gte: from, lt: to } },
        orderBy: { kickoff: "desc" }
      })
    : null;
  const sawItWon = lastLeagueGame ? trips.find((t) => t.match?.id === lastLeagueGame.id) : undefined;

  const everyone = await periodSeats(prisma, id);
  const myTrips = new Set(trips.map((t) => t.event.id));
  const travelledWith = new Set(
    everyone.filter((s) => myTrips.has(s.eventId)).map((s) => normaliseEmail(s.email)).filter((e) => e !== userEmail)
  ).size;

  const [first] = trips;

  return {
    sport: id.sport,
    period: id.period,
    label: periodLabel(id),
    trips: trips.length,
    km: totalKm,
    hours: totalKm === null ? null : Math.round(totalKm / REWIND_KM_PER_HOUR),
    tripsMissingDistance,
    points,
    record,
    goals,
    biggestWin,
    longestTrip,
    topOpponent: await topOpponentFor(prisma, mySeats, id, trips),
    perMonth,
    luckyCharm: withYou !== null && overall !== null ? { withYou, overall } : null,
    topPercent: topPercentFor(everyone, trips),
    travelledWith,
    season: {
      travellers: new Set(everyone.map((s) => normaliseEmail(s.email))).size,
      trips: new Set(everyone.map((s) => s.eventId)).size
    },
    transport,
    medianDaysBookedAhead: median(daysAhead),
    firstTrip: first ? { opponent: opponentFromEventName(first.event.name), date: first.date } : null,
    destinations: [...destinations.values()],
    results,
    champions: champions
      ? {
          title: champions.title,
          message: champions.message,
          sawItWon: sawItWon?.match
            ? {
                opponent: opponentFromEventName(sawItWon.event.name),
                date: sawItWon.match.kickoff,
                siriusGoals: sawItWon.match.siriusGoals,
                opponentGoals: sawItWon.match.opponentGoals
              }
            : null
        }
      : null,
    perfectSeason: perfectSeasonFor(awayMatches, trips, everyone)
  };
};
