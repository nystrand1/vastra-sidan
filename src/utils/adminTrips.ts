import { formatSwedishTime } from "~/utils/formatSwedishTime";

export type AdminBus = {
  id: string;
  name: string;
  seats: number;
  passengers: number;
  /** The bus, or its whole trip, is cancelled */
  cancelled: boolean;
};

type SeatCount = { seats: number; passengers: number; cancelled?: boolean };

export const compareBusNames = (a: string, b: string): number => a.localeCompare(b, "sv", { numeric: true });

const stockholmDay = (date: Date | string) => formatSwedishTime(date, "yyyy-MM-dd");

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

export const daysUntil = (date: Date | string, now: Date = new Date()): number =>
  dayNumber(stockholmDay(date)) - dayNumber(stockholmDay(now));

export const isUpcoming = (date: Date | string, now: Date = new Date()): boolean => daysUntil(date, now) >= 0;

export const relativeDay = (date: Date | string, now: Date = new Date()): string => {
  const days = daysUntil(date, now);
  if (days === 0) return "idag";
  if (days === 1) return "imorgon";
  return `om ${days} dagar`;
};

const SYNCED_DATE_SUFFIX =
  / - \d{1,2} (januari|februari|mars|april|maj|juni|juli|augusti|september|oktober|november|december)$/;

export const tripHeading = (name: string): string => name.replace(SYNCED_DATE_SUFFIX, "");

export const sportLabel = (sport: "FOOTBALL" | "BANDY" | null): string | null => {
  if (sport === "FOOTBALL") return "Fotboll";
  if (sport === "BANDY") return "Bandy";
  return null;
};

export const isFull = (bus: SeatCount): boolean => bus.passengers >= bus.seats;

export const busLabel = (bus: SeatCount): string => {
  if (bus.cancelled) return "Inställd";
  return isFull(bus) ? "Full" : `${bus.passengers}/${bus.seats}`;
};

/** Seats taken and offered on the buses that still run. */
export const seatTotals = (
  allBuses: SeatCount[]
): { taken: number; seats: number; full: boolean } => {
  const buses = allBuses.filter((bus) => !bus.cancelled);
  const taken = buses.reduce((sum, bus) => sum + bus.passengers, 0);
  const seats = buses.reduce((sum, bus) => sum + bus.seats, 0);
  return { taken, seats, full: buses.length > 0 && taken >= seats };
};

export const pastYearOptions = (
  dates: (Date | string)[],
  now: Date = new Date()
): { years: number[]; defaultYear: number | "all" } => {
  const years = [...new Set(dates.map((date) => Number(formatSwedishTime(date, "yyyy"))))].sort((a, b) => b - a);
  const currentYear = Number(formatSwedishTime(now, "yyyy"));
  if (years.includes(currentYear)) return { years, defaultYear: currentYear };
  return { years, defaultYear: years[0] ?? "all" };
};
