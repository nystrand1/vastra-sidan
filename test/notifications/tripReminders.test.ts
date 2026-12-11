import { addHours } from "date-fns";
import { sv } from "date-fns/locale/sv";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { cronCaller, publicCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import {
  createEvent,
  createParticipant,
  createPushDevice,
  createUser,
  fillSeats
} from "../helpers/factories";
import { settlePushes } from "../helpers/push";
import { getPushRequests } from "../mocks/pushService";

const DAYTIME = new Date("2026-12-08T11:00:00Z"); // 12:00 in Stockholm

const at = (now: Date) => vi.useFakeTimers({ toFake: ["Date"], now });

const run = async () => {
  const result = await cronCaller().cron.sendTripNotifications();
  await settlePushes();
  return result;
};

const messages = (kind: "FEW_SEATS" | "CANCEL_REMINDER") =>
  prisma.pushMessage.findMany({ where: { kind }, orderBy: { createdAt: "asc" } });

afterEach(() => {
  vi.useRealTimers();
});

describe("few seats left", () => {
  it("warns once when 10 seats are left", async () => {
    at(DAYTIME);
    await createPushDevice();
    const event = await createEvent({
      departure: addHours(DAYTIME, 100),
      buses: [{ name: "Buss 1", seats: 20 }]
    });
    await fillSeats(event.id, event.buses[0]!.id, 10);

    expect(await run()).toEqual({ fewSeats: 1, cancelReminders: 0 });
    expect(await messages("FEW_SEATS")).toMatchObject([
      {
        body: "Bara 10 platser kvar!",
        onceKey: `few-seats:${event.id}:1`,
        eventId: event.id,
        url: `/bortaresor/${event.id}?utm_source=push&utm_campaign=few_seats`
      }
    ]);
    expect(getPushRequests()).toHaveLength(1);

    expect(await run()).toEqual({ fewSeats: 0, cancelReminders: 0 });
  });

  it("doesn't warn about a small trip before anyone has booked", async () => {
    at(DAYTIME);
    await createPushDevice();
    const event = await createEvent({
      departure: addHours(DAYTIME, 100),
      buses: [{ name: "Buss 1", seats: 8 }]
    });

    expect(await run()).toEqual({ fewSeats: 0, cancelReminders: 0 });

    await fillSeats(event.id, event.buses[0]!.id, 1);
    expect(await run()).toEqual({ fewSeats: 1, cancelReminders: 0 });
    expect(await messages("FEW_SEATS")).toMatchObject([{ body: "Bara 7 platser kvar!" }]);
  });

  it("stays quiet at 11 free seats and when the trip is full", async () => {
    at(DAYTIME);
    await createPushDevice();
    const eleven = await createEvent({
      departure: addHours(DAYTIME, 100),
      buses: [{ name: "Buss 1", seats: 20 }]
    });
    await fillSeats(eleven.id, eleven.buses[0]!.id, 9);
    const full = await createEvent({
      departure: addHours(DAYTIME, 100),
      buses: [{ name: "Buss 1", seats: 2 }]
    });
    await fillSeats(full.id, full.buses[0]!.id, 2);

    expect(await run()).toEqual({ fewSeats: 0, cancelReminders: 0 });
    expect(await messages("FEW_SEATS")).toEqual([]);
  });

  it("warns again after an extra bus fills up", async () => {
    at(DAYTIME);
    await createPushDevice();
    const event = await createEvent({
      departure: addHours(DAYTIME, 100),
      buses: [{ name: "Buss 1", seats: 20 }]
    });
    await fillSeats(event.id, event.buses[0]!.id, 10);
    await run();

    const extra = await prisma.bus.create({
      data: { id: `${event.id}-bus-2`, name: "Buss 2", seats: 12, eventId: event.id }
    });
    await fillSeats(event.id, extra.id, 12);

    expect(await run()).toEqual({ fewSeats: 1, cancelReminders: 0 });
    expect((await messages("FEW_SEATS")).map((m) => m.onceKey)).toEqual([
      `few-seats:${event.id}:1`,
      `few-seats:${event.id}:2`
    ]);
  });
});

describe("the cancellation reminder", () => {
  const signedInDevice = async () => {
    const { user } = await createUser({ email: "resenar@test.se" });
    return createPushDevice({ userId: user.id });
  };

  const bookTraveller = async (eventId: string, busId: string) => {
    const participant = await createParticipant({ eventId, busId });
    await prisma.participant.update({
      where: { id: participant.id },
      data: { email: "resenar@test.se" }
    });
  };

  it("reminds travellers 36–48 h before a refundable trip", async () => {
    at(DAYTIME);
    const departure = addHours(DAYTIME, 40);
    const event = await createEvent({ departure });
    const device = await signedInDevice();
    await bookTraveller(event.id, event.buses[0]!.id);
    await createPushDevice(); // not a traveller

    expect(await run()).toEqual({ fewSeats: 0, cancelReminders: 1 });

    const [message] = await messages("CANCEL_REMINDER");
    expect(message).toMatchObject({
      eventId: event.id,
      url: "/mina-bussresor?utm_source=push&utm_campaign=cancel_reminder"
    });
    expect(message!.body).toContain(
      formatSwedishTime(addHours(departure, -36), "EEEE d MMMM 'kl.' HH:mm", {
        locale: sv
      })
    );
    const requests = getPushRequests();
    expect(requests.map((r) => r.endpoint)).toEqual([device.endpoint]);
    expect(Math.abs(requests[0]!.ttl - 4 * 3600)).toBeLessThanOrEqual(60);
  });

  it("no reminder for a non-refundable trip, nor at 49 h or 35 h", async () => {
    at(DAYTIME);
    await signedInDevice();
    for (const [hours, refundable] of [
      [40, false],
      [49, true],
      [35, true]
    ] as const) {
      const event = await createEvent({
        departure: addHours(DAYTIME, hours),
        refundable
      });
      await bookTraveller(event.id, event.buses[0]!.id);
    }

    expect(await run()).toEqual({ fewSeats: 0, cancelReminders: 0 });
    expect(await messages("CANCEL_REMINDER")).toEqual([]);
  });

  it("waits for the morning", async () => {
    const departure = new Date("2026-12-10T20:00:00Z");
    const event = await createEvent({ departure });
    await signedInDevice();
    await bookTraveller(event.id, event.buses[0]!.id);

    at(new Date("2026-12-08T21:30:00Z")); // 22:30 in Stockholm
    expect(await run()).toEqual({ fewSeats: 0, cancelReminders: 0 });
    expect(await messages("CANCEL_REMINDER")).toEqual([]);

    at(new Date("2026-12-09T07:05:00Z")); // 08:05
    expect(await run()).toEqual({ fewSeats: 0, cancelReminders: 1 });
  });
});

describe("authorisation", () => {
  it("only the cron key can run it", async () => {
    await expect(publicCaller().cron.sendTripNotifications()).rejects.toMatchObject({
      code: "UNAUTHORIZED"
    });
  });
});

describe("cancelled trips and buses", () => {
  it("sends no few-seats warning or reminder for a cancelled trip", async () => {
    at(DAYTIME);
    await createPushDevice();
    const event = await createEvent({
      departure: addHours(DAYTIME, 40),
      buses: [{ name: "Buss 1", seats: 20 }]
    });
    await fillSeats(event.id, event.buses[0]!.id, 10);
    await prisma.vastraEvent.update({ where: { id: event.id }, data: { cancelledAt: DAYTIME } });

    expect(await run()).toEqual({ fewSeats: 0, cancelReminders: 0 });
  });

  it("doesn't count a cancelled bus's seats as free", async () => {
    at(DAYTIME);
    await createPushDevice();
    const event = await createEvent({
      departure: addHours(DAYTIME, 100),
      buses: [
        { name: "Buss 1", seats: 50 },
        { name: "Buss 2", seats: 20 }
      ]
    });
    await fillSeats(event.id, event.buses[1]!.id, 10);
    await prisma.bus.update({ where: { id: event.buses[0]!.id }, data: { cancelledAt: DAYTIME } });

    expect(await run()).toEqual({ fewSeats: 1, cancelReminders: 0 });
    expect(await messages("FEW_SEATS")).toMatchObject([{ body: "Bara 10 platser kvar!" }]);
  });
});
