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
import { opponentFromEventName, teamKey } from "~/server/utils/rewind/teams";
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
  /** Only when the user went to the same opponent at least twice */
  topOpponent: { opponent: string; trips: number } | null;
  /** Trips per calendar month, January first */
  perMonth: number[];
  /** Sirius' win rate (0-1) on the user's trips, and on every away game that period */
  luckyCharm: { withYou: number; overall: number } | null;
  /** "One of the top N % of travellers", only for the top half */
  topPercent: number | null;
  transport: { bus: number; train: number };
  medianDaysBookedAhead: number | null;
  /** The user's first trip on record, any sport */
  firstTrip: { eventName: string; date: Date } | null;
  /** The title Sirius won that period, with the league points it took over the whole season (home games too) */
  champions: { title: string; competition: string; seasonPoints: number } | null;
}

const heldSeatInclude = {
  event: true,
  stripeRefunds: { select: { stripeRefundId: true, status: true } }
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

/** The trips of one sport and period, from seats: each event once, with its match. */
const countedTrips = async (prisma: PrismaClient, seats: HeldSeat[], id: RewindId) => {
  const events = new Map(seats.filter((s) => s.event.sport === id.sport).map((s) => [s.event.id, s.event]));
  const matchIds = [...events.values()].flatMap((e) => (e.siriusMatchId ? [e.siriusMatchId] : []));
  const matches = new Map(
    (await prisma.siriusMatch.findMany({ where: { id: { in: matchIds } } })).map((m) => [m.id, m])
  );
  const { from, to } = periodRange(id);
  const trips: CountedTrip[] = [];
  for (const event of events.values()) {
    const match = (event.siriusMatchId && matches.get(event.siriusMatchId)) || null;
    const date = match?.kickoff ?? event.date;
    if (date >= from && date < to) trips.push({ event, match, date });
  }
  return trips.sort((a, b) => a.date.getTime() - b.date.getTime());
};

/** How the user's trips rank among everyone's that period: the share of travellers at or above them. */
const topPercentFor = async (prisma: PrismaClient, id: RewindId, trips: CountedTrip[]) => {
  if (trips.length === 0) return null;
  const { from, to } = periodRange(id);
  // Every held seat on this sport's trips around the period; the exact period is checked per trip
  const seats = await heldSeats(prisma, {
    event: { sport: id.sport, date: { gte: new Date(from.getTime() - 2 * DAY_MS), lt: to } }
  });
  const periodTrips = new Set((await countedTrips(prisma, seats, id)).map((t) => t.event.id));
  const tripsByEmail = new Map<string, Set<string>>();
  for (const seat of seats) {
    if (!periodTrips.has(seat.eventId)) continue;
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
  const byOpponent = new Map<string, { opponent: string; trips: number }>();
  const transport = { bus: 0, train: 0 };
  const daysAhead: number[] = [];

  for (const { event, match, date } of trips) {
    const opponent = opponentFromEventName(event.name);
    const key = match?.opponent ?? teamKey(opponent);

    const destination = oneWayKm(id.sport, key);
    if (destination) {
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
    const seen = byOpponent.get(key) ?? { opponent, trips: 0 };
    byOpponent.set(key, { ...seen, trips: seen.trips + 1 });
    if (isTrainEvent(event)) transport.train++;
    else transport.bus++;

    const bookedAt = Math.min(...mySeats.filter((s) => s.eventId === event.id).map((s) => s.createdAt.getTime()));
    daysAhead.push(Math.floor((event.date.getTime() - bookedAt) / DAY_MS));
  }

  const knownDistance = trips.length - tripsMissingDistance;
  const totalKm = trips.length > 0 && knownDistance === 0 ? null : km;
  const top = [...byOpponent.values()].sort((a, b) => b.trips - a.trips)[0];

  const awayMatches = await prisma.siriusMatch.findMany({
    where: { sport: id.sport, siriusHome: false, kickoff: { gte: from, lt: to } }
  });
  const withYou = winRate(trips.flatMap((t) => (t.match ? [t.match] : [])));
  const overall = winRate(awayMatches);

  const championsConfig = findRewind(id)?.champions;
  const champions = championsConfig
    ? {
        ...championsConfig,
        seasonPoints: (
          await prisma.siriusMatch.findMany({
            where: {
              sport: id.sport,
              competition: championsConfig.competition,
              competitionType: CompetitionType.LEAGUE,
              kickoff: { gte: from, lt: to }
            }
          })
        ).reduce((sum, match) => {
          const result = resultOf(match);
          return result ? sum + POINTS[id.sport][result] : sum;
        }, 0)
      }
    : null;

  const first = [...mySeats].sort((a, b) => a.event.date.getTime() - b.event.date.getTime())[0];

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
    topOpponent: top && top.trips >= 2 ? top : null,
    perMonth,
    luckyCharm: withYou !== null && overall !== null ? { withYou, overall } : null,
    topPercent: await topPercentFor(prisma, id, trips),
    transport,
    medianDaysBookedAhead: median(daysAhead),
    firstTrip: first ? { eventName: first.event.name, date: first.event.date } : null,
    champions
  };
};
