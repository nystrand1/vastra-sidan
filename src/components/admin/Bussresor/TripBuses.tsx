import { type ReactNode } from "react";
import { cn } from "~/lib/utils";
import { seatTotals, type AdminBus } from "~/utils/adminTrips";
import { BusTileContent, SeatBar } from "./BusTile";

export const TripBuses = ({
  buses,
  selectedBus,
  onSelectBus,
  selectedBusAction,
  children
}: {
  buses: AdminBus[];
  selectedBus: string | null;
  onSelectBus: (name: string | null) => void;
  /** Shown under the tiles while a bus is selected: the tiles themselves are filter toggles */
  selectedBusAction?: ReactNode;
  children?: ReactNode;
}) => {
  const { taken, seats, full } = seatTotals(buses);
  return (
    <section
      aria-labelledby="trip-buses-heading"
      className="flex flex-col gap-4 rounded-xl bg-slate-800 p-4"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="trip-buses-heading" className="text-xl font-semibold">
          {buses.length === 1 ? "1 buss" : `${buses.length} bussar`}
        </h3>
        <span className={cn("text-sm font-medium", full && "text-orange-300")}>
          {taken}/{seats} anmälda
        </span>
      </div>
      <SeatBar taken={taken} seats={seats} />
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
        {buses.map((bus) => {
          const selected = selectedBus === bus.name;
          return (
            <li key={bus.id}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => onSelectBus(selected ? null : bus.name)}
                className={cn(
                  "w-full rounded-md border p-2 text-left hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400",
                  selected ? "border-blue-500 bg-slate-700" : "border-slate-700 bg-slate-900"
                )}
              >
                <BusTileContent bus={bus} />
              </button>
            </li>
          );
        })}
      </ul>
      {selectedBusAction}
      <p className="text-sm text-slate-400">
        Klicka på en buss för att bara visa dess passagerare.
      </p>
      {children && (
        <div className="flex flex-col gap-2 border-t border-slate-600 pt-4 md:hidden">
          {children}
        </div>
      )}
    </section>
  );
};
