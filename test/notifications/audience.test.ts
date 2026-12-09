import { describe, expect, it } from "vitest";
import { StripeRefundStatus } from "~/generated/prisma/client";
import { resolveRecipients } from "~/server/utils/push/audience";
import { prisma } from "../helpers/db";
import {
  createEvent,
  createParticipant,
  createPushDevice,
  createUser
} from "../helpers/factories";

const setup = async (buses = 1) => {
  const event = await createEvent({
    buses: Array.from({ length: buses }, (_, i) => ({
      name: `Buss ${i + 1}`,
      seats: 10
    }))
  });
  return { event, busIds: event.buses.map((b) => b.id) };
};

const bookedBy = async (
  eventId: string,
  busId: string,
  email: string,
  payment: "paid" | "pending" = "paid"
) => {
  const participant = await createParticipant({ eventId, busId, payment });
  return prisma.participant.update({
    where: { id: participant.id },
    data: { email }
  });
};

const paidBy = (participantId: string, payerEmail: string) =>
  prisma.stripePayment.updateMany({
    where: { participants: { some: { id: participantId } } },
    data: { payerEmail }
  });

/** A user with a signed-in device. */
const userWithDevice = async (
  email: string,
  topics: { myTrips?: boolean } = {}
) => {
  const { user } = await createUser({ email });
  const device = await createPushDevice({ userId: user.id, topics });
  return device;
};

const tripIds = async (eventId: string, busId?: string) =>
  (await resolveRecipients(prisma, { type: "trip", eventId, busId }))
    .map((d) => d.id)
    .sort();

describe("the travellers on a trip", () => {
  it("reaches the traveller and the person who paid for them", async () => {
    const { event, busIds } = await setup();
    const traveller = await userWithDevice("resenar@test.se");
    const payer = await userWithDevice("betalare@test.se");
    await userWithDevice("annan@test.se");
    const seat = await bookedBy(event.id, busIds[0]!, "resenar@test.se");
    await paidBy(seat.id, "betalare@test.se");

    expect(await tripIds(event.id)).toEqual([traveller.id, payer.id].sort());
  });

  it("after a transfer, reaches the new holder and not the payer", async () => {
    const { event, busIds } = await setup();
    const payer = await userWithDevice("a@test.se");
    const newHolder = await userWithDevice("b@test.se");
    const seat = await bookedBy(event.id, busIds[0]!, "a@test.se");
    await paidBy(seat.id, "a@test.se");
    await prisma.participantTransfer.create({
      data: {
        participantId: seat.id,
        previousToken: "old-token",
        fromName: "A",
        fromEmail: "a@test.se",
        fromPhone: "0700000000",
        toName: "B",
        toEmail: "b@test.se",
        toPhone: "0700000001"
      }
    });
    await prisma.participant.update({
      where: { id: seat.id },
      data: { email: "b@test.se" }
    });

    expect(await tripIds(event.id)).toEqual([newHolder.id]);
    expect(await tripIds(event.id)).not.toContain(payer.id);
  });

  it("leaves out cancelled, refunded and unpaid seats", async () => {
    const { event, busIds } = await setup();
    await userWithDevice("avbokad@test.se");
    await userWithDevice("aterbetald@test.se");
    await userWithDevice("obetald@test.se");
    await userWithDevice("vantar@test.se");
    const cancelled = await bookedBy(event.id, busIds[0]!, "avbokad@test.se");
    await prisma.participant.update({
      where: { id: cancelled.id },
      data: { cancellationDate: new Date() }
    });
    const refunded = await bookedBy(event.id, busIds[0]!, "aterbetald@test.se");
    const [payment] = await prisma.stripePayment.findMany({
      where: { participants: { some: { id: refunded.id } } }
    });
    await prisma.stripeRefund.create({
      data: {
        stripeRefundId: "re_seed",
        amount: 40000,
        status: StripeRefundStatus.REFUNDED,
        participantId: refunded.id,
        originalPaymentId: payment!.id
      }
    });
    await bookedBy(event.id, busIds[0]!, "obetald@test.se", "pending");
    const pending = await bookedBy(event.id, busIds[0]!, "vantar@test.se");
    const [pendingPayment] = await prisma.stripePayment.findMany({
      where: { participants: { some: { id: pending.id } } }
    });
    await prisma.stripeRefund.create({
      data: {
        stripeRefundId: "re_pending",
        amount: 40000,
        status: StripeRefundStatus.CREATED,
        participantId: pending.id,
        originalPaymentId: pendingPayment!.id
      }
    });

    expect(await tripIds(event.id)).toEqual([]);
  });

  it("only the chosen bus", async () => {
    const { event, busIds } = await setup(2);
    const first = await userWithDevice("ett@test.se");
    await userWithDevice("tva@test.se");
    await bookedBy(event.id, busIds[0]!, "ett@test.se");
    await bookedBy(event.id, busIds[1]!, "tva@test.se");

    expect(await tripIds(event.id, busIds[0])).toEqual([first.id]);
    expect(await tripIds(event.id)).toHaveLength(2);
  });

  it("leaves out devices with Mina resor off and devices nobody is signed in on", async () => {
    const { event, busIds } = await setup();
    await userWithDevice("av@test.se", { myTrips: false });
    await createPushDevice({ userId: null });
    const on = await userWithDevice("pa@test.se");
    await bookedBy(event.id, busIds[0]!, "av@test.se");
    await bookedBy(event.id, busIds[0]!, "pa@test.se");

    expect(await tripIds(event.id)).toEqual([on.id]);
  });

  it("sends once to a device whose user holds two seats", async () => {
    const { event, busIds } = await setup();
    const device = await userWithDevice("tva-platser@test.se");
    await bookedBy(event.id, busIds[0]!, "tva-platser@test.se");
    const second = await bookedBy(event.id, busIds[0]!, "annan@test.se");
    await paidBy(second.id, "tva-platser@test.se");

    expect(await tripIds(event.id)).toEqual([device.id]);
  });

  it("matches emails whatever their case", async () => {
    const { event, busIds } = await setup();
    const device = await userWithDevice("anna@test.se");
    await bookedBy(event.id, busIds[0]!, "Anna@Test.se");

    expect(await tripIds(event.id)).toEqual([device.id]);
  });
});
