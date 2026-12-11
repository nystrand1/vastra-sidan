import { prisma } from "~/server/db";
import { compareBusNames } from "~/utils/adminTrips";
import { seatHoldingPassengerWhere } from "../busCapacity";
import { isBusCancelled } from "../tripCancellation/isCancelled";
import { paidPassengerQuery } from "../queryConstants/paidPassengerQuery";

type Event = Awaited<ReturnType<typeof getEvent>>;

export const adminSingleEventFormatter = (event: Event) => {
  // Create a bus lookup map
  const buses = [...event.buses].sort((a, b) => compareBusNames(a.name, b.name));
  const busMap = new Map(buses.map((bus) => [bus.id, bus.name]));

  return {
    id: event.id,
    date: event.date,
    title: event.name,
    description: event.description,
    active: event.active,
    cancelled: !!event.cancelledAt,
    cancelReason: event.cancelReason,
    sport: event.sport,
    buses: buses.map((bus) => ({
      id: bus.id,
      name: bus.name,
      seats: bus.seats,
      // Seats taken, including unpaid bookings waiting for their payment
      passengers: bus._count.passengers,
      cancelled: isBusCancelled(bus, event),
    })),
    participants: buses
      .flatMap((bus) => bus.passengers)
      .map((passenger) => ({
        id: passenger.id,
        bus: busMap.get(passenger.busId ?? ""),
        name: passenger.name,
        email: passenger.email,
        phone: passenger.phone,
        checkedIn: passenger.checkedIn,
        member: passenger.member,
        youth: passenger.youth,
        date: passenger.createdAt,
        note: passenger.note,
      }))
  };
};

export const getEvent = async (id: string) => {
  const event = await prisma.vastraEvent.findUnique({
    where: {
      id: id
    },
    include: {
      participants: paidPassengerQuery,
      buses: {
        include: {
          passengers: paidPassengerQuery,
          _count: {
            select: {
              passengers: {
                where: seatHoldingPassengerWhere()
              }
            }
          }
        }
      }
    }
  });

  if (!event) {
    throw new Error("Event not found");
  }

  return event;
};
