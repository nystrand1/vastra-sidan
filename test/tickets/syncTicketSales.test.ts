import { captureMessage } from "@sentry/nextjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cronCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { server } from "../mocks/server";
import {
  homepageWithoutWidget,
  siriusGame,
  siriusHandlers,
  stockholmKickoff,
  type SiriusGameJson
} from "../mocks/siriusfotboll";

const at = (iso: string) =>
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });

const sync = async (
  nextHome: SiriusGameJson,
  next: SiriusGameJson | null = nextHome
) => {
  const sirius = siriusHandlers({ matchinfo: { next, nextHome } });
  server.use(...sirius.handlers);
  const result = await cronCaller().cron.syncTicketSales();
  return { result, requests: sirius.requests };
};

const games = () =>
  prisma.fotballGame.findMany({
    include: { ticketSalesRecords: true },
    orderBy: { date: "asc" }
  });

afterEach(() => {
  vi.useRealTimers();
});

describe("syncing ticket sales from siriusfotboll.se", () => {
  it("creates the next home game at its UTC kickoff, with the number sold", async () => {
    at("2027-04-01T10:00:00Z");

    await sync(
      siriusGame({
        tickets: { availible: 1200, link: "https://siriusfotboll.ebiljett.nu/" }
      })
    );

    const [game, ...rest] = await games();
    expect(rest).toEqual([]);
    // 15:00 in Uppsala is 13:00 UTC in April (CEST)
    expect(game).toMatchObject({
      homeTeam: "IK Sirius",
      awayTeam: "AIK",
      location: "Studenternas IP",
      date: new Date("2027-04-12T13:00:00Z")
    });
    expect(game!.ticketSalesRecords.map((r) => r.ticketsSold)).toEqual([1200]);
  });

  it("adds a record to the same game on every run, unchanged numbers too", async () => {
    at("2027-04-01T10:00:00Z");

    await sync(siriusGame({ tickets: { availible: 1200, link: "" } }));
    await sync(siriusGame({ tickets: { availible: 1200, link: "" } }));
    await sync(siriusGame({ tickets: { availible: 1350, link: "" } }));

    const [game, ...rest] = await games();
    expect(rest).toEqual([]);
    expect(game!.ticketSalesRecords.map((r) => r.ticketsSold).sort()).toEqual([
      1200, 1200, 1350
    ]);
  });

  it("does not send our WordPress API key to Sirius", async () => {
    at("2027-04-01T10:00:00Z");

    const { requests } = await sync(siriusGame());

    expect(requests).toEqual([{ security: "7af6512844", authorization: null }]);
  });

  it("keeps one game when Sirius moves the kickoff, and moves its date", async () => {
    at("2027-04-01T10:00:00Z");
    await sync(siriusGame({ start: stockholmKickoff("2027-04-12T15:00") }));

    await sync(siriusGame({ start: stockholmKickoff("2027-04-13T19:00") }));

    const [game, ...rest] = await games();
    expect(rest).toEqual([]);
    expect(game!.date).toEqual(new Date("2027-04-13T17:00:00Z"));
    expect(game!.ticketSalesRecords).toHaveLength(2);
  });

  it("keeps one game when a match is postponed on the day, after the old kickoff", async () => {
    at("2027-04-12T10:00:00Z");
    await sync(siriusGame({ start: stockholmKickoff("2027-04-12T15:00") }));

    at("2027-04-12T16:00:00Z");
    await sync(siriusGame({ start: stockholmKickoff("2027-04-20T19:00") }));

    expect(await games()).toHaveLength(1);
  });

  it("starts a new game for a new fixture against an opponent already played", async () => {
    at("2026-08-01T10:00:00Z");
    await sync(siriusGame({ start: stockholmKickoff("2026-08-09T15:00") }));

    at("2027-04-01T10:00:00Z");
    await sync(siriusGame({ start: stockholmKickoff("2027-04-12T15:00") }));

    expect((await games()).map((g) => g.date)).toEqual([
      new Date("2026-08-09T13:00:00Z"),
      new Date("2027-04-12T13:00:00Z")
    ]);
  });

  it("records nothing once the match has kicked off", async () => {
    at("2027-04-01T10:00:00Z");
    await sync(siriusGame());

    at("2027-04-12T13:30:00Z");
    await sync(siriusGame({ tickets: { availible: 9000, link: "" } }));

    const [game] = await games();
    expect(game!.ticketSalesRecords.map((r) => r.ticketsSold)).toEqual([1200]);
  });

  it("records the next home game when the next match is away", async () => {
    at("2027-04-01T10:00:00Z");
    const away = siriusGame({
      home: { name: "Hammarby", logo: "", score: "" },
      away: { name: "IK Sirius", logo: "", score: "" }
    });

    await sync(siriusGame(), away);

    expect(await games()).toHaveLength(1);
  });

  it("records the next home game when Sirius leaves out the next match", async () => {
    at("2027-04-01T10:00:00Z");

    await sync(siriusGame(), null);

    expect(await games()).toHaveLength(1);
  });

  it("does nothing, and reports nothing, off-season when Sirius shows no match widget", async () => {
    const sirius = siriusHandlers({
      homepage: homepageWithoutWidget,
      matchinfo: {}
    });
    server.use(...sirius.handlers);

    await cronCaller().cron.syncTicketSales();

    expect(sirius.requests).toEqual([]);
    expect(await games()).toEqual([]);
    expect(vi.mocked(captureMessage)).not.toHaveBeenCalled();
  });

  it("reports to Sentry, and writes nothing, when Sirius refuses the request", async () => {
    const sirius = siriusHandlers({ matchinfo: "no access" });
    server.use(...sirius.handlers);

    await cronCaller().cron.syncTicketSales();

    expect(await games()).toEqual([]);
    expect(vi.mocked(captureMessage)).toHaveBeenCalledTimes(1);
  });

  it("does nothing when Sirius has no next home game", async () => {
    const sirius = siriusHandlers({
      matchinfo: { next: null, nextHome: null }
    });
    server.use(...sirius.handlers);

    await cronCaller().cron.syncTicketSales();

    expect(await games()).toEqual([]);
  });
});
