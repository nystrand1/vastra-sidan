import { captureMessage } from "@sentry/nextjs";
import { addDays, addHours } from "date-fns";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { linkEventsToMatches, syncSiriusMatches, upsertSiriusMatches } from "~/server/utils/rewind/syncMatches";
import { teamKey } from "~/server/utils/rewind/teams";
import { cronCaller, publicCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createEvent, createSiriusMatch } from "../helpers/factories";
import { PROFIXIO_TEAM_URL, profixioTeamPage, readFixture } from "../mocks/profixio";
import { server } from "../mocks/server";
import { footballRound, tsdbEvent } from "../mocks/theSportsDb";

const departure = new Date("2026-12-26T08:00:00Z");
const eventById = (id: string) => prisma.vastraEvent.findUniqueOrThrow({ where: { id } });

afterEach(() => {
  vi.useRealTimers();
});

describe("linking trips to matches", () => {
  it("links a trip to the match against its opponent within 36 hours of departure", async () => {
    const event = await createEvent({ name: "Hammarby - 26 december", departure });
    const match = await createSiriusMatch({
      sport: "BANDY",
      opponent: teamKey("Hammarby IF"),
      kickoff: new Date("2026-12-26T12:15:00Z")
    });

    await linkEventsToMatches(prisma);

    expect(await eventById(event.id)).toMatchObject({ siriusMatchId: match.id, sport: "BANDY" });
  });

  it("does not link a match more than 36 hours after departure, or before it", async () => {
    const late = await createEvent({ name: "Hammarby - 26 december", departure });
    const early = await createEvent({ name: "Hammarby - 26 december", departure: addDays(departure, 3) });
    await createSiriusMatch({ opponent: teamKey("Hammarby"), kickoff: addHours(departure, 37) });

    await linkEventsToMatches(prisma);

    expect(await eventById(late.id)).toMatchObject({ siriusMatchId: null, sport: null });
    expect(await eventById(early.id)).toMatchObject({ siriusMatchId: null, sport: null });
  });

  it("links when the WordPress name and the source spell the opponent differently", async () => {
    const event = await createEvent({ name: "IFK Göteborg - 29 november", departure });
    const match = await createSiriusMatch({ opponent: teamKey("IFK Gothenburg"), kickoff: addHours(departure, 6) });

    await linkEventsToMatches(prisma);

    expect((await eventById(event.id)).siriusMatchId).toBe(match.id);
  });

  it("does not link a match against another opponent the same day", async () => {
    const event = await createEvent({ name: "Hammarby - 26 december", departure });
    await createSiriusMatch({ opponent: teamKey("Kalmar"), kickoff: addHours(departure, 6) });

    await linkEventsToMatches(prisma);

    expect((await eventById(event.id)).siriusMatchId).toBeNull();
  });

  it("does not link an away trip to a Sirius home match", async () => {
    const event = await createEvent({ name: "Hammarby - 26 december", departure });
    await createSiriusMatch({ opponent: teamKey("Hammarby"), siriusHome: true, kickoff: addHours(departure, 4) });

    await linkEventsToMatches(prisma);

    expect(await eventById(event.id)).toMatchObject({ siriusMatchId: null, sport: null });
  });

  it("never changes a manually linked trip", async () => {
    const event = await createEvent({ name: "Hammarby - 26 december", departure });
    await createSiriusMatch({ opponent: teamKey("Hammarby"), kickoff: addHours(departure, 4) });
    await prisma.vastraEvent.update({
      where: { id: event.id },
      data: { matchLinkedManually: true, sport: "FOTBOLL", siriusMatchId: null }
    });

    await linkEventsToMatches(prisma);

    expect(await eventById(event.id)).toMatchObject({ siriusMatchId: null, sport: "FOTBOLL" });
  });

  it("updates a rescheduled match and unlinks a trip it no longer fits", async () => {
    const event = await createEvent({ name: "Hammarby - 26 december", departure });
    const match = await createSiriusMatch({ opponent: teamKey("Hammarby"), kickoff: addHours(departure, 4) });
    await linkEventsToMatches(prisma);
    const { id: _id, createdAt: _c, updatedAt: _u, ...stored } = match;

    await upsertSiriusMatches(prisma, [{ ...stored, kickoff: addDays(departure, 3) }]);
    const result = await linkEventsToMatches(prisma);

    expect(await prisma.siriusMatch.count()).toBe(1);
    expect((await prisma.siriusMatch.findFirstOrThrow()).kickoff).toEqual(addDays(departure, 3));
    expect(await eventById(event.id)).toMatchObject({ siriusMatchId: null, sport: null });
    expect(result.unlinked).toBe(1);
  });
});

describe("syncing matches", () => {
  const syncOptions = { seasons: { football: ["2026"], bandy: ["2025/26"] } };

  it("stores matches from both sources", async () => {
    footballRound("4347", "2026", 1, [tsdbEvent({ idEvent: "f1" })]);
    profixioTeamPage("17893", "1447886", readFixture("profixio-team.html"));

    const result = await syncSiriusMatches(prisma, syncOptions);

    expect(result).toMatchObject({ football: 1, bandy: 3 });
    expect(await prisma.siriusMatch.count()).toBe(4);
  });

  it("keeps stored matches and reports to Sentry when a source fails", async () => {
    await createSiriusMatch({ source: "PROFIXIO", sport: "BANDY", externalId: "kept" });
    footballRound("4347", "2026", 1, [tsdbEvent({ idEvent: "f1" })]);
    server.use(http.get(PROFIXIO_TEAM_URL, () => HttpResponse.text("<html></html>")));

    const result = await syncSiriusMatches(prisma, syncOptions);

    expect(result).toMatchObject({ football: 1, bandy: "failed" });
    expect(await prisma.siriusMatch.findFirst({ where: { externalId: "kept" } })).not.toBeNull();
    expect(await prisma.siriusMatch.findFirst({ where: { externalId: "f1" } })).not.toBeNull();
    expect(vi.mocked(captureMessage)).toHaveBeenCalledTimes(1);
  });

  it("is run by the cron job and refuses callers without the cron key", async () => {
    await expect(publicCaller().cron.syncSiriusMatches()).rejects.toThrow();

    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-05T12:00:00Z") });
    footballRound("4347", "2026", 30, [tsdbEvent({ idEvent: "f30" })]);
    for (const [league, team] of [["17893", "1447886"], ["28500", "1584303"], ["28559", "1606518"]] as const) {
      profixioTeamPage(league, team, readFixture("profixio-team.html"));
    }

    const result = await cronCaller().cron.syncSiriusMatches();

    expect(result).toMatchObject({ football: 1, bandy: 9 });
    expect(await prisma.siriusMatch.findFirst({ where: { externalId: "f30" } })).not.toBeNull();
  });
});
