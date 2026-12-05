import { CompetitionType } from "~/generated/prisma/client";

export interface FootballCompetition {
  /** TheSportsDB league id */
  leagueId: string;
  /** TheSportsDB season: "2026" for Allsvenskan, "2025-2026" for Svenska Cupen */
  season: string;
  competition: string;
  competitionType: CompetitionType;
  rounds: number[];
}

const allsvenskan = (season: string): FootballCompetition => ({
  leagueId: "4347",
  season,
  competition: "Allsvenskan",
  competitionType: CompetitionType.LEAGUE,
  rounds: Array.from({ length: 30 }, (_, i) => i + 1)
});

// Group rounds 1-3; TheSportsDB files the quarter-final, semi-final and final as 125, 150 and 200
const svenskaCupen = (season: string): FootballCompetition => ({
  leagueId: "4756",
  season,
  competition: "Svenska Cupen",
  competitionType: CompetitionType.CUP,
  rounds: [1, 2, 3, 125, 150, 200]
});

/**
 * Football competitions to sync. Add next year's Allsvenskan and cup seasons here once a year.
 * European qualifiers are left out for now (TheSportsDB's free key can't list them reliably).
 */
export const FOOTBALL_COMPETITIONS: FootballCompetition[] = [
  allsvenskan("2025"),
  allsvenskan("2026"),
  svenskaCupen("2025-2026"),
  svenskaCupen("2026-2027")
];

export interface BandyCompetition {
  /** Profixio league id */
  leagueId: string;
  /** Sirius' team id in that league */
  teamId: string;
  /** "2025/26" */
  season: string;
  competition: string;
  /** Rows with a round label ("1/4 - B1 (1/5)") are playoff games; the rest get this type. */
  defaultType: CompetitionType;
}

/**
 * Bandy competitions to sync, one entry per season and competition. Each season, find the new
 * league ids on https://www.profixio.com/app/lx/SBF?t=competitions and Sirius' team id on the
 * league page. Svenska Cupen 2025/26 isn't known yet.
 */
export const BANDY_COMPETITIONS: BandyCompetition[] = [
  { leagueId: "17893", teamId: "1447886", season: "2025/26", competition: "Elitserien", defaultType: CompetitionType.LEAGUE },
  { leagueId: "28500", teamId: "1584303", season: "2026/27", competition: "Elitserien", defaultType: CompetitionType.LEAGUE },
  { leagueId: "28559", teamId: "1606518", season: "2026/27", competition: "Svenska Cupen", defaultType: CompetitionType.CUP }
];

/** The bandy season a date falls in, "2025/26" for 1 Aug 2025 – 31 Jul 2026. */
export const bandySeasonOf = (date: Date): string => {
  const year = date.getFullYear();
  const start = date.getMonth() >= 7 ? year : year - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, "0")}`;
};
