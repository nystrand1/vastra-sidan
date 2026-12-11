import { captureException } from "@sentry/nextjs";
import { toast } from "react-hot-toast";
import { Button } from "~/components/ui/button";
import { api, type RouterOutputs } from "~/utils/api";

type Refunds = RouterOutputs["admin"]["getCancellation"]["refunds"];

/**
 * "Återbetalningar": the refunds for a trip's cancelled buses. The passenger list counts only
 * travellers who haven't been refunded, so after a cancellation they leave it; this card is
 * where the admin sees how the refunds went, and retries the ones that failed.
 */
export const TripRefunds = ({
  eventId,
  refunds,
  onRetried
}: {
  eventId: string;
  refunds: Refunds;
  onRetried: () => Promise<unknown>;
}) => {
  const retry = api.admin.retryCancellationRefunds.useMutation();

  const handleRetry = async () => {
    const toastId = toast.loading("Försöker igen...");
    try {
      const { toRefund } = await retry.mutateAsync({ eventId });
      toast.success(
        toRefund === 1 ? "1 återbetalning startade." : `${toRefund} återbetalningar startade.`,
        { id: toastId }
      );
    } catch (e) {
      captureException(e);
      toast.error("Något gick fel, försök igen", { id: toastId });
    } finally {
      await onRetried();
    }
  };

  return (
    <section
      aria-labelledby="trip-refunds-heading"
      className="flex flex-col gap-3 rounded-xl bg-slate-800 p-4"
    >
      <h3 id="trip-refunds-heading" className="text-xl font-semibold">
        Återbetalningar
      </h3>
      <p className="text-sm">
        {refunds.done} återbetalda · {refunds.pending} på väg · {refunds.left} kvar
      </p>
      {refunds.running && <p className="text-sm text-slate-400">Pågår…</p>}
      {!refunds.running && refunds.left > 0 && (
        <Button
          type="button"
          variant="outline"
          className="h-11"
          disabled={retry.isPending}
          onClick={() => void handleRetry()}
        >
          Försök igen
        </Button>
      )}
    </section>
  );
};
