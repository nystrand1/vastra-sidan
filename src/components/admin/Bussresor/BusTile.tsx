import { cn } from "~/lib/utils";
import { busLabel, isFull, type AdminBus } from "~/utils/adminTrips";

export const SeatBar = ({
  taken,
  seats,
  className
}: {
  taken: number;
  seats: number;
  className?: string;
}) => {
  const full = seats > 0 && taken >= seats;
  const percent = seats > 0 ? Math.min(100, (taken / seats) * 100) : 0;
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-slate-700", className)}>
      <div
        className={cn("h-full rounded-full", full ? "bg-orange-500" : "bg-blue-500")}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
};

export const BusTileContent = ({
  bus
}: {
  bus: Pick<AdminBus, "name" | "seats" | "passengers" | "cancelled">;
}) => {
  const full = !bus.cancelled && isFull(bus);
  const percent =
    bus.cancelled || bus.seats <= 0 ? 0 : Math.min(100, (bus.passengers / bus.seats) * 100);
  return (
    <>
      <span className="block text-xs text-slate-400">{bus.name}</span>
      <span
        className={cn(
          "block text-lg font-semibold",
          full && "text-orange-300",
          bus.cancelled && "text-red-400"
        )}
      >
        {busLabel(bus)}
      </span>
      <span className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-slate-700">
        <span
          className={cn("block h-full rounded-full", full ? "bg-orange-500" : "bg-blue-500")}
          style={{ width: `${percent}%` }}
        />
      </span>
    </>
  );
};
