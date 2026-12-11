import { StripeRefundStatus } from "~/generated/prisma/client";
import { describe, expect, it } from "vitest";
import { adminCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createEvent, createParticipant } from "../helpers/factories";

const bus = (event: { id: string }, i: number) => `${event.id}-bus-${i}`;

describe("admin: trip queries", () => {
  it("lists trips with their state, sport, seats taken and paid passenger count", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 10", seats: 49 },
        { name: "Buss 2", seats: 49 }
      ]
    });
    await prisma.vastraEvent.update({ where: { id: event.id }, data: { sport: "BANDY" } });
    const buss10 = bus(event, 1);
    const buss2 = bus(event, 2);
    await createParticipant({ eventId: event.id, busId: buss2 });
    await createParticipant({ eventId: event.id, busId: buss2 });
    await createParticipant({ eventId: event.id, busId: buss2, payment: "pending" });
    await createParticipant({ eventId: event.id, busId: buss10 });
    const refunded = await createParticipant({ eventId: event.id, busId: buss10 });
    const payment = await prisma.stripePayment.findFirstOrThrow({
      where: { participants: { some: { id: refunded.id } } }
    });
    await prisma.stripeRefund.create({
      data: {
        stripeRefundId: `re_${refunded.id}`,
        amount: 40000,
        status: StripeRefundStatus.REFUNDED,
        participantId: refunded.id,
        originalPaymentId: payment.id
      }
    });
    const inactive = await createEvent({ active: false });

    const rows = await adminCaller().admin.getEvents();

    const row = rows.find((r) => r.id === event.id);
    expect(row).toMatchObject({
      active: true,
      sport: "BANDY",
      passengerCount: 3,
      buses: [
        { name: "Buss 2", seats: 49, passengers: 3 },
        { name: "Buss 10", seats: 49, passengers: 1 }
      ]
    });
    expect(rows.find((r) => r.id === inactive.id)).toMatchObject({ active: false, sport: null });
  });

  it("returns a trip with its state, sport and buses in natural order", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 10", seats: 49 },
        { name: "Buss 2", seats: 49 }
      ]
    });
    await createParticipant({ eventId: event.id, busId: bus(event, 1) });
    await createParticipant({ eventId: event.id, busId: bus(event, 2) });

    const result = await adminCaller().admin.getEvent({ id: event.id });

    expect(result).toMatchObject({ active: true, sport: null });
    expect(result.buses.map((b) => b.name)).toEqual(["Buss 2", "Buss 10"]);
    expect(result.participants.map((p) => p.bus)).toEqual(["Buss 2", "Buss 10"]);
  });

  it("returns a passenger's trip buses in natural order", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 10", seats: 49 },
        { name: "Buss 2", seats: 49 }
      ]
    });
    const passenger = await createParticipant({ eventId: event.id, busId: bus(event, 1) });

    const result = await adminCaller().admin.getEventParticipantById({ id: passenger.id });

    expect(result.event.buses.map((b) => b.name)).toEqual(["Buss 2", "Buss 10"]);
  });

  it("marks a cancelled bus, and a cancelled trip with its reason", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 1", seats: 49 },
        { name: "Buss 2", seats: 49 }
      ]
    });
    await adminCaller().admin.cancelBus({ busId: bus(event, 1) });

    expect(await adminCaller().admin.getEvent({ id: event.id })).toMatchObject({
      cancelled: false,
      cancelReason: null,
      buses: [
        { name: "Buss 1", cancelled: true },
        { name: "Buss 2", cancelled: false }
      ]
    });

    await adminCaller().admin.cancelEvent({ eventId: event.id, reason: "Matchen är flyttad" });

    const row = (await adminCaller().admin.getEvents()).find((r) => r.id === event.id);
    expect(row).toMatchObject({
      cancelled: true,
      cancelReason: "Matchen är flyttad",
      buses: [{ cancelled: true }, { cancelled: true }]
    });
    expect(await adminCaller().admin.getEvent({ id: event.id })).toMatchObject({
      cancelled: true,
      cancelReason: "Matchen är flyttad"
    });
  });

  it("marks a passenger's cancelled bus", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 1", seats: 49 },
        { name: "Buss 2", seats: 49 }
      ]
    });
    const passenger = await createParticipant({ eventId: event.id, busId: bus(event, 2) });
    await prisma.bus.update({ where: { id: bus(event, 1) }, data: { cancelledAt: new Date() } });

    const result = await adminCaller().admin.getEventParticipantById({ id: passenger.id });

    expect(result.event.buses).toMatchObject([
      { name: "Buss 1", cancelled: true },
      { name: "Buss 2", cancelled: false }
    ]);
  });
});
