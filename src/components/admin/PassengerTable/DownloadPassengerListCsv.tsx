import { DownloadIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "react-hot-toast";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { api, type RouterOutputs } from "~/utils/api";
import { buildPassengerCsv, downloadCsv } from "~/utils/passengerCsv";

type Passengers = RouterOutputs["admin"]["getEvent"]["participants"];

export const DownloadPassengerListCsv = ({
  eventId,
  title,
  passengers,
  className
}: {
  eventId: string;
  title: string;
  passengers?: Passengers;
  className?: string;
}) => {
  const utils = api.useUtils();
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    try {
      let list = passengers;
      if (!list) {
        setLoading(true);
        list = (await utils.admin.getEvent.fetch({ id: eventId })).participants;
      }
      downloadCsv(buildPassengerCsv(list), `${title}-passagerarlista.csv`);
    } catch {
      toast.error("Något gick fel, försök igen!");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      className={cn("h-11 w-fit", className)}
      disabled={loading}
      onClick={() => void handleClick()}
    >
      <DownloadIcon className="h-4 w-4" />
      {loading ? "Laddar ner…" : "Ladda ner passagerarlista"}
    </Button>
  );
};
