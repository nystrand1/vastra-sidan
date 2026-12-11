import { StripePaymentStatus, StripeRefundStatus } from "~/generated/prisma/client";
import { addHours, subHours } from "date-fns";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { adminCaller, publicCaller, userCaller } from "../helpers/caller";
import { settleCancellations } from "../helpers/cancellation";
import { prisma } from "../helpers/db";
import { createEvent, createPushDevice, createUser, participantInput } from "../helpers/factories";
import { book, bookAndPay } from "../helpers/flows";
import { settlePushes } from "../helpers/push";
import { getPushRequests } from "../mocks/pushService";
import { getSentEmails } from "../mocks/ses";
import { server } from "../mocks/server";
import { fakeStripe } from "../mocks/stripe";
import { tripSeatSummary } from "~/server/utils/busCapacity";

const CANCELLED = "Bussen är inställd";

/** A trip with two buses and one paid traveller on Buss 1. */
const tripWithTraveller = async () => {
  const event = await createEvent({
    buses: [
      { name: "Buss 1", seats: 10 },
      { name: "Buss 2", seats: 10 }
    ]
  });
  const [bus1, bus2] = event.buses;
  const { paymentIntent, participants } = await bookAndPay(event.id, [participantInput(bus1!.id)]);
  return { event, bus1: bus1!, bus2: bus2!, traveller: participants[0]!, paymentIntent };
};

/** Cancels a bus straight in the database, as the admin action will. */
const markBusCancelled = (busId: string) =>
  prisma.bus.update({ where: { id: busId }, data: { cancelledAt: new Date() } });

const markTripCancelled = (eventId: string) =>
  prisma.vastraEvent.update({ where: { id: eventId }, data: { cancelledAt: new Date() } });

describe("a cancelled bus", () => {
  it("can't be booked", async () => {
    const { event, bus1 } = await tripWithTraveller();
    await markBusCancelled(bus1.id);

    await expect(
      publicCaller().eventPayment.requestStripePayment({
        eventId: event.id,
        participants: [participantInput(bus1.id)]
      })
    ).rejects.toThrow(CANCELLED);
  });

  it("can't be booked when its trip is cancelled, even if the bus itself isn't", async () => {
    const { event, bus2 } = await tripWithTraveller();
    await markTripCancelled(event.id);

    await expect(
      publicCaller().eventPayment.requestStripePayment({
        eventId: event.id,
        participants: [participantInput(bus2.id)]
      })
    ).rejects.toThrow(CANCELLED);
  });

  it("can't be changed to or from by the traveller", async () => {
    const { bus1, bus2, traveller } = await tripWithTraveller();
    const changeBus = (busId: string) =>
      publicCaller().eventPayment.changeBus({ token: traveller.cancellationToken!, busId });

    await markBusCancelled(bus2.id);
    await expect(changeBus(bus2.id)).rejects.toThrow(CANCELLED);

    await prisma.bus.update({ where: { id: bus2.id }, data: { cancelledAt: null } });
    await markBusCancelled(bus1.id);
    await expect(changeBus(bus2.id)).rejects.toThrow(CANCELLED);
  });

  it("can't be changed to or from by an admin", async () => {
    const { bus1, bus2, traveller } = await tripWithTraveller();
    const changeBus = (busId: string) =>
      adminCaller().admin.changeBus({ participantId: traveller.id, busId });

    await markBusCancelled(bus2.id);
    await expect(changeBus(bus2.id)).rejects.toThrow(CANCELLED);

    await prisma.bus.update({ where: { id: bus2.id }, data: { cancelledAt: null } });
    await markBusCancelled(bus1.id);
    await expect(changeBus(bus2.id)).rejects.toThrow(CANCELLED);
  });

  it("can't have a traveller added by an admin", async () => {
    const { event, bus1 } = await tripWithTraveller();
    await markBusCancelled(bus1.id);

    await expect(
      adminCaller().admin.addParticipant({
        eventId: event.id,
        busId: bus1.id,
        firstName: "Ada",
        lastName: "Admin",
        email: "ada@test.se",
        phone: "0701234567",
        member: false,
        youth: false
      })
    ).rejects.toThrow(CANCELLED);
  });

  it("can't have a seat transferred", async () => {
    const { bus1, traveller } = await tripWithTraveller();
    await markBusCancelled(bus1.id);

    await expect(
      publicCaller().eventPayment.transferBooking({
        token: traveller.cancellationToken!,
        firstName: "Kalle",
        lastName: "Köpare",
        email: "kalle@test.se",
        phone: "0701112233",
        consent: true
      })
    ).rejects.toThrow(CANCELLED);
  });

  it("can't be cancelled by the traveller, who gets everything back anyway", async () => {
    const { bus1, traveller } = await tripWithTraveller();
    await markBusCancelled(bus1.id);

    await expect(
      publicCaller().eventPayment.cancelBooking({ token: traveller.cancellationToken! })
    ).rejects.toThrow("Bussen är inställd. Du får tillbaka hela beloppet.");
    expect(fakeStripe.requestsTo("POST", "/refunds")).toEqual([]);
  });
});

