import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { parse, type HTMLElement } from "node-html-parser";
import { CompetitionType, MatchSource, Sport } from "~/generated/prisma/client";
import { BANDY_COMPETITIONS, bandySeasonOf, type BandyCompetition } from "~/server/utils/rewind/config";
import { isSirius, teamKey } from "~/server/utils/rewind/teams";
import { type SiriusMatchInput } from "./types";

const TIME_ZONE = "Europe/Stockholm";

const field = (xData: string, name: string) => xData.match(new RegExp(`${name}:\\s*'?([^',\\n]*)'?`))?.[1] ?? "";

const goals = (value: string) => (value === "" ? null : Number(value));

const parseRow = (row: HTMLElement, competition: BandyCompetition): SiriusMatchInput => {
  const id = row.getAttribute("wire:key")!.replace("listkamp_", "");
  const xData = row
    .querySelectorAll("div")
    .find((d) => d.getAttribute("wire:key")?.startsWith("mc_mini_") && d.hasAttribute("x-data"))
    ?.getAttribute("x-data");
  const divs = row.querySelectorAll("div");
  const time = divs.map((d) => d.text.trim()).find((t) => /^\d{1,2}:\d{2}$/.test(t));
  const team = (side: "H" | "B") =>
    divs.find((d) => d.getAttribute(":class")?.includes(`winner == '${side}'`))?.text.trim();
  const homeTeam = team("H");
  const awayTeam = team("B");
  if (!xData || !time || !homeTeam || !awayTeam) {
    throw new Error(`Profixio: could not read match ${id}`);
  }
  // A renamed field must fail loudly: read as empty, it would overwrite stored dates and scores
  // Midnight Swedish time on the match day, as a unix timestamp
  const timestamp = field(xData, "timestamp");
  if (!/^[1-9]\d*$/.test(timestamp)) throw new Error(`Profixio: no timestamp for match ${id}`);
  const day = formatInTimeZone(Number(timestamp) * 1000, TIME_ZONE, "yyyy-MM-dd");
  const result = field(xData, "hasResult");
  if (result !== "true" && result !== "false") throw new Error(`Profixio: no hasResult for match ${id}`);
  const hasResult = result === "true";
  const homeGoals = hasResult ? goals(field(xData, "homegoals")) : null;
  const awayGoals = hasResult ? goals(field(xData, "awaygoals")) : null;
  const isPlayoff = divs.some((d) => d.classList.contains("font-bold") && d.classList.contains("text-gray-600"));
  const siriusHome = isSirius(homeTeam);
  return {
    source: MatchSource.PROFIXIO,
    externalId: id,
    sport: Sport.BANDY,
    team: competition.team,
    competition: competition.competition,
    competitionType: isPlayoff ? CompetitionType.PLAYOFF : competition.defaultType,
    season: competition.season,
    kickoff: fromZonedTime(`${day}T${time.padStart(5, "0")}:00`, TIME_ZONE),
    homeTeam,
    awayTeam,
    // The classic page only shows the arena for unplayed matches
    venue: null,
    siriusHome,
    opponent: teamKey(siriusHome ? awayTeam : homeTeam),
    siriusGoals: siriusHome ? homeGoals : awayGoals,
    opponentGoals: siriusHome ? awayGoals : homeGoals
  };
};

/**
 * Every match on Profixio's classic team page. Throws when the page has no match rows, which
 * means Profixio changed the page: better a loud failure than silently losing the season.
 */
export const parseProfixioTeamPage = (html: string, competition: BandyCompetition): SiriusMatchInput[] => {
  const rows = parse(html)
    .querySelectorAll("li")
    .filter((li) => li.getAttribute("wire:key")?.startsWith("listkamp_"));
  if (rows.length === 0) {
    throw new Error(`Profixio: no matches on team page ${competition.leagueId}/${competition.teamId}`);
  }
  return rows.map((row) => parseRow(row, competition));
};

const recentSeasons = (now = new Date()) => {
  const current = bandySeasonOf(now);
  const previous = bandySeasonOf(new Date(now.getFullYear() - 1, now.getMonth(), 1));
  return [previous, current];
};

/**
 * Every Sirius match of the configured bandy competitions, from Profixio's classic team page
 * (the newer /app/lx/ pages only show 25 matches).
 */
export const fetchBandyMatches = async ({
  seasons = recentSeasons()
}: { seasons?: string[] } = {}): Promise<SiriusMatchInput[]> => {
  const matches: SiriusMatchInput[] = [];
  for (const competition of BANDY_COMPETITIONS.filter((c) => seasons.includes(c.season))) {
    const url = `https://www.profixio.com/app/leagueid${competition.leagueId}/teams/${competition.teamId}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Profixio: ${response.status} for ${url}`);
    }
    matches.push(...parseProfixioTeamPage(await response.text(), competition));
  }
  return matches;
};
