import { describe, expect, it } from "vitest";
import { adminCaller, publicCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createEvent, participantInput } from "../helpers/factories";
import { bookAndPay } from "../helpers/flows";
import { fakeStripe } from "../mocks/stripe";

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
  const { participants } = await bookAndPay(event.id, [participantInput(bus1!.id)]);
  return { event, bus1: bus1!, bus2: bus2!, traveller: participants[0]! };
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
