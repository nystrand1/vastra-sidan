import { addDays, subDays } from "date-fns";
import { describe, expect, it } from "vitest";
import { adminCaller, publicCaller, userCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createEvent, participantInput } from "../helpers/factories";
import { book, bookAndPay } from "../helpers/flows";
import { fakeStripe } from "../mocks/stripe";

const trips = (email: string) => userCaller({ email }).user.getMyBookings();

const buyer = (email: string) => ({
  firstName: "Doris",
  lastName: "Ny",
  email,
  phone: "0701112233",
  consent: true
});

/** Every seat of every trip in a response. */
const allSeats = (res: Awaited<ReturnType<typeof trips>>) =>
  [...res.upcoming, ...res.past].flatMap((t) => t.seats);

describe("Mina bussresor", () => {
  it("lists my own seat on someone else's booking, without the others", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const { participants } = await bookAndPay(event.id, [
      participantInput(busId, { email: "a@x.se" }),
      participantInput(busId, { email: "b@x.se" })
    ]);
    const [, b] = participants;

    const { upcoming, past } = await trips("b@x.se");

    expect(past).toEqual([]);
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]).toMatchObject({ eventId: event.id, eventName: event.name });
    expect(upcoming[0]!.seats).toEqual([
      expect.objectContaining({
        email: "b@x.se",
        isOwn: true,
        transferredAway: false,
        cancellationToken: b!.cancellationToken
      })
    ]);
  });

  it("treats my seat as mine when it was stored with another case", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const { participants } = await bookAndPay(event.id, [
      participantInput(busId, { email: "a@x.se" }),
      participantInput(busId, { email: "b@x.se" })
    ]);
    const [, b] = participants;
    // A row from before emails were normalised
    await prisma.participant.update({ where: { id: b!.id }, data: { email: "B@X.se" } });

    const seats = allSeats(await trips("b@x.se"));

    expect(seats).toEqual([
      expect.objectContaining({ isOwn: true, cancellationToken: b!.cancellationToken })
    ]);
  });

  it("lists every seat I paid for", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const { participants } = await bookAndPay(event.id, [
      participantInput(busId, { email: "a@x.se" }),
      participantInput(busId, { email: "b@x.se" })
    ]);
    const [a, b] = participants;

    const { upcoming } = await trips("a@x.se");

    expect(upcoming).toHaveLength(1);
    const seats = upcoming[0]!.seats;
    expect(seats).toHaveLength(2);
    expect(seats.find((s) => s.email === "a@x.se")).toMatchObject({
      isOwn: true,
      cancellationToken: a!.cancellationToken
    });
    expect(seats.find((s) => s.email === "b@x.se")).toMatchObject({
      isOwn: false,
      transferredAway: false,
      cancellationToken: b!.cancellationToken
    });
  });

  it("lists seats I paid for when I wasn't travelling", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const clientSecret = await userCaller({ email: "konto@test.se" }).eventPayment.requestStripePayment({
      eventId: event.id,
      participants: [participantInput(busId), participantInput(busId)]
    });
    const paymentIntent = fakeStripe.paymentIntentByClientSecret(clientSecret);
    await fakeStripe.succeedPayment(paymentIntent.id);

    const { upcoming } = await trips("konto@test.se");

    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]!.seats).toHaveLength(2);
    for (const seat of upcoming[0]!.seats) {
      expect(seat.isOwn).toBe(false);
      expect(seat.cancellationToken).toEqual(expect.any(String));
    }
  });

  it("matches emails regardless of case", async () => {
    const event = await createEvent();
    await bookAndPay(event.id, [participantInput(event.buses[0]!.id, { email: " Anna@X.se" })]);

    const { upcoming } = await trips("anna@x.se");

    expect(upcoming[0]!.seats).toEqual([expect.objectContaining({ email: "anna@x.se", isOwn: true })]);
  });

  it("lists every seat under my email when I booked my children with it", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    await bookAndPay(event.id, [
      participantInput(busId, { email: "anna@x.se" }),
      participantInput(busId, { email: "anna@x.se", youth: true })
    ]);

    const { upcoming } = await trips("anna@x.se");

    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]!.seats).toHaveLength(2);
    for (const seat of upcoming[0]!.seats) {
      expect(seat).toMatchObject({ isOwn: true, cancellationToken: expect.any(String) });
    }
  });

  it("shows a seat I transferred away as mine, transferred, without a token or the new holder's data", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const { participants } = await bookAndPay(event.id, [
      participantInput(busId, { email: "a@x.se" }),
      participantInput(busId, { email: "b@x.se" })
    ]);
    const [a, b] = participants;
    await publicCaller().eventPayment.transferBooking({
      token: b!.cancellationToken!,
      ...buyer("d@x.se")
    });
    const dToken = (await prisma.participant.findUniqueOrThrow({ where: { id: b!.id } }))
      .cancellationToken!;

    // B gave their seat away. They see it, read-only, as they booked it.
    const asB = await trips("b@x.se");
    expect(asB.upcoming[0]!.seats).toEqual([
      expect.objectContaining({
        name: b!.name,
        email: "b@x.se",
        isOwn: false,
        transferredAway: true,
        cancellationToken: null
      })
    ]);
    expect(JSON.stringify(asB)).not.toContain("d@x.se");
    expect(JSON.stringify(asB)).not.toContain("Doris");
    expect(JSON.stringify(asB)).not.toContain(dToken);

    // D holds it now, with a token.
    const asD = await trips("d@x.se");
    expect(asD.upcoming[0]!.seats).toEqual([
      expect.objectContaining({
        email: "d@x.se",
        isOwn: true,
        transferredAway: false,
        cancellationToken: dToken
      })
    ]);

    // The payer doesn't see a seat someone else transferred away, like the booking link.
    const asA = await trips("a@x.se");
    expect(asA.upcoming[0]!.seats).toEqual([
      expect.objectContaining({ email: "a@x.se", cancellationToken: a!.cancellationToken })
    ]);
    const json = JSON.stringify(asA);
    expect(json).not.toContain("d@x.se");
    expect(json).not.toContain("Doris");
    expect(json).not.toContain(dToken);
    expect(json).not.toContain(b!.cancellationToken);
  });

  it("shows the payer their own seat once, transferred away, when they gave it away", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const { participants } = await bookAndPay(event.id, [
      participantInput(busId, { email: "a@x.se" }),
      participantInput(busId, { email: "b@x.se" })
    ]);
    await publicCaller().eventPayment.transferBooking({
      token: participants[0]!.cancellationToken!,
      ...buyer("d@x.se")
    });

    const res = await trips("a@x.se");

    const seats = res.upcoming[0]!.seats;
    expect(seats).toHaveLength(2);
    expect(seats.filter((s) => s.transferredAway)).toEqual([
      expect.objectContaining({ email: "a@x.se", cancellationToken: null })
    ]);
    expect(seats.find((s) => s.email === "b@x.se")).toMatchObject({
      cancellationToken: participants[1]!.cancellationToken
    });
    expect(JSON.stringify(res)).not.toContain("d@x.se");
  });

  it("keeps a seat passed on twice from everyone but its holder", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const { participants } = await bookAndPay(event.id, [participantInput(busId, { email: "a@x.se" })]);
    const [a] = participants;
    await publicCaller().eventPayment.transferBooking({
      token: a!.cancellationToken!,
      ...buyer("d@x.se")
    });
    const dToken = (await prisma.participant.findUniqueOrThrow({ where: { id: a!.id } }))
      .cancellationToken!;
    await publicCaller().eventPayment.transferBooking({
      token: dToken,
      firstName: "Elsa",
      lastName: "Efter",
      email: "e@x.se",
      phone: "0701112233",
      consent: true
    });
    const eToken = (await prisma.participant.findUniqueOrThrow({ where: { id: a!.id } }))
      .cancellationToken!;

    for (const [who, own] of [
      ["a@x.se", "a@x.se"],
      ["d@x.se", "d@x.se"]
    ] as const) {
      const res = await trips(who);
      expect(res.upcoming[0]!.seats).toEqual([
        expect.objectContaining({ email: own, transferredAway: true, cancellationToken: null })
      ]);
      const json = JSON.stringify(res);
      for (const leak of ["e@x.se", "Elsa", eToken]) expect(json).not.toContain(leak);
    }
    expect((await trips("e@x.se")).upcoming[0]!.seats).toEqual([
      expect.objectContaining({
        email: "e@x.se",
        isOwn: true,
        transferredAway: false,
        cancellationToken: eToken
      })
    ]);
  });

  it("lists an admin comp booking as my own seat", async () => {
    const event = await createEvent();
    const { consent: _consent, ...input } = participantInput(event.buses[0]!.id, { email: "ada@x.se" });
    await adminCaller().admin.addParticipant({ ...input, eventId: event.id });
    const seat = await prisma.participant.findFirstOrThrow({ where: { email: "ada@x.se" } });

    const { upcoming } = await trips("ada@x.se");

    expect(upcoming[0]!.seats).toEqual([
      expect.objectContaining({ isOwn: true, cancellationToken: seat.cancellationToken })
    ]);
  });

  it("shows cancelled and refund-pending seats", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const { paymentIntent, participants } = await bookAndPay(event.id, [
      participantInput(busId, { email: "a@x.se" }),
      participantInput(busId, { email: "b@x.se" }),
      participantInput(busId, { email: "c@x.se" })
    ]);
    await fakeStripe.settleCharge(paymentIntent.id, { fee: 1500 });
    const [, b, c] = participants;
    await publicCaller().eventPayment.cancelBooking({ token: b!.cancellationToken! });
    await publicCaller().eventPayment.cancelBooking({ token: c!.cancellationToken! });
    const refunds = fakeStripe.refunds();
    expect(refunds).toHaveLength(2);
    await fakeStripe.completeRefund(refunds[1]!.id);

    const seats = (await trips("a@x.se")).upcoming[0]!.seats;

    expect(seats.find((s) => s.email === "a@x.se")).toMatchObject({ hasCancelled: false, refundPending: false });
    expect(seats.find((s) => s.email === "b@x.se")).toMatchObject({ hasCancelled: false, refundPending: true });
    expect(seats.find((s) => s.email === "c@x.se")).toMatchObject({ hasCancelled: true, refundPending: false });
  });

  it("puts past trips in past with no tokens", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const other = await createEvent({ departure: addDays(new Date(), 3) });
    await bookAndPay(event.id, [
      participantInput(busId, { email: "a@x.se" }),
      participantInput(busId, { email: "b@x.se" })
    ]);
    await bookAndPay(other.id, [participantInput(other.buses[0]!.id, { email: "a@x.se" })]);
    await prisma.vastraEvent.update({ where: { id: event.id }, data: { date: subDays(new Date(), 2) } });

    const { upcoming, past } = await trips("a@x.se");

    expect(upcoming.map((t) => t.eventId)).toEqual([other.id]);
    expect(past.map((t) => t.eventId)).toEqual([event.id]);
    expect(past[0]!.seats).toHaveLength(2);
    for (const seat of past[0]!.seats) expect(seat.cancellationToken).toBeNull();
  });

  it("sorts upcoming trips soonest first and past trips latest first", async () => {
    const events = [
      await createEvent({ departure: addDays(new Date(), 20) }),
      await createEvent({ departure: addDays(new Date(), 5) }),
      await createEvent({ departure: addDays(new Date(), 10) })
    ];
    for (const e of events) {
      await bookAndPay(e.id, [participantInput(e.buses[0]!.id, { email: "a@x.se" })]);
    }
    const olds = [
      await createEvent({ departure: addDays(new Date(), 1) }),
      await createEvent({ departure: addDays(new Date(), 2) })
    ];
    for (const e of olds) {
      await bookAndPay(e.id, [participantInput(e.buses[0]!.id, { email: "a@x.se" })]);
    }
    await prisma.vastraEvent.update({ where: { id: olds[0]!.id }, data: { date: subDays(new Date(), 30) } });
    await prisma.vastraEvent.update({ where: { id: olds[1]!.id }, data: { date: subDays(new Date(), 10) } });

    const { upcoming, past } = await trips("a@x.se");

    expect(upcoming.map((t) => t.eventId)).toEqual([events[1]!.id, events[2]!.id, events[0]!.id]);
    expect(past.map((t) => t.eventId)).toEqual([olds[1]!.id, olds[0]!.id]);
  });

  it("describes the trip's buses and transport", async () => {
    const event = await createEvent({ buses: [{ name: "Buss 1", seats: 10 }] });
    await bookAndPay(event.id, [participantInput(event.buses[0]!.id, { email: "a@x.se" })]);

    const [trip] = (await trips("a@x.se")).upcoming;

    expect(trip).toMatchObject({ isTrain: false, refundable: true, departureTime: expect.any(String) });
    expect(trip!.buses).toEqual([
      expect.objectContaining({
        id: event.buses[0]!.id,
        name: "Buss 1",
        seats: 10,
        availableSeats: 9,
        _count: { passengers: 1 }
      })
    ]);
  });

  it("leaves out unpaid bookings", async () => {
    const event = await createEvent();
    await book(event.id, [participantInput(event.buses[0]!.id, { email: "a@x.se" })]);

    expect(await trips("a@x.se")).toEqual({ upcoming: [], past: [] });
  });

  it("lists nothing for someone with no bookings", async () => {
    const event = await createEvent();
    await bookAndPay(event.id, [participantInput(event.buses[0]!.id, { email: "a@x.se" })]);

    expect(await trips("ingen@x.se")).toEqual({ upcoming: [], past: [] });
  });

  it("never returns a token for a seat I can't manage", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const { participants } = await bookAndPay(event.id, [
      participantInput(busId, { email: "a@x.se" }),
      participantInput(busId, { email: "b@x.se" }),
      participantInput(busId, { email: "c@x.se" })
    ]);
    const [a, b, c] = participants;
    await publicCaller().eventPayment.transferBooking({
      token: c!.cancellationToken!,
      ...buyer("d@x.se")
    });

    for (const email of ["a@x.se", "b@x.se", "c@x.se", "d@x.se", "e@x.se"]) {
      const res = await trips(email);
      for (const seat of allSeats(res)) {
        const manageable =
          (seat.isOwn || email === "a@x.se") && !seat.transferredAway;
        if (!manageable) expect(seat.cancellationToken).toBeNull();
      }
      const json = JSON.stringify(res);
      const dToken = (await prisma.participant.findUniqueOrThrow({ where: { id: c!.id } }))
        .cancellationToken!;
      if (email === "a@x.se") expect(json).not.toContain(dToken);
      if (email === "b@x.se") {
        expect(json).not.toContain(a!.cancellationToken);
        expect(json).not.toContain(c!.cancellationToken);
      }
      if (email === "c@x.se") {
        expect(json).not.toContain(c!.cancellationToken);
        expect(json).not.toContain(b!.cancellationToken);
      }
    }
  });
});

