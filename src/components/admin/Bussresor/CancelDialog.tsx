import { captureException } from "@sentry/nextjs";
import { TRPCClientError } from "@trpc/client";
import { useState } from "react";
import { toast } from "react-hot-toast";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { cn } from "~/lib/utils";
import { type AppRouter } from "~/server/api/root";
import { api } from "~/utils/api";

const travellersText = (n: number) => (n === 1 ? "1 resenär" : `${n} resenärer`);

const startedText = (n: number) =>
  n === 0
    ? "Inställd."
    : `Inställd. ${n} ${n === 1 ? "återbetalning" : "återbetalningar"} startade.`;

/**
 * "Ställ in resa" (no `busId`) or "Ställ in {bus}": asks for a reason and confirmation, then
 * cancels and starts the refunds. The figures are fetched when the dialog opens.
 */
export const CancelDialog = ({
  eventId,
  busId,
  title,
  onDone,
  triggerClassName
}: {
  eventId: string;
  busId?: string;
  /** "Ställ in resa" or "Ställ in Buss 3": the button and the dialog's title */
  title: string;
  onDone: () => Promise<unknown>;
  triggerClassName?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { data, isLoading } = api.admin.getCancellation.useQuery(
    { eventId },
    { enabled: open, staleTime: 0 }
  );
  const cancelBus = api.admin.cancelBus.useMutation();
  const cancelEvent = api.admin.cancelEvent.useMutation();
  const isPending = cancelBus.isPending || cancelEvent.isPending;

  const affected = (data?.toRefund ?? []).filter((bus) => !busId || bus.busId === busId);
  const travellers = affected.reduce((sum, bus) => sum + bus.travellers, 0);
  const amount = affected.reduce((sum, bus) => sum + bus.amount, 0);

  const confirm = async () => {
    const toastId = toast.loading("Ställer in...");
    try {
      const input = { reason: reason.trim() || undefined };
      const { toRefund } = busId
        ? await cancelBus.mutateAsync({ busId, ...input })
        : await cancelEvent.mutateAsync({ eventId, ...input });
      toast.success(startedText(toRefund), { id: toastId });
      setOpen(false);
      setReason("");
    } catch (e) {
      const isRejected =
        e instanceof TRPCClientError &&
        (e as TRPCClientError<AppRouter>).data?.code === "BAD_REQUEST";
      if (!isRejected) captureException(e);
      toast.error(isRejected ? e.message : "Något gick fel, försök igen", { id: toastId });
    } finally {
      await onDone();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="destructive" className={cn("h-11 w-fit", triggerClassName)}>
          {title}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {isLoading
              ? "Räknar..."
              : `${travellersText(travellers)} får tillbaka totalt ${amount} kr, Stripe-avgiften inräknad. Det går inte att ångra.`}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`cancel-reason-${busId ?? eventId}`}>Anledning (valfritt)</Label>
          <Input
            id={`cancel-reason-${busId ?? eventId}`}
            value={reason}
            maxLength={190}
            placeholder="T.ex. För få anmälda"
            onChange={(e) => setReason(e.target.value)}
            className="h-11"
          />
          <p className="text-sm text-slate-400">Står i mejlet och notisen till resenärerna.</p>
        </div>
        <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
          <Button
            type="button"
            variant="outline"
            className="h-11 md:w-fit"
            disabled={isPending}
            onClick={() => setOpen(false)}
          >
            Avbryt
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="h-11 md:w-fit"
            disabled={isPending || isLoading}
            onClick={() => void confirm()}
          >
            Ställ in
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
