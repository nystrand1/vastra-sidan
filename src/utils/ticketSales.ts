/** Ticket sales maths shared by the server and the page. All times are epoch milliseconds. */

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
/** How far before kickoff the charts look. Most games are only tracked for 1–2 weeks. */
export const CHART_DAYS = 14;
/** The season average is only drawn on days where at least this many games have data. */
export const MIN_GAMES_FOR_AVERAGE = 5;

export interface SalesRecord {
  createdAt: number;
  ticketsSold: number;
}

export interface SalesTimeline {
  kickoff: number;
  /** Readings before kickoff, oldest first */
  readings: SalesRecord[];
  /** The last moment the readings speak for: kickoff once played, else the latest reading */
  validUntil: number;
}

/**
 * The readings that count for a game: those before kickoff, oldest first. Sirius now and then
 * answers 0 in the middle of a sale; a 0 after sales have started is dropped.
 */
export const toTimeline = (
  records: SalesRecord[],
  kickoff: number,
  now: number
): SalesTimeline => {
  let started = false;
  const readings = records
    .filter((r) => r.createdAt < kickoff)
    .sort((a, b) => a.createdAt - b.createdAt)
    .filter((r) => {
      if (r.ticketsSold > 0) started = true;
      return r.ticketsSold > 0 || !started;
    });
  const last = readings[readings.length - 1];
  return {
    kickoff,
    readings,
    validUntil: kickoff <= now ? kickoff : (last?.createdAt ?? kickoff)
  };
};

/** Tickets sold at a moment: the latest reading at or before it, or null outside what was tracked. */
export const soldAt = (timeline: SalesTimeline, at: number): number | null => {
  const { readings, validUntil } = timeline;
  if (!readings[0] || at < readings[0].createdAt || at > validUntil)
    return null;
  let sold = readings[0].ticketsSold;
  for (const r of readings) {
    if (r.createdAt > at) break;
    sold = r.ticketsSold;
  }
  return sold;
};

/** Tickets sold the given number of days before kickoff. */
export const soldDaysBefore = (timeline: SalesTimeline, daysLeft: number) =>
  soldAt(timeline, timeline.kickoff - daysLeft * DAY_MS);

/** Whether the game has any ticket sales at all (friendlies sold elsewhere read 0 throughout). */
export const hasSales = (timeline: SalesTimeline) =>
  timeline.readings.some((r) => r.ticketsSold > 0);

/** One value per hour over the last CHART_DAYS days before kickoff, oldest first. */
export const hourlyBeforeKickoff = (timeline: SalesTimeline) =>
  Array.from({ length: CHART_DAYS * 24 + 1 }, (_, i) => {
    const hoursLeft = CHART_DAYS * 24 - i;
    return soldAt(timeline, timeline.kickoff - hoursLeft * HOUR_MS);
  });

/**
 * Tickets sold in each 24 hours before kickoff: entry `daysLeft` is what sold between `daysLeft` and
 * `daysLeft - 1` days before kickoff, or null where either end wasn't tracked.
 */
export const soldPerDayBeforeKickoff = (timeline: SalesTimeline) =>
  Array.from({ length: CHART_DAYS }, (_, i) => {
    const daysLeft = CHART_DAYS - i;
    const from = soldDaysBefore(timeline, daysLeft);
    const to = soldDaysBefore(timeline, daysLeft - 1);
    return { daysLeft, sold: from === null || to === null ? null : to - from };
  });

export const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

export const mean = (values: number[]) =>
  values.length === 0
    ? null
    : values.reduce((a, b) => a + b, 0) / values.length;