const cancelBus = (busId: string, reason?: string) =>
  adminCaller().admin.cancelBus({ busId, reason });

const cancelEvent = (eventId: string, reason?: string) =>
  adminCaller().admin.cancelEvent({ eventId, reason });

const refundRequests = () => fakeStripe.requestsTo("POST", "/refunds");

const refundRequestsFor = (participantId: string) =>
  refundRequests().filter(
    (r) => (r.body.metadata as { participantId?: string } | undefined)?.participantId === participantId
  );

/** StripeRefund is append-only, so its rows in order tell what happened. */
const refundHistory = async () =>
  (await prisma.stripeRefund.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] })).map(
    ({ stripeRefundId, status, participantId, amount }) => ({ stripeRefundId, status, participantId, amount })
  );

const refuseNextRefund = () =>
  server.use(
    http.post(
      "https://api.stripe.com/v1/refunds",
      () =>
        HttpResponse.json(
          { error: { type: "invalid_request_error", message: "Charge has been disputed" } },
          { status: 400 }
        ),
      { once: true }
    )
  );

describe("cancelling a bus", () => {
  it("refunds a paid traveller in full, Stripe fee included", async () => {
    const { bus1, traveller, paymentIntent } = await tripWithTraveller();
    expect((await fakeStripe.settleCharge(paymentIntent.id, { fee: 1500 })).status).toBe(201);

    await expect(cancelBus(bus1.id, "För få anmälda")).resolves.toEqual({ toRefund: 1 });
    await settleCancellations();

    expect(refundRequests()).toEqual([
      expect.objectContaining({
        body: {
          payment_intent: paymentIntent.id,
          amount: "40000",
          reason: "requested_by_customer",
          metadata: { participantId: traveller.id }
        },
        idempotencyKey: `cancel-${traveller.id}-0`
      })
    ]);
    expect(await refundHistory()).toEqual([
      expect.objectContaining({ status: StripeRefundStatus.CREATED, participantId: traveller.id, amount: 40000 })
    ]);
    expect(await prisma.bus.findUniqueOrThrow({ where: { id: bus1.id } })).toMatchObject({
      cancelledAt: expect.any(Date),
      cancelReason: "För få anmälda"
    });

    const [refund] = fakeStripe.refunds();
    expect((await fakeStripe.completeRefund(refund!.id)).status).toBe(201);
    expect(
      (await prisma.participant.findUniqueOrThrow({ where: { id: traveller.id } })).cancellationDate
    ).toEqual(expect.any(Date));
  });

  it("refunds only the group's travellers on the cancelled bus", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 1", seats: 10 },
        { name: "Buss 2", seats: 10 }
      ]
    });
    const [bus1, bus2] = event.buses;
    const { participants } = await bookAndPay(event.id, [
      participantInput(bus1!.id),
      participantInput(bus2!.id)
    ]);
    const onBus1 = participants.find((p) => p.busId === bus1!.id)!;
    const onBus2 = participants.find((p) => p.busId === bus2!.id)!;

    await cancelBus(bus1!.id);
    await settleCancellations();

    expect(refundRequestsFor(onBus1.id)).toHaveLength(1);
    expect(refundRequestsFor(onBus2.id)).toHaveLength(0);
    expect(await prisma.stripeRefund.count({ where: { participantId: onBus2.id } })).toBe(0);
  });

  it("marks a free booking as refunded without asking Stripe", async () => {
    const event = await createEvent();
    const bus = event.buses[0]!;
    await adminCaller().admin.addParticipant({
      eventId: event.id,
      busId: bus.id,
      firstName: "Gratis",
      lastName: "Gäst",
      email: "gratis@test.se",
      phone: "0701234567",
      member: false,
      youth: false
    });
    const guest = await prisma.participant.findFirstOrThrow({ where: { email: "gratis@test.se" } });

    await cancelBus(bus.id);
    await settleCancellations();

    expect(refundRequests()).toEqual([]);
    expect(await refundHistory()).toEqual([
      { stripeRefundId: `no-refund-${guest.id}`, status: StripeRefundStatus.REFUNDED, participantId: guest.id, amount: 0 }
    ]);
    expect(
      (await prisma.participant.findUniqueOrThrow({ where: { id: guest.id } })).cancellationDate
    ).toEqual(expect.any(Date));
  });

  it("refunds a transferred seat to the original payment", async () => {
    const { bus1, traveller, paymentIntent } = await tripWithTraveller();
    await publicCaller().eventPayment.transferBooking({
      token: traveller.cancellationToken!,
      firstName: "Kalle",
      lastName: "Köpare",
      email: "kalle@test.se",
      phone: "0701112233",
      consent: true
    });

    await cancelBus(bus1.id);
    await settleCancellations();

    expect(refundRequests()).toEqual([
      expect.objectContaining({
        body: expect.objectContaining({ payment_intent: paymentIntent.id, amount: "40000" })
      })
    ]);
  });

  it("cancels an unpaid booking holding a seat on the bus", async () => {
    const event = await createEvent();
    const bus = event.buses[0]!;
    const { paymentIntent } = await book(event.id, [participantInput(bus.id)]);

    await expect(cancelBus(bus.id)).resolves.toEqual({ toRefund: 0 });

    expect(fakeStripe.paymentIntents().find((pi) => pi.id === paymentIntent.id)?.status).toBe("canceled");
    expect(
      await prisma.stripePayment.count({
        where: { stripePaymentId: paymentIntent.id, status: StripePaymentStatus.CANCELED }
      })
    ).toBe(1);
  });

  it("records a refund Stripe refuses and asks again on retry", async () => {
    const { event, bus1, traveller } = await tripWithTraveller();
    refuseNextRefund();

    await cancelBus(bus1.id);
    await settleCancellations();

    expect(await refundHistory()).toEqual([
      expect.objectContaining({ stripeRefundId: `refused-${traveller.id}-0`, status: StripeRefundStatus.ERROR })
    ]);
    expect((await adminCaller().admin.getCancellation({ eventId: event.id })).refunds).toEqual({
      done: 0,
      pending: 0,
      left: 1,
      running: false
    });

    await expect(
      adminCaller().admin.retryCancellationRefunds({ eventId: event.id })
    ).resolves.toEqual({ toRefund: 1 });
    await settleCancellations();

    expect(refundRequests().at(-1)?.idempotencyKey).toBe(`cancel-${traveller.id}-1`);
    expect((await refundHistory()).at(-1)).toMatchObject({ status: StripeRefundStatus.CREATED });
    expect((await adminCaller().admin.getCancellation({ eventId: event.id })).refunds).toMatchObject({
      pending: 1,
      left: 0
    });
  });

  it("doesn't refund again a traveller refunded from the Stripe dashboard", async () => {
    const { event, bus1, paymentIntent } = await tripWithTraveller();
    await fakeStripe.refundFromDashboard(paymentIntent.id);

    await cancelBus(bus1.id);
    await settleCancellations();

    expect(refundRequests()).toHaveLength(0);
    expect((await adminCaller().admin.getCancellation({ eventId: event.id })).refunds).toMatchObject({
      pending: 0,
      left: 0
    });
  });

  it("refunds each traveller once when the admin clicks twice", async () => {
    const { bus1 } = await tripWithTraveller();

    await Promise.all([cancelBus(bus1.id), cancelBus(bus1.id)]);
    await settleCancellations();

    expect(fakeStripe.refunds()).toHaveLength(1);
  });

  it("refunds once when the traveller cancels at the same moment", async () => {
    const { bus1, traveller, paymentIntent } = await tripWithTraveller();
    await fakeStripe.settleCharge(paymentIntent.id, { fee: 1500 });

    await Promise.allSettled([
      publicCaller().eventPayment.cancelBooking({ token: traveller.cancellationToken! }),
      cancelBus(bus1.id)
    ]);
    await settleCancellations();

    expect(fakeStripe.refunds()).toHaveLength(1);
  });

  it("doesn't top up a traveller who had already cancelled", async () => {
    const { bus1, traveller, paymentIntent } = await tripWithTraveller();
    await fakeStripe.settleCharge(paymentIntent.id, { fee: 1500 });
    await publicCaller().eventPayment.cancelBooking({ token: traveller.cancellationToken! });

    await expect(cancelBus(bus1.id)).resolves.toEqual({ toRefund: 0 });
    await settleCancellations();

    expect(fakeStripe.refunds()).toHaveLength(1);
  });

  it("refunds a non-refundable trip leaving within 36 hours", async () => {
    const event = await createEvent({ departure: addHours(new Date(), 10), refundable: false });
    const bus = event.buses[0]!;
    await bookAndPay(event.id, [participantInput(bus.id)]);

    await cancelBus(bus.id);
    await settleCancellations();

    expect(refundRequests()).toEqual([
      expect.objectContaining({ body: expect.objectContaining({ amount: "40000" }) })
    ]);
  });

  it("returns before the refunds are done", async () => {
    const event = await createEvent();
    const bus = event.buses[0]!;
    await bookAndPay(event.id, [participantInput(bus.id), participantInput(bus.id)]);
    let release!: () => void;
    const stripeAnswers = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.post("https://api.stripe.com/v1/refunds", async () => {
        await stripeAnswers;
      })
    );

    await expect(cancelBus(bus.id)).resolves.toEqual({ toRefund: 2 });
    expect((await adminCaller().admin.getCancellation({ eventId: event.id })).refunds.running).toBe(true);

    release();
    await settleCancellations();
    expect((await adminCaller().admin.getCancellation({ eventId: event.id })).refunds).toEqual({
      done: 0,
      pending: 2,
      left: 0,
      running: false
    });
  });

  it("cancels an empty bus without asking Stripe", async () => {
    const event = await createEvent();
    const bus = event.buses[0]!;

    await expect(cancelBus(bus.id)).resolves.toEqual({ toRefund: 0 });

    expect(refundRequests()).toEqual([]);
    expect((await prisma.bus.findUniqueOrThrow({ where: { id: bus.id } })).cancelledAt).toEqual(
      expect.any(Date)
    );
  });

  it("refuses a trip that has already left", async () => {
    const event = await createEvent({ departure: subHours(new Date(), 1) });
    const bus = event.buses[0]!;

    await expect(cancelBus(bus.id)).rejects.toThrow("Resan har redan avgått");

    expect((await prisma.bus.findUniqueOrThrow({ where: { id: bus.id } })).cancelledAt).toBeNull();
  });

  it("takes a reason of up to 190 characters and treats a blank one as none", async () => {
    const event = await createEvent();
    const bus = event.buses[0]!;

    await expect(cancelBus(bus.id, "x".repeat(191))).rejects.toThrow();
    await cancelBus(bus.id, "   ");

    expect((await prisma.bus.findUniqueOrThrow({ where: { id: bus.id } })).cancelReason).toBeNull();
  });

  it("is for admins only", async () => {
    const event = await createEvent();

    await expect(userCaller().admin.cancelBus({ busId: event.buses[0]!.id })).rejects.toThrow();
  });

  it("tells the admin how many travellers a cancellation would refund, and how much", async () => {
    const { event, bus1, bus2 } = await tripWithTraveller();

    expect((await adminCaller().admin.getCancellation({ eventId: event.id })).toRefund).toEqual([
      { busId: bus1.id, travellers: 1, amount: 400 },
      { busId: bus2.id, travellers: 0, amount: 0 }
    ]);
  });
});

