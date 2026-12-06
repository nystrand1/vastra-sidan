import { describe, expect, it } from "vitest";
import { matchOpponent, teamKey } from "~/server/utils/rewind/teams";
import { fetchFootballMatches } from "~/server/utils/rewind/sources/theSportsDb";
import { footballRound, tsdbEvent } from "../mocks/theSportsDb";

const fetch2026 = () => fetchFootballMatches({ seasons: ["2026"], delayMs: 0 });

describe("football matches from TheSportsDB", () => {
  it("keeps only Sirius matches and maps them", async () => {
    footballRound("4347", "2026", 1, [
      tsdbEvent({
        idEvent: "1",
        dateEvent: "2026-04-04",
        strTime: "13:00:00",
        strHomeTeam: "Degerfors",
        strAwayTeam: "Sirius",
        intHomeScore: "0",
        intAwayScore: "3",
        strVenue: "Stora Valla",
        strStatus: "FT"
      }),
      tsdbEvent({ idEvent: "2", strHomeTeam: "Hammarby", strAwayTeam: "Mjällby" })
    ]);

    const matches = await fetch2026();

    expect(matches).toEqual([
      {
        source: "THESPORTSDB",
        externalId: "1",
        sport: "FOOTBALL",
        team: "MEN",
        competition: "Allsvenskan",
        competitionType: "LEAGUE",
        season: "2026",
        kickoff: new Date("2026-04-04T13:00:00Z"),
        homeTeam: "Degerfors",
        awayTeam: "Sirius",
        venue: "Stora Valla",
        siriusHome: false,
        siriusGoals: 3,
        opponentGoals: 0
      }
    ]);
  });

  it("maps a home match from Sirius' side", async () => {
    footballRound("4347", "2026", 29, [
      tsdbEvent({ strHomeTeam: "Sirius", strAwayTeam: "Djurgården", intHomeScore: "1", intAwayScore: "0" })
    ]);

    const [match] = await fetch2026();

    expect(match).toMatchObject({ siriusHome: true, siriusGoals: 1, opponentGoals: 0 });
    expect(matchOpponent(match!)).toBe(teamKey("Djurgården"));
  });

  it("leaves the score empty for a match not yet played", async () => {
    footballRound("4347", "2026", 2, [tsdbEvent({ intHomeScore: null, intAwayScore: null, strStatus: "NS" })]);

    const [match] = await fetch2026();

    expect(match).toMatchObject({ siriusGoals: null, opponentGoals: null });
  });

  it("stores an empty venue as null", async () => {
    footballRound("4347", "2026", 20, [tsdbEvent({ strVenue: "" })]);

    const [match] = await fetch2026();

    expect(match?.venue).toBeNull();
  });

  it("asks for cup knockout rounds 125, 150 and 200", async () => {
    footballRound("4756", "2025-2026", 150, [
      tsdbEvent({ dateEvent: "2026-03-22", strHomeTeam: "Hammarby", intHomeScore: "3", intAwayScore: "3" })
    ]);

    const matches = await fetchFootballMatches({ seasons: ["2025-2026"], delayMs: 0 });

    expect(matches).toEqual([
      expect.objectContaining({ competition: "Svenska Cupen", competitionType: "CUP", season: "2025-2026" })
    ]);
  });

  it("throws when the requested seasons have no Sirius match at all", async () => {
    // Every round answers { events: null }: an outage, a restricted key or a renamed team
    await expect(fetch2026()).rejects.toThrow(/no Sirius matches/);
  });
});
