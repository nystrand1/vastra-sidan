import { captureException } from "@sentry/nextjs";
import { useState } from "react";
import toast from "react-hot-toast";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { api } from "~/utils/api";
import { isFull, type AdminBus } from "~/utils/adminTrips";
import { BusTileContent } from "./BusTile";

export const PassengerBusPicker = ({
  participantId,
  currentBusId,
  buses,
  onChanged
}: {
  participantId: string;
  currentBusId: string | null;
  buses: AdminBus[];
  onChanged: () => Promise<unknown>;
}) => {
  const [pickedBus, setPickedBus] = useState<string | null>(null);
  const { mutateAsync: changeBus, isPending } = api.admin.changeBus.useMutation();

  const selectedBus = pickedBus ?? currentBusId;
  const selected = buses.find((bus) => bus.id === selectedBus);
  const hasChangedBus = selectedBus !== null && selectedBus !== currentBusId;

  const handleChangeBus = async () => {
    if (!selectedBus || !hasChangedBus) return;

    const toastId = toast.loading("Byter buss...");

    try {
      await changeBus({ participantId, busId: selectedBus });
      toast.success("Bussbyte klart!", { id: toastId });
      await onChanged();
      setPickedBus(null);
    } catch (e) {
      captureException(e);
      toast.error("Något gick fel, kontakta styrelsen", { id: toastId });
      console.error(e);
    }
  };

  return (
    <section
      aria-labelledby="passenger-bus-heading"
      className="flex flex-col gap-4 rounded-xl border border-slate-700 bg-slate-800 p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h3 id="passenger-bus-heading" className="text-xl font-semibold">
          Buss
        </h3>
        <span className="text-sm text-slate-400">Fulla bussar går inte att välja</span>
      </div>
      <fieldset className="min-w-0">
        <legend className="sr-only">Välj buss</legend>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
          {buses.map((bus) => {
            const disabled = isFull(bus) && bus.id !== currentBusId;
            const checked = bus.id === selectedBus;
            return (
              <label
                key={bus.id}
                className={cn(
                  "relative block rounded-md border p-2 text-left has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-blue-400",
                  checked ? "border-blue-500 bg-slate-700" : "border-slate-700 bg-slate-900",
                  disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-slate-700"
                )}
              >
                <input
                  type="radio"
                  name="bus"
                  value={bus.id}
                  checked={checked}
                  disabled={disabled}
                  onChange={() => setPickedBus(bus.id)}
                  className="sr-only"
                />
                <BusTileContent bus={bus} />
              </label>
            );
          })}
        </div>
      </fieldset>
      <Button
        type="button"
        size="lg"
        className="md:w-fit"
        disabled={!hasChangedBus || isPending}
        onClick={handleChangeBus}
      >
        {hasChangedBus && selected ? `Byt till ${selected.name}` : "Byt buss"}
      </Button>
    </section>
  );
};
