import { fromZonedTime } from "date-fns-tz";
import { CompetitionType, SiriusTeam, Sport } from "~/generated/prisma/client";
import { featureFlags } from "~/utils/featureFlags";

export interface FootballCompetition {
  /** TheSportsDB league id */
  leagueId: string;
  /** TheSportsDB season: "2026" for Allsvenskan, "2025-2026" for Svenska Cupen */
  season: string;
  /** Sirius' men's or women's team: a women's competition goes in with `SiriusTeam.WOMEN` */
  team: SiriusTeam;
  competition: string;
  competitionType: CompetitionType;
  rounds: number[];
}

const allsvenskan = (season: string): FootballCompetition => ({
  leagueId: "4347",
  season,
  team: SiriusTeam.MEN,
  competition: "Allsvenskan",
  competitionType: CompetitionType.LEAGUE,
  rounds: Array.from({ length: 30 }, (_, i) => i + 1)
});

// Group rounds 1-3; TheSportsDB files the quarter-final, semi-final and final as 125, 150 and 200
const svenskaCupen = (season: string): FootballCompetition => ({
  leagueId: "4756",
  season,
  team: SiriusTeam.MEN,
  competition: "Svenska Cupen",
  competitionType: CompetitionType.CUP,
  rounds: [1, 2, 3, 125, 150, 200]
});

/**
 * Football competitions to sync. Add next year's Allsvenskan and cup seasons here once a year.
 * European qualifiers are left out for now (TheSportsDB's free key can't list them reliably).
 */
export const FOOTBALL_COMPETITIONS: FootballCompetition[] = [
  allsvenskan("2024"),
  allsvenskan("2025"),
  allsvenskan("2026"),
  svenskaCupen("2023-2024"),
  svenskaCupen("2024-2025"),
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
  /** Sirius' men's or women's team */
  team: SiriusTeam;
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
  { leagueId: "17893", teamId: "1447886", season: "2025/26", team: SiriusTeam.MEN, competition: "Elitserien", defaultType: CompetitionType.LEAGUE },
  { leagueId: "28500", teamId: "1584303", season: "2026/27", team: SiriusTeam.MEN, competition: "Elitserien", defaultType: CompetitionType.LEAGUE },
  { leagueId: "28559", teamId: "1606518", season: "2026/27", team: SiriusTeam.MEN, competition: "Svenska Cupen", defaultType: CompetitionType.CUP }
];

/** The bandy season a date falls in, "2025/26" for 1 Aug 2025 – 31 Jul 2026. */
export const bandySeasonOf = (date: Date): string => {
  const year = date.getFullYear();
  const start = date.getMonth() >= 7 ? year : year - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, "0")}`;
};

/** One rewind: football by calendar year ("2026"), bandy by season ("2025-26", 1 Aug – 31 Jul). */
export interface RewindId {
  sport: Sport;
  period: string;
}

const TIME_ZONE = "Europe/Stockholm";

/** The rewind's time range in Swedish time, `from` inclusive, `to` exclusive. */
export const periodRange = ({ sport, period }: RewindId): { from: Date; to: Date } => {
  if (sport === Sport.FOOTBALL) {
    if (!/^\d{4}$/.test(period)) throw new Error(`Not a football rewind period: ${period}`);
    const year = Number(period);
    return {
      from: fromZonedTime(`${year}-01-01T00:00:00`, TIME_ZONE),
      to: fromZonedTime(`${year + 1}-01-01T00:00:00`, TIME_ZONE)
    };
  }
  const match = period.match(/^(\d{4})-(\d{2})$/);
  if (!match || (Number(match[1]) + 1) % 100 !== Number(match[2])) {
    throw new Error(`Not a bandy rewind period: ${period}`);
  }
  const start = Number(match[1]);
  return {
    from: fromZonedTime(`${start}-08-01T00:00:00`, TIME_ZONE),
    to: fromZonedTime(`${start + 1}-08-01T00:00:00`, TIME_ZONE)
  };
};

/** "2026" for football, "Säsongen 2025/26" for bandy. */
export const periodLabel = ({ sport, period }: RewindId): string =>
  sport === Sport.FOOTBALL ? period : `Säsongen ${period.replace("-", "/")}`;

/**
 * The rewinds that exist, and when each opens to users. Football opens once Allsvenskan is over,
 * bandy after the Elitserien final (set the date once it's known). Admins see them before.
 */
export interface RewindConfig extends RewindId {
  opensAt: Date;
  /**
   * A title Sirius won that period, decided at the period's last league game. Whoever went to that
   * game gets a card with `message`.
   */
  champions?: { title: string; message: string };
}

export const REWINDS: RewindConfig[] = [
  {
    sport: Sport.FOOTBALL,
    period: "2026",
    opensAt: new Date("2026-12-01T00:00:00+01:00"),
    champions: {
      title: "Svenska mästare",
      message:
        "Du såg Sirius ta sitt historiska första SM-guld, stort tack för att du valde att göra det genom att ta tåget med Västra Sidan!"
    }
  },
  { sport: Sport.BANDY, period: "2025-26", opensAt: new Date("2026-03-15T00:00:00+01:00") }
];

export const findRewind = ({ sport, period }: RewindId): RewindConfig | undefined =>
  REWINDS.find((r) => r.sport === sport && r.period === period);

/** Whether a rewind can be shown: configured, and open (admins: any configured rewind). */
export const isRewindOpen = (id: RewindId, now: Date, isAdmin: boolean): boolean => {
  const rewind = findRewind(id);
  return !!rewind && (isAdmin || rewind.opensAt <= now);
};

/**
 * Whether someone may see a rewind: users once the feature is on and the rewind has opened; admins
 * every configured rewind, even with the feature off, to check it before launch.
 */
export const canSeeRewind = (id: RewindId, now: Date, isAdmin: boolean): boolean =>
  (featureFlags.ENABLE_REWIND || isAdmin) && isRewindOpen(id, now, isAdmin);
