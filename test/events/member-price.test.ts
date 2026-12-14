import { describe, expect, it } from "vitest";
import { type z } from "zod";
import { type participantSchema } from "~/utils/zodSchemas";
import { adminCaller, publicCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import {
  createCurrentMember,
  createEvent,
  createExpiredSeason,
  createMemberWith,
  participantInput
} from "../helpers/factories";
import { book, bookAndPay, expireSeatHolds } from "../helpers/flows";
import { fakeStripe } from "../mocks/stripe";

type ParticipantInput = z.infer<typeof participantSchema>;

/** Books unpaid and returns what the booking priced, passenger by passenger in booking order. */
const priced = async (eventId: string, participants: ParticipantInput[]) => {
  const { clientSecret, total } = await publicCaller().eventPayment.requestTripPayment({
    eventId,
    participants
  });
  const paymentIntent = fakeStripe.paymentIntentByClientSecret(clientSecret);
  const booked = await prisma.participant.findMany({
    where: { stripePayments: { some: { stripePaymentId: paymentIntent.id } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  });
  return {
    total,
    stripeAmount: paymentIntent.amount,
    payAmounts: booked.map((p) => p.payAmount),
    members: booked.map((p) => p.member)
  };
};

const payAmountOf = async (eventId: string, email: string) =>
  (
    await prisma.participant.findFirstOrThrow({
      where: { eventId, email },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }]
    })
  ).payAmount;

describe("member price", () => {
  it("prices a member's seat from their membership", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const member = await createCurrentMember();

    const booking = await priced(event.id, [
      participantInput(busId, { email: member.email }),
      participantInput(busId)
    ]);

    expect(booking).toEqual({ total: 700, stripeAmount: 70000, payAmounts: [300, 400], members: [true, false] });
  });

  it("ignores a member tick sent by an old form", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;

    const booking = await priced(event.id, [{ ...participantInput(busId), member: true } as ParticipantInput]);

    expect(booking.payAmounts).toEqual([400]);
    expect(booking.members).toEqual([false]);
  });

  it("gives full price on an ended membership", async () => {
    const event = await createEvent();
    const ended = await createExpiredSeason();
    const member = await createMemberWith({ memberships: [{ membership: ended.regular }] });

    const booking = await priced(event.id, [participantInput(event.buses[0]!.id, { email: member.email })]);

    expect(booking.payAmounts).toEqual([400]);
  });

  it("gives youth member price to a youth member who ticks Ungdom", async () => {
    const [tripA, tripB] = [await createEvent(), await createEvent()];
    const member = await createCurrentMember({ youth: true });

    const ticked = await priced(tripA.id, [
      participantInput(tripA.buses[0]!.id, { email: member.email, youth: true })
    ]);
    const notTicked = await priced(tripB.id, [participantInput(tripB.buses[0]!.id, { email: member.email })]);

    expect(ticked.payAmounts).toEqual([100]);
    expect(notTicked.payAmounts).toEqual([300]);
  });

  it("gives one member seat per membership in a booking", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const parent = await createCurrentMember();

    const booking = await priced(event.id, [
      participantInput(busId, { email: parent.email }),
      participantInput(busId, { email: parent.email, youth: true }),
      participantInput(busId, { email: parent.email, youth: true })
    ]);

    expect(booking).toMatchObject({ total: 700, payAmounts: [300, 200, 200], members: [true, false, false] });
  });

  it("treats differently written emails as the same membership", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    await createCurrentMember({ email: "anna@test.se" });

    const booking = await priced(event.id, [
      participantInput(busId, { email: "anna@test.se" }),
      participantInput(busId, { email: " Anna@Test.SE" })
    ]);

    expect(booking.payAmounts).toEqual([300, 400]);
  });

  it("gives no member price to a second booking while the first seat is held", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const member = await createCurrentMember();

    await book(event.id, [participantInput(busId, { email: member.email })]);
    const second = await priced(event.id, [participantInput(busId, { email: member.email })]);

    expect(second.payAmounts).toEqual([400]);
  });

  it("gives member price again once the earlier seat's hold has expired", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const member = await createCurrentMember();

    await book(event.id, [participantInput(busId, { email: member.email })]);
    await expireSeatHolds();
    const second = await priced(event.id, [participantInput(busId, { email: member.email })]);

    expect(second.payAmounts).toEqual([300]);
  });

  it("gives member price again once the form has released a booking it left by reloading", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const member = await createCurrentMember();

    const { clientSecret } = await book(event.id, [participantInput(busId, { email: member.email })]);
    // What the form does on open with the client secret it remembered
    await publicCaller().eventPayment.releasePendingBooking({ clientSecret });
    const second = await priced(event.id, [participantInput(busId, { email: member.email })]);

    expect(second.payAmounts).toEqual([300]);
  });

  it("does not count a seat on another trip", async () => {
    const [tripA, tripB] = [await createEvent(), await createEvent()];
    const member = await createCurrentMember();

    await bookAndPay(tripA.id, [participantInput(tripA.buses[0]!.id, { email: member.email })]);
    await book(tripB.id, [participantInput(tripB.buses[0]!.id, { email: member.email })]);

    expect(await payAmountOf(tripB.id, member.email)).toBe(300);
  });

  it("keeps the old booking call working for a form loaded before the release", async () => {
    const event = await createEvent();
    const member = await createCurrentMember();

    const clientSecret = await publicCaller().eventPayment.requestStripePayment({
      eventId: event.id,
      participants: [participantInput(event.buses[0]!.id, { email: member.email })]
    });

    expect(typeof clientSecret).toBe("string");
    expect(fakeStripe.paymentIntentByClientSecret(clientSecret).amount).toBe(30000);
  });

  it("lets an admin tick Medlem by hand", async () => {
    const event = await createEvent();

    await adminCaller().admin.addParticipant({
      eventId: event.id,
      firstName: "Inte",
      lastName: "Medlem",
      email: "inte-medlem@test.se",
      phone: "0700000000",
      busId: event.buses[0]!.id,
      member: true,
      youth: false
    });

    const participant = await prisma.participant.findFirstOrThrow({ where: { email: "inte-medlem@test.se" } });
    expect(participant.member).toBe(true);
  });
});