describe("cancelling a trip", () => {
  it("cancels the trip and every bus, and refunds everyone", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 1", seats: 10 },
        { name: "Buss 2", seats: 10 }
      ]
    });
    const [bus1, bus2] = event.buses;
    await bookAndPay(event.id, [participantInput(bus1!.id)]);
    await bookAndPay(event.id, [participantInput(bus2!.id)]);

    await expect(cancelEvent(event.id, "Matchen flyttad")).resolves.toEqual({ toRefund: 2 });
    await settleCancellations();

    expect(await prisma.vastraEvent.findUniqueOrThrow({ where: { id: event.id } })).toMatchObject({
      cancelledAt: expect.any(Date),
      cancelReason: "Matchen flyttad"
    });
    expect(
      (await prisma.bus.findMany({ where: { eventId: event.id } })).map((b) => b.cancelledAt)
    ).toEqual([expect.any(Date), expect.any(Date)]);
    expect(fakeStripe.refunds()).toHaveLength(2);
  });
});

describe("the push when cancelling", () => {
  const travellerWithPhone = async (eventId: string, busId: string, email: string) => {
    const { user } = await createUser({ email });
    const device = await createPushDevice({ userId: user.id });
    await bookAndPay(eventId, [participantInput(busId, { email })]);
    return device;
  };

  it("reaches the bus's travellers once, although their refunds then start", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 1", seats: 10 },
        { name: "Buss 2", seats: 10 }
      ]
    });
    const [bus1, bus2] = event.buses;
    const onBus1 = await travellerWithPhone(event.id, bus1!.id, "ett@test.se");
    await travellerWithPhone(event.id, bus2!.id, "tva@test.se");

    await cancelBus(bus1!.id, "För få anmälda");
    await cancelBus(bus1!.id);
    await settleCancellations();
    await settlePushes();

    expect(await prisma.pushMessage.findMany({ where: { kind: "TRIP_CANCELLED" } })).toMatchObject([
      {
        onceKey: `bus-cancelled:${bus1!.id}`,
        title: `Buss 1 till ${event.name} är inställd`,
        body: "För få anmälda. Alla som har betalat får tillbaka hela beloppet.",
        eventId: event.id,
        busId: bus1!.id,
        url: "/mina-bussresor?utm_source=push&utm_campaign=trip_cancelled"
      }
    ]);
    expect(getPushRequests().map((r) => r.endpoint)).toEqual([onBus1.endpoint]);
  });

  it("sends one push for a whole trip, not one per bus", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 1", seats: 10 },
        { name: "Buss 2", seats: 10 }
      ]
    });
    const [bus1, bus2] = event.buses;
    await travellerWithPhone(event.id, bus1!.id, "ett@test.se");
    await travellerWithPhone(event.id, bus2!.id, "tva@test.se");

    await cancelEvent(event.id);
    await settleCancellations();
    await settlePushes();

    expect(await prisma.pushMessage.findMany({ where: { kind: "TRIP_CANCELLED" } })).toMatchObject([
      { onceKey: `trip-cancelled:${event.id}`, title: `Resan till ${event.name} är inställd` }
    ]);
    expect(getPushRequests()).toHaveLength(2);
  });
});

