import { prisma } from "~/server/db";
import { compareBusNames, type AdminBus } from "~/utils/adminTrips";
import { busesWithBookedSeats } from "../busCapacity";
import { isBusCancelled } from "../tripCancellation/isCancelled";
import { paidPassengerQuery } from "../queryConstants/paidPassengerQuery";


type Event = Awaited<ReturnType<typeof getEvents>>[number];

export const adminEventFormatter = (event: Event) => {
  return {
    id: event.id,
    date: event.date,
    title: event.name,
    active: event.active,
    cancelled: !!event.cancelledAt,
    cancelReason: event.cancelReason,
    sport: event.sport,
    passengerCount: event.participants.length,
    buses: event.buses
      .map((bus): AdminBus => ({
        id: bus.id,
        name: bus.name,
        seats: bus.seats,
        // Seats taken, including unpaid bookings waiting for their payment
        passengers: bus._count.passengers,
        cancelled: isBusCancelled(bus, event)
      }))
      .sort((a, b) => compareBusNames(a.name, b.name))
  }
}

export const getEvents = async () => {
  const events = await prisma.vastraEvent.findMany({
    include: {
      participants: {
        where: { ...paidPassengerQuery.where, busId: { not: null } },
        select: { id: true }
      },
      ...busesWithBookedSeats()
    },
    orderBy: {
      date: "desc"
    }
  });


  return events;
}