import { formatSwedishTime } from "~/utils/formatSwedishTime";

export interface SalesRecord {
  /** Epoch milliseconds */
  createdAt: number;
  ticketsSold: number;
}

export interface DailySales {
  /** Swedish calendar day, yyyy-MM-dd */
  day: string;
  /** Sold that day, or null for a day with no records (a gap in the sync) */
  sold: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const nextDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

/**
 * Tickets sold per Swedish calendar day: the day's last count minus the day before's last
 * count. The first day, and a day after a gap, count from their own first record, so sales
 * nobody saw aren't put on that day.
 */
export const toDailySales = (records: SalesRecord[]): DailySales[] => {
  const byDay = new Map<string, { first: number; last: number }>();
  for (const record of [...records].sort((a, b) => a.createdAt - b.createdAt)) {
    const day = formatSwedishTime(record.createdAt, "yyyy-MM-dd");
    const seen = byDay.get(day);
    byDay.set(day, { first: seen?.first ?? record.ticketsSold, last: record.ticketsSold });
  }

  const days = [...byDay.keys()];
  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  if (!firstDay || !lastDay) return [];

  const result: DailySales[] = [];
  let previous: { first: number; last: number } | undefined;
  for (let day = firstDay; day <= lastDay; day = nextDay(day)) {
    const today = byDay.get(day);
    result.push({
      day,
      sold: today ? today.last - (previous?.last ?? today.first) : null
    });
    previous = today;
  }
  return result;
};

/**
 * The count at each whole day before kickoff (the last record nearest that day), for lining
 * up matches played on different dates. Records from kickoff on are left out.
 */
export const salesByDaysBeforeMatch = (records: SalesRecord[], kickoff: number) => {
  const byDay = new Map<number, number>();
  for (const record of [...records].sort((a, b) => a.createdAt - b.createdAt)) {
    if (record.createdAt >= kickoff) continue;
    byDay.set(Math.round((kickoff - record.createdAt) / DAY_MS), record.ticketsSold);
  }
  return byDay;
};
