import { describe, expect, it } from "vitest";
import { BANDY_COMPETITIONS } from "~/server/utils/rewind/config";
import { fetchBandyMatches, parseProfixioTeamPage } from "~/server/utils/rewind/sources/profixio";
import { teamKey } from "~/server/utils/rewind/teams";
import { profixioTeamPage, readFixture } from "../mocks/profixio";

const elitserien = BANDY_COMPETITIONS.find((c) => c.leagueId === "17893")!;
const rows = () => parseProfixioTeamPage(readFixture("profixio-team.html"), elitserien);

describe("bandy matches from Profixio", () => {
  it("reads every row of the team page", () => {
    expect(rows()).toHaveLength(3);
    expect(rows()[1]).toEqual({
      source: "PROFIXIO",
      externalId: "32565152",
      sport: "BANDY",
      team: "HERR",
      competition: "Elitserien",
      competitionType: "PLAYOFF",
      season: "2025/26",
      kickoff: new Date("2026-02-17T18:00:00Z"),
      homeTeam: "IK Sirius",
      awayTeam: "Hammarby IF",
      venue: null,
      siriusHome: true,
      opponent: teamKey("Hammarby IF"),
      siriusGoals: 5,
      opponentGoals: 4
    });
  });

  it("marks a row without a round label with the competition's type", () => {
    expect(rows()[0]).toMatchObject({
      competitionType: "LEAGUE",
      kickoff: new Date("2025-10-11T15:00:00Z"),
      siriusHome: false,
      opponent: teamKey("Vetlanda BK"),
      siriusGoals: 3,
      opponentGoals: 3
    });
  });

  it("leaves the score empty for an unplayed match", () => {
    expect(rows()[2]).toMatchObject({
      externalId: "32565999",
      kickoff: new Date("2026-03-10T18:00:00Z"),
      siriusGoals: null,
      opponentGoals: null
    });
  });

  it("throws when the page has no match rows", () => {
    expect(() => parseProfixioTeamPage("<html></html>", elitserien)).toThrow();
  });

  it("throws rather than store a wrong date or score when Profixio renames a field", () => {
    const page = readFixture("profixio-team.html");
    expect(() => parseProfixioTeamPage(page.replaceAll("timestamp:", "starttime:"), elitserien)).toThrow(/timestamp/);
    expect(() => parseProfixioTeamPage(page.replaceAll("hasResult:", "played:"), elitserien)).toThrow(/hasResult/);
  });

  it("fetches the classic team page of each configured competition", async () => {
    profixioTeamPage("17893", "1447886", readFixture("profixio-team.html"));

    const matches = await fetchBandyMatches({ seasons: ["2025/26"] });

    expect(matches.map((m) => m.externalId)).toEqual(["32413354", "32565152", "32565999"]);
  });
});