describe("the emails when cancelling", () => {
  const cancelEmails = () => getSentEmails().filter((e) => e.subject?.endsWith("är inställd"));
  const emailTo = (email: string) => {
    const emails = cancelEmails().filter((e) => e.to === email);
    expect(emails).toHaveLength(1);
    return emails[0]!;
  };

  it("tells a traveller who paid for themselves what they get back", async () => {
    const { event, bus1, traveller } = await tripWithTraveller();

    await cancelBus(bus1.id, "För få anmälda");
    await settleCancellations();

    expect(cancelEmails()).toHaveLength(1);
    const email = emailTo(traveller.email);
    expect(email.subject).toBe(`Buss 1 till ${event.name} är inställd`);
    expect(email.html).toContain("400 kr");
    expect(email.html).toContain("För få anmälda");
    expect(email.html).toContain("info@vastrasidan.se");
  });

  it("tells a signed-in payer the total, and the travellers who gets the money", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const travellers = [participantInput(busId), participantInput(busId)];
    const clientSecret = await userCaller({ email: "betalare@test.se" }).eventPayment.requestStripePayment({
      eventId: event.id,
      participants: travellers
    });
    await fakeStripe.succeedPayment(fakeStripe.paymentIntentByClientSecret(clientSecret).id);

    await cancelBus(busId);
    await settleCancellations();

    expect(cancelEmails()).toHaveLength(3);
    expect(emailTo("betalare@test.se").html).toContain("800 kr");
    for (const t of travellers) {
      const html = emailTo(t.email).html!;
      expect(html).toContain("den som betalade bokningen");
      expect(html).not.toContain("betalar tillbaka");
    }
  });

  it("tells the new holder of a transferred seat that the buyer gets the money", async () => {
    const { bus1, traveller } = await tripWithTraveller();
    await publicCaller().eventPayment.transferBooking({
      token: traveller.cancellationToken!,
      firstName: "Kalle",
      lastName: "Köpare",
      email: "kalle@test.se",
      phone: "0701112233",
      consent: true
    });

    await cancelBus(bus1.id);
    await settleCancellations();

    expect(cancelEmails()).toHaveLength(2);
    expect(emailTo("kalle@test.se").html).toContain("den som köpte platsen från början");
    expect(emailTo(traveller.email).html).toContain("400 kr");
  });

  it("tells a free traveller without promising money back", async () => {
    const event = await createEvent();
    const bus = event.buses[0]!;
    await adminCaller().admin.addParticipant({
      eventId: event.id,
      busId: bus.id,
      firstName: "Gratis",
      lastName: "Gäst",
      email: "gratis@test.se",
      phone: "0701234567",
      member: false,
      youth: false
    });

    await cancelBus(bus.id);
    await settleCancellations();

    expect(cancelEmails()).toHaveLength(1);
    expect(emailTo("gratis@test.se").html).not.toContain("betalar tillbaka");
  });

  it("sends one email per person when the whole trip is cancelled", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 1", seats: 10 },
        { name: "Buss 2", seats: 10 }
      ]
    });
    const [bus1, bus2] = event.buses;
    const { participants } = await bookAndPay(event.id, [
      participantInput(bus1!.id),
      participantInput(bus2!.id, { email: "tva@test.se" })
    ]);

    await cancelEvent(event.id);
    await settleCancellations();

    expect(cancelEmails().map((e) => e.to).sort()).toEqual(
      participants.map((p) => p.email).sort()
    );
    expect(cancelEmails().every((e) => e.subject === `Resan till ${event.name} är inställd`)).toBe(
      true
    );
  });

  it("sends nothing when the admin retries the refunds or cancels again", async () => {
    const { event, bus1 } = await tripWithTraveller();
    refuseNextRefund();
    await cancelBus(bus1.id);
    await settleCancellations();
    expect(cancelEmails()).toHaveLength(1);

    await adminCaller().admin.retryCancellationRefunds({ eventId: event.id });
    await cancelBus(bus1.id);
    await settleCancellations();

    expect(cancelEmails()).toHaveLength(1);
  });

  it("emails the travellers on retry when the first run never got to it", async () => {
    // The bus was marked cancelled, but the app restarted before its background job ran
    const { event, bus1, traveller } = await tripWithTraveller();
    await markBusCancelled(bus1.id);

    await adminCaller().admin.retryCancellationRefunds({ eventId: event.id });
    await settleCancellations();

    expect(emailTo(traveller.email).subject).toBe(`Buss 1 till ${event.name} är inställd`);
    expect(fakeStripe.refunds()).toHaveLength(1);
  });

  it("doesn't email a traveller who had already cancelled themselves", async () => {
    const { bus1, traveller, paymentIntent } = await tripWithTraveller();
    await fakeStripe.settleCharge(paymentIntent.id, { fee: 1500 });
    await publicCaller().eventPayment.cancelBooking({ token: traveller.cancellationToken! });

    await cancelBus(bus1.id);
    await settleCancellations();

    expect(cancelEmails()).toEqual([]);
  });

  it("emails a traveller whose refund Stripe refused: the money will still come back", async () => {
    const { bus1, traveller } = await tripWithTraveller();
    refuseNextRefund();

    await cancelBus(bus1.id);
    await settleCancellations();

    expect(emailTo(traveller.email).html).toContain("400 kr");
  });
});

