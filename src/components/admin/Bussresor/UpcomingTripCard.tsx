import { sv } from "date-fns/locale";
import Link from "next/link";
import { AddPassengerModal } from "~/components/admin/PassengerTable/AddPassengerModal";
import { DownloadPassengerListCsv } from "~/components/admin/PassengerTable/DownloadPassengerListCsv";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { type RouterOutputs } from "~/utils/api";
import { relativeDay, seatTotals, sportLabel, tripHeading } from "~/utils/adminTrips";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { BusTileContent, SeatBar } from "./BusTile";

export type AdminTrip = RouterOutputs["admin"]["getEvents"][number];

export const UpcomingTripCard = ({ trip, now }: { trip: AdminTrip; now: Date }) => {
  const { taken, seats, full } = seatTotals(trip.buses);
  const sport = sportLabel(trip.sport);
  const cancelled = !trip.active;
  const meta = [
    sport,
    `${formatSwedishTime(trip.date, "EEEE HH:mm", { locale: sv })} · ${relativeDay(trip.date, now)}`
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <li
      className={cn(
        "flex flex-col gap-4 rounded-xl border border-slate-700 bg-slate-800 p-4",
        cancelled && "border-dashed border-slate-500 opacity-70"
      )}
    >
      <div className="flex items-center gap-3">
        <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-md bg-slate-900">
          <span className="text-xl font-semibold leading-none">
            {formatSwedishTime(trip.date, "d")}
          </span>
          <span className="text-xs uppercase text-slate-300">
            {formatSwedishTime(trip.date, "MMM", { locale: sv }).replace(".", "")}
          </span>
        </div>
        <div className="min-w-0">
          <h4 className="text-lg font-semibold">
            <Link
              href={`/admin/events/${trip.id}`}
              className={cn("hover:underline", cancelled && "line-through")}
            >
              {tripHeading(trip.title)}
            </Link>
          </h4>
          <p className="text-sm text-slate-400">{meta}</p>
        </div>
      </div>

      {cancelled ? (
        <p className="text-sm">
          <strong>Inställd.</strong> Inte publicerad i WordPress.
          {trip.passengerCount > 0 && ` ${trip.passengerCount} passagerare kvar.`}
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between text-sm">
              <span className={cn("font-medium", full && "text-orange-300")}>
                {taken}/{seats} anmälda
              </span>
              <span className="text-slate-400">
                {trip.buses.length === 1 ? "1 buss" : `${trip.buses.length} bussar`}
              </span>
            </div>
            <SeatBar taken={taken} seats={seats} />
          </div>

          {trip.buses.length > 1 && (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2">
              {trip.buses.map((bus) => (
                <li key={bus.id} className="rounded-md bg-slate-900 p-2">
                  <BusTileContent bus={bus} />
                </li>
              ))}
            </ul>
          )}

          <div className="mt-auto flex flex-col gap-2">
            <DownloadPassengerListCsv eventId={trip.id} title={trip.title} className="w-full" />
            <div className="grid grid-cols-1 gap-2 md:grid-cols-[repeat(auto-fit,minmax(210px,1fr))]">
              <AddPassengerModal eventId={trip.id} buses={trip.buses} triggerClassName="w-full" />
              <Button asChild variant="outline" className="h-11">
                <Link href={`/admin/events/${trip.id}`}>Alla passagerare</Link>
              </Button>
            </div>
          </div>
        </>
      )}
    </li>
  );
};
