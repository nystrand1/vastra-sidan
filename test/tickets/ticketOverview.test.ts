import { afterEach, describe, expect, it, vi } from "vitest";
import { CompetitionType } from "~/generated/prisma/client";
import { DAY_MS } from "~/utils/ticketSales";
import { publicCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createSiriusMatch } from "../helpers/factories";

const at = (iso: string) =>
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });

/** A game with a reading every 6 hours from `fromDays` before kickoff up to `untilDays` before. */
const createGame = async (
  opponent: string,
  kickoffIso: string,
  {
    fromDays = 14,
    untilDays = 0.25,
    sold = (daysLeft: number) => Math.round(1000 + (14 - daysLeft) * 100),
    competition = CompetitionType.LEAGUE
  }: {
    fromDays?: number;
    untilDays?: number;
    sold?: (daysLeft: number) => number;
    competition?: CompetitionType | null;
  } = {}
) => {
  const kickoff = new Date(kickoffIso);
  const game = await prisma.fotballGame.create({
    data: {
      date: kickoff,
      homeTeam: "IK Sirius",
      awayTeam: opponent,
      ticketLink: "",
      location: "Studenternas"
    }
  });
  const readings = [];
  for (let d = fromDays; d >= untilDays - 1e-9; d -= 0.25) {
    readings.push({
      fotballGameId: game.id,
      ticketsSold: sold(d),
      createdAt: new Date(kickoff.getTime() - d * DAY_MS)
    });
  }
  await prisma.ticketSalesRecord.createMany({ data: readings });
  if (competition) {
    await createSiriusMatch({
      homeTeam: "IK Sirius",
      awayTeam: opponent,
      siriusHome: true,
      kickoff,
      competition:
        competition === CompetitionType.LEAGUE
          ? "Allsvenskan"
          : "Svenska Cupen",
      competitionType: competition
    });
  }
  return game;
};

const overview = (gameId: string) =>
  publicCaller().public.getTicketOverview({ gameId });

afterEach(() => {
  vi.useRealTimers();
});

describe("ticket overview", () => {
  it("compares with the previous league game that sold tickets, at the same time before kickoff", async () => {
    at("2026-10-01T12:00:00Z");
    await createGame("Degerfors IF", "2026-09-14T17:00:00Z", {
      sold: (d) => 5000 + (14 - d) * 100
    });
    // In between: a friendly, and a league game whose tickets were sold elsewhere
    await createGame("Accra Lions FC", "2026-09-20T12:00:00Z", {
      competition: null
    });
    await createGame("Malmö FF", "2026-09-27T12:00:00Z", { sold: () => 0 });
    const elfsborg = await createGame("IF Elfsborg", "2026-10-09T12:00:00Z", {
      untilDays: 8
    });

    const result = await overview(elfsborg.id);

    expect(result!.game).toMatchObject({
      awayTeam: "IF Elfsborg",
      competition: "Allsvenskan",
      isLeague: true,
      upcoming: true
    });
    expect(result!.refDaysLeft).toBeCloseTo(8);
    expect(result!.sold).toBe(1600);
    expect(result!.previous).toMatchObject({
      opponent: "Degerfors IF",
      soldAtSameTime: 5600
    });
  });

  it("does not take a friendly for a league game played the day after against another team", async () => {
    await createGame("IFK Göteborg", "2026-07-26T12:00:00Z");
    const accra = await createGame("Accra Lions FC", "2026-07-27T11:00:00Z", {
      competition: null
    });

    const result = await overview(accra.id);

    expect(result!.game).toMatchObject({ competition: null, isLeague: false });
    expect(result!.previous).toBeNull();
    expect(result!.curve.every((p) => p.average === null)).toBe(true);
  });

  it("averages the season's played league games, only on days at least five of them were tracked", async () => {
    at("2026-11-01T12:00:00Z");
    const kickoffs = [
      "2026-05-01",
      "2026-06-01",
      "2026-07-01",
      "2026-08-01",
      "2026-09-01"
    ];
    for (const [i, day] of kickoffs.entries()) {
      // Four games tracked 14 days, the last only 5
      await createGame(`Team ${i}`, `${day}T13:00:00Z`, {
        fromDays: i === 4 ? 5 : 14,
        sold: (d) => 1000 * (i + 1) + (14 - d) * 10
      });
    }
    // Last season and a friendly don't count
    await createGame("Gammal", "2025-09-01T13:00:00Z", { sold: () => 99999 });
    await createGame("Vänskap", "2026-09-15T13:00:00Z", {
      competition: null,
      sold: () => 99999
    });
    const current = await createGame("Nu", "2026-11-10T13:00:00Z", {
      untilDays: 9
    });

    const result = await overview(current.id);
    const averageAt = (daysLeft: number) =>
      result!.curve.find((p) => p.daysLeft === daysLeft)!.average;

    // Day 10: only four games tracked
    expect(averageAt(10)).toBeNull();
    // Day 5: all five, (1000+2000+3000+4000+5000)/5 + 90
    expect(averageAt(5)).toBe(3090);
    expect(result!.curve.find((p) => p.daysLeft === 4.5)!.average).toBeNull();
  });

  it("reads an upcoming game at its latest reading, and leaves the curve empty after it", async () => {
    at("2026-10-01T12:00:00Z");
    const game = await createGame("AIK", "2026-10-09T12:00:00Z", {
      untilDays: 8
    });

    const result = await overview(game.id);

    expect(result!.sold).toBe(1600);
    expect(result!.lastDay).toBe(100);
    // Tracking began 6 days before the latest reading: no week to compare with
    expect(result!.lastWeek).toBeNull();
    expect(result!.curve.find((p) => p.daysLeft === 8)!.current).toBe(1600);
    expect(result!.curve.find((p) => p.daysLeft === 7)!.current).toBeNull();
    expect(result!.daily.find((d) => d.daysLeft === 9)!.current).toBe(100);
    expect(result!.daily.find((d) => d.daysLeft === 8)!.current).toBeNull();
  });

  it("reads a played game at kickoff", async () => {
    at("2026-11-01T12:00:00Z");
    const game = await createGame("Hammarby IF", "2026-10-09T12:00:00Z");

    const result = await overview(game.id);

    expect(result!.game.upcoming).toBe(false);
    expect(result!.refDaysLeft).toBe(0);
    expect(result!.sold).toBe(2375);
  });

  it("ignores a lone 0 in the middle of a sale", async () => {
    at("2026-11-01T12:00:00Z");
    const game = await createGame("GAIS", "2026-10-09T12:00:00Z", {
      sold: (d) => (d === 5 ? 0 : 1000 + (14 - d) * 100)
    });

    const result = await overview(game.id);

    expect(result!.curve.find((p) => p.daysLeft === 5)!.current).toBe(1875);
  });

  it("has no numbers for a game whose tickets were never sold here", async () => {
    at("2026-11-01T12:00:00Z");
    await createGame("IFK Göteborg", "2026-07-26T12:00:00Z");
    const game = await createGame("Accra Lions FC", "2026-07-27T11:00:00Z", {
      competition: null,
      sold: () => 0
    });

    const result = await overview(game.id);

    expect(result!.sold).toBeNull();
    expect(result!.updatedAt).toBeNull();
  });

  it("is null for a game that doesn't exist", async () => {
    expect(await overview("missing")).toBeNull();
  });
});