describe("a payment that lands after cancelling", () => {
  const confirmations = (eventName: string) =>
    getSentEmails().filter((e) => e.subject === `Anmälan till ${eventName}`);

  it("is refunded in full, with a cancellation email instead of a confirmation", async () => {
    const event = await createEvent();
    const bus = event.buses[0]!;
    const { paymentIntent } = await book(event.id, [participantInput(bus.id, { email: "sen@test.se" })]);
    fakeStripe.startProcessing(paymentIntent.id);

    await cancelBus(bus.id);
    await settleCancellations();
    expect(refundRequests()).toEqual([]);

    expect((await fakeStripe.succeedPayment(paymentIntent.id)).status).toBe(201);

    const late = await prisma.participant.findFirstOrThrow({ where: { email: "sen@test.se" } });
    expect(refundRequests()).toEqual([
      expect.objectContaining({
        body: expect.objectContaining({ payment_intent: paymentIntent.id, amount: "40000" }),
        idempotencyKey: `cancel-${late.id}-0`
      })
    ]);
    expect(confirmations(event.name)).toEqual([]);
    expect(
      getSentEmails().filter((e) => e.to === "sen@test.se" && e.subject?.endsWith("är inställd"))
    ).toHaveLength(1);
  });

  it("refunds only the seats on the cancelled bus and confirms the rest", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 1", seats: 10 },
        { name: "Buss 2", seats: 10 }
      ]
    });
    const [bus1, bus2] = event.buses;
    const { paymentIntent } = await book(event.id, [
      participantInput(bus1!.id, { email: "installd@test.se" }),
      participantInput(bus2!.id, { email: "aker@test.se" })
    ]);
    fakeStripe.startProcessing(paymentIntent.id);

    await cancelBus(bus1!.id);
    await settleCancellations();
    expect((await fakeStripe.succeedPayment(paymentIntent.id)).status).toBe(201);

    const onCancelled = await prisma.participant.findFirstOrThrow({ where: { email: "installd@test.se" } });
    const onRunning = await prisma.participant.findFirstOrThrow({ where: { email: "aker@test.se" } });
    expect(refundRequestsFor(onCancelled.id)).toHaveLength(1);
    expect(refundRequestsFor(onRunning.id)).toHaveLength(0);
    expect(confirmations(event.name).map((e) => e.to)).toEqual(["aker@test.se"]);
  });
});