describe("a cancelled bus in Mina bussresor", () => {
  it("shows the seat as cancelled, with the reason, and can't be changed", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    await bookAndPay(event.id, [participantInput(busId, { email: "a@x.se" })]);
    await prisma.bus.update({
      where: { id: busId },
      data: { cancelledAt: new Date(), cancelReason: "För få anmälda" }
    });

    const { upcoming } = await trips("a@x.se");

    expect(upcoming[0]!.seats).toEqual([
      expect.objectContaining({
        busCancelled: true,
        cancelReason: "För få anmälda",
        cancellationDisabled: true,
        transferDisabled: true
      })
    ]);
  });

  it("shows a seat on a cancelled trip as cancelled", async () => {
    const event = await createEvent();
    await bookAndPay(event.id, [participantInput(event.buses[0]!.id, { email: "a@x.se" })]);
    await prisma.vastraEvent.update({
      where: { id: event.id },
      data: { cancelledAt: new Date(), cancelReason: "Matchen är flyttad" }
    });

    const { upcoming } = await trips("a@x.se");

    expect(upcoming[0]!.seats[0]).toMatchObject({
      busCancelled: true,
      cancelReason: "Matchen är flyttad"
    });
  });
});

describe("a traveller who cancelled before the bus was cancelled", () => {
  it("still sees their own cancellation, not a full refund", async () => {
    const event = await createEvent();
    const busId = event.buses[0]!.id;
    const { paymentIntent, participants } = await bookAndPay(event.id, [
      participantInput(busId, { email: "a@x.se" })
    ]);
    await fakeStripe.settleCharge(paymentIntent.id, { fee: 1500 });
    await publicCaller().eventPayment.cancelBooking({ token: participants[0]!.cancellationToken! });

    await adminCaller().admin.cancelBus({ busId });

    const { upcoming } = await trips("a@x.se");
    expect(upcoming[0]!.seats[0]).toMatchObject({
      busCancelled: false,
      cancelReason: null,
      refundPending: true
    });
  });
});
