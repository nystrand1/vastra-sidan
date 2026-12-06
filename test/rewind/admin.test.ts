import { addDays, addHours, subDays } from "date-fns";
import { describe, expect, it } from "vitest";
import { linkEventsToMatches } from "~/server/utils/rewind/syncMatches";
import { suggestSport } from "~/server/utils/rewind/suggestSport";
import { adminCaller, userCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createEvent, createSiriusMatch } from "../helpers/factories";

const departure = subDays(new Date(), 20);
const eventById = (id: string) => prisma.vastraEvent.findUniqueOrThrow({ where: { id } });

describe("admin: trips for the rewind", () => {
  it("suggests a sport from keywords, then the month", () => {
    expect(suggestSport({ name: "Bandy: Edsbyn", description: "", date: new Date("2026-07-01") })).toBe("BANDY");
    expect(suggestSport({ name: "Edsbyn", description: "Fotbollsresa", date: new Date("2026-01-10") })).toBe("FOOTBALL");
    expect(suggestSport({ name: "Edsbyn", description: "", date: new Date("2026-01-10") })).toBe("BANDY");
    expect(suggestSport({ name: "Kalmar", description: "", date: new Date("2026-05-10") })).toBe("FOOTBALL");
    expect(suggestSport({ name: "Kalmar", description: "", date: new Date("2026-11-20") })).toBe("BANDY");
  });

  it("lists past trips with their match, suggestion and missing distance", async () => {
    const linked = await createEvent({ name: "Kalmar - 1 maj", departure });
    const match = await createSiriusMatch({ homeTeam: "Kalmar", kickoff: addHours(departure, 5) });
    const unmatched = await createEvent({ name: "Malmö FF - 2 maj", departure: subDays(departure, 1) });
    const farAway = await createEvent({ name: "Okänt FK - 3 maj", departure: subDays(departure, 2) });
    await prisma.vastraEvent.update({ where: { id: farAway.id }, data: { sport: "FOOTBALL", matchLinkedManually: true } });
    await createEvent({ name: "Kommande - 1 jan", departure: addDays(new Date(), 5) });
    await linkEventsToMatches(prisma);

    const rows = await adminCaller().admin.getRewindTrips();

    expect(rows.map((r) => r.eventId)).toEqual([linked.id, unmatched.id, farAway.id]);
    expect(rows[0]).toMatchObject({ sport: "FOOTBALL", manual: false, suggestedSport: null, missingDistance: false, match: { id: match.id, siriusGoals: 2, opponentGoals: 1 } });
    expect(rows[1]).toMatchObject({ sport: null, match: null, suggestedSport: expect.any(String), missingDistance: false });
    expect(rows[2]).toMatchObject({ sport: "FOOTBALL", manual: true, match: null, missingDistance: true });
  });

  it("offers matches within three days of departure to pick from", async () => {
    const event = await createEvent({ name: "Europa - 1 aug", departure });
    const near = await createSiriusMatch({ kickoff: addDays(departure, 2) });
    await createSiriusMatch({ kickoff: addDays(departure, 4) });

    const candidates = await adminCaller().admin.getSiriusMatchCandidates({ eventId: event.id });

    expect(candidates.map((m) => m.id)).toEqual([near.id]);
  });

  it("does not offer a match the source no longer lists", async () => {
    const event = await createEvent({ name: "Europa - 1 aug", departure });
    const gone = await createSiriusMatch({ kickoff: addDays(departure, 1) });
    await prisma.siriusMatch.update({ where: { id: gone.id }, data: { missingFromSourceSince: new Date() } });

    expect(await adminCaller().admin.getSiriusMatchCandidates({ eventId: event.id })).toEqual([]);
  });

  it("links a match by hand and keeps it through the next sync", async () => {
    const event = await createEvent({ name: "Fel namn - 1 maj", departure });
    const match = await createSiriusMatch({ sport: "BANDY", kickoff: addHours(departure, 5) });

    await adminCaller().admin.linkTrip({ eventId: event.id, siriusMatchId: match.id, sport: null });
    await linkEventsToMatches(prisma);

    expect(await eventById(event.id)).toMatchObject({ siriusMatchId: match.id, sport: "BANDY", matchLinkedManually: true });
  });

  it("sets only the sport for a trip with no match", async () => {
    const event = await createEvent({ name: "Europa - 1 aug", departure });

    await adminCaller().admin.linkTrip({ eventId: event.id, siriusMatchId: null, sport: "FOOTBALL" });

    expect(await eventById(event.id)).toMatchObject({ siriusMatchId: null, sport: "FOOTBALL", matchLinkedManually: true });
  });

  it("returns a trip to automatic linking when both are cleared", async () => {
    const event = await createEvent({ name: "Kalmar - 1 maj", departure });
    const match = await createSiriusMatch({ homeTeam: "Kalmar", kickoff: addHours(departure, 5) });
    await adminCaller().admin.linkTrip({ eventId: event.id, siriusMatchId: null, sport: "BANDY" });

    await adminCaller().admin.linkTrip({ eventId: event.id, siriusMatchId: null, sport: null });

    expect(await eventById(event.id)).toMatchObject({ siriusMatchId: match.id, sport: "FOOTBALL", matchLinkedManually: false });
  });

  it("is admin-only", async () => {
    await expect(userCaller().admin.getRewindTrips()).rejects.toThrow();
    await expect(userCaller().admin.linkTrip({ eventId: "x", siriusMatchId: null, sport: null })).rejects.toThrow();
  });
});