describe("the public trip pages", () => {
  it("sum up a trip's seats without its cancelled buses, for the start page too", () => {
    const bus = (seats: number, passengers: number, cancelledAt: Date | null) => ({
      seats,
      cancelledAt,
      _count: { passengers }
    });
    const cancelledAt = new Date();

    expect(
      tripSeatSummary({ cancelledAt: null, buses: [bus(50, 3, cancelledAt), bus(20, 20, null)] })
    ).toMatchObject({ cancelled: false, maxSeats: 20, bookedSeats: 20 });
    expect(
      tripSeatSummary({ cancelledAt, buses: [bus(50, 3, cancelledAt), bus(20, 20, cancelledAt)] })
    ).toMatchObject({ cancelled: true });
  });

  it("leave a cancelled bus's seats out of the trip's total", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 1", seats: 50 },
        { name: "Buss 2", seats: 20 }
      ]
    });
    await markBusCancelled(event.buses[0]!.id);

    const trips = await publicCaller().public.getAwayGames();

    expect(trips.find((t) => t.id === event.id)).toMatchObject({ maxSeats: 20, bookedSeats: 0 });
  });

  it("leave a cancelled trip off the start page", async () => {
    server.use(
      http.post("http://wordpress.test/graphql", () =>
        HttpResponse.json({ data: { newsPosts: { nodes: [] } } })
      )
    );
    const running = await createEvent();
    const cancelled = await createEvent();
    await cancelEvent(cancelled.id, "Matchen är flyttad");

    const { upcomingEvents } = await publicCaller().public.getStartPage();

    expect(upcomingEvents.map((e) => e.id)).toEqual([running.id]);
  });

  it("show a cancelled bus with no free seats", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 1", seats: 50 },
        { name: "Buss 2", seats: 20 }
      ]
    });
    const [bus1, bus2] = event.buses;
    await markBusCancelled(bus1!.id);

    const trip = await publicCaller().public.getAwayGame({ id: event.id });

    expect(trip?.buses).toEqual([
      expect.objectContaining({ id: bus1!.id, cancelled: true, availableSeats: 0 }),
      expect.objectContaining({ id: bus2!.id, cancelled: false, availableSeats: 20 })
    ]);
  });

  it("show a cancelled trip and why", async () => {
    const event = await createEvent();
    await cancelEvent(event.id, "Matchen är flyttad");

    const trip = await publicCaller().public.getAwayGame({ id: event.id });

    expect(trip).toMatchObject({ cancelledAt: expect.any(Date), cancelReason: "Matchen är flyttad" });
    expect(trip?.buses.every((b) => b.cancelled && b.availableSeats === 0)).toBe(true);
  });
});
