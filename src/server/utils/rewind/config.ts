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
