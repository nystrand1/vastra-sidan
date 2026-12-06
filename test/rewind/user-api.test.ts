import { afterEach, describe, expect, it, vi } from "vitest";
import { REWINDS, isRewindOpen } from "~/server/utils/rewind/config";
import { adminCaller, publicCaller, userCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createEvent, createSiriusMatch } from "../helpers/factories";

const at = (iso: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });

afterEach(() => {
  vi.useRealTimers();
});

describe("rewinds for signed-in users", () => {
  it("opens football 2026 on 1 December and bandy 2025/26 after the final", () => {
    expect(REWINDS).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sport: "FOOTBALL", period: "2026" }),
        expect.objectContaining({ sport: "BANDY", period: "2025-26" })
      ])
    );
    const football = { sport: "FOOTBALL" as const, period: "2026" };
    expect(isRewindOpen(football, new Date("2026-11-30T12:00:00+01:00"), false)).toBe(false);
    expect(isRewindOpen(football, new Date("2026-12-01T00:00:00+01:00"), false)).toBe(true);
    expect(isRewindOpen(football, new Date("2026-11-30T12:00:00+01:00"), true)).toBe(true);
    expect(isRewindOpen({ sport: "FOOTBALL", period: "2019" }, new Date(), true)).toBe(false);
  });

  it("lists only open rewinds to users and every configured one to admins", async () => {
    at("2026-11-15T12:00:00Z");

    expect(await userCaller().user.getAvailableRewinds()).toEqual([
      { sport: "BANDY", period: "2025-26", label: "Säsongen 2025/26" }
    ]);
    expect(await adminCaller().user.getAvailableRewinds()).toEqual([
      { sport: "FOOTBALL", period: "2026", label: "2026" },
      { sport: "BANDY", period: "2025-26", label: "Säsongen 2025/26" }
    ]);
  });

  it("refuses a rewind that hasn't opened or isn't configured", async () => {
    at("2026-11-15T12:00:00Z");

    await expect(userCaller().user.getRewind({ sport: "FOOTBALL", period: "2026" })).rejects.toThrow(/NOT_FOUND|hittades inte/i);
    await expect(userCaller().user.getRewind({ sport: "FOOTBALL", period: "2019" })).rejects.toThrow(/NOT_FOUND|hittades inte/i);
    await expect(adminCaller().user.getRewind({ sport: "FOOTBALL", period: "2026" })).resolves.toMatchObject({ trips: 0 });
  });

  it("refuses signed-out visitors", async () => {
    await expect(publicCaller().user.getRewind({ sport: "FOOTBALL", period: "2026" })).rejects.toThrow();
    await expect(publicCaller().user.getAvailableRewinds()).rejects.toThrow();
  });

  it("returns the signed-in user's own rewind", async () => {
    const event = await createEvent({ name: "Kalmar - 8 november", departure: new Date("2026-11-08T08:00:00Z") });
    const match = await createSiriusMatch({ kickoff: new Date("2026-11-08T14:00:00Z") });
    await prisma.vastraEvent.update({ where: { id: event.id }, data: { siriusMatchId: match.id, sport: "FOOTBALL" } });
    const participant = await prisma.participant.create({
      data: { name: "Me", email: "me@x.se", phone: "070", eventId: event.id, busId: event.buses[0]!.id }
    });
    await prisma.stripePayment.create({
      data: { stripePaymentId: "pi_me", amount: 1, status: "SUCCEEDED", participants: { connect: { id: participant.id } } }
    });
    at("2026-12-05T12:00:00Z");

    expect(await userCaller({ email: "me@x.se" }).user.getRewind({ sport: "FOOTBALL", period: "2026" })).toMatchObject({
      trips: 1,
      km: 958
    });
    expect((await userCaller({ email: "other@x.se" }).user.getRewind({ sport: "FOOTBALL", period: "2026" })).trips).toBe(0);
  });
});
