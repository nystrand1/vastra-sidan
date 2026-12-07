import { afterEach, describe, expect, it, vi } from "vitest";
import { CompetitionType } from "~/generated/prisma/client";
import { publicCaller } from "../helpers/caller";
import { createTicketGame } from "../helpers/factories";

const at = (iso: string) =>
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });

const season = (year: number) =>
  publicCaller().public.getSeasonOverview({ season: year });

// The default game sells 1000 two weeks out and 100 more a day: 2375 at its last reading
const finalSold = (base: number) => (d: number) =>
  Math.round(base + (14 - d) * 100);

afterEach(() => {
  vi.useRealTimers();
});

describe("season overview", () => {
  it("averages the played league games' tickets at kickoff", async () => {
    at("2026-11-01T12:00:00Z");
    await createTicketGame("AIK", "2026-05-01T13:00:00Z", {
      sold: finalSold(1000)
    });
    await createTicketGame("Hammarby IF", "2026-06-01T13:00:00Z", {
      sold: finalSold(3000)
    });
    await createTicketGame("Djurgårdens IF", "2026-07-01T13:00:00Z", {
      sold: finalSold(5000)
    });

    const result = await season(2026);

    expect(result.games.map((g) => g.sold)).toEqual([2375, 4375, 6375]);
    expect(result.league).toEqual({
      games: 3,
      average: 4375,
      median: 4375,
      total: 13125,
      highest: {
        id: expect.any(String),
        opponent: "Djurgårdens IF",
        sold: 6375
      },
      lowest: { id: expect.any(String), opponent: "AIK", sold: 2375 }
    });
  });

  it("lists friendlies, cup games and the next game, but averages only played league games", async () => {
    at("2026-10-01T12:00:00Z");
    await createTicketGame("AIK", "2026-05-01T13:00:00Z");
    await createTicketGame("Accra Lions FC", "2026-07-27T11:00:00Z", {
      competition: null,
      sold: () => 9999
    });
    await createTicketGame("Utsiktens BK", "2026-03-01T13:00:00Z", {
      competition: CompetitionType.CUP,
      sold: () => 9999
    });
    // Next game: read at its latest reading, 8 days before kickoff
    await createTicketGame("IF Elfsborg", "2026-10-09T12:00:00Z", {
      untilDays: 8
    });

    const result = await season(2026);

    expect(result.games.map((g) => g.opponent)).toEqual([
      "Utsiktens BK",
      "AIK",
      "Accra Lions FC",
      "IF Elfsborg"
    ]);
    expect(
      result.games.find((g) => g.opponent === "IF Elfsborg")
    ).toMatchObject({
      upcoming: true,
      isLeague: true,
      sold: 1600
    });
    expect(
      result.games.find((g) => g.opponent === "Utsiktens BK")
    ).toMatchObject({
      isLeague: false,
      competition: "Svenska Cupen"
    });
    expect(result.league.games).toBe(1);
    expect(result.league.average).toBe(2375);
  });

  it("leaves out games with no sales here, and ignores a 0 just before kickoff", async () => {
    at("2026-11-01T12:00:00Z");
    await createTicketGame("Sold elsewhere", "2026-05-01T13:00:00Z", {
      sold: () => 0
    });
    await createTicketGame("Blip", "2026-06-01T13:00:00Z", {
      sold: (d) => (d === 0.25 ? 0 : finalSold(1000)(d))
    });

    const result = await season(2026);

    expect(result.games.map((g) => g.sold)).toEqual([null, 2350]);
    expect(result.withoutSales).toBe(1);
    expect(result.league.average).toBe(2350);
  });

  it("compares with the previous season's average", async () => {
    at("2026-11-01T12:00:00Z");
    await createTicketGame("AIK", "2025-05-01T13:00:00Z", {
      sold: finalSold(1000)
    });
    await createTicketGame("AIK", "2026-05-01T13:00:00Z", {
      sold: finalSold(2000)
    });

    const result = await season(2026);

    expect(result.league.average).toBe(3375);
    expect(result.previousAverage).toBe(2375);
  });

  it("is empty for a season without games", async () => {
    const result = await season(2019);

    expect(result.games).toEqual([]);
    expect(result.league.average).toBeNull();
    expect(result.league.highest).toBeNull();
    expect(result.previousAverage).toBeNull();
  });
});
