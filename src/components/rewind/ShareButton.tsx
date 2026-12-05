import { useState } from "react";
import { toast } from "react-hot-toast";
import { type Sport } from "~/generated/prisma/browser";

const FILE_NAME = "aret-som-gatt.png";

/**
 * Shares the summary image through the phone's share sheet (to stories, chats...), or downloads it where the
 * browser can't share files.
 */
export const ShareButton = ({ sport, period }: { sport: Sport; period: string }) => {
  const [busy, setBusy] = useState(false);

  const share = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/rewind/share-image?${new URLSearchParams({ sport, period }).toString()}`);
      if (!res.ok) throw new Error(`share image: ${res.status}`);
      const blob = await res.blob();
      const file = new File([blob], FILE_NAME, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: "Året som gått med Västra Sidan" });
        } catch (e) {
          // Closing the share sheet is not an error
          if ((e as Error).name !== "AbortError") throw e;
        }
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = FILE_NAME;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Kunde inte skapa bilden. Försök igen.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void share()}
      disabled={busy}
      className="rounded-md bg-white px-5 py-3 font-semibold text-black disabled:opacity-60"
    >
      {busy ? "Skapar bild..." : "Dela ditt år"}
    </button>
  );
};
