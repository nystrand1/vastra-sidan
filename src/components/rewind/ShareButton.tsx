import { Share2 } from "lucide-react";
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
      className="mx-auto flex items-center justify-center gap-2 rounded-full bg-yellow-400 px-6 py-2.5 text-[15px] font-extrabold text-zinc-900 disabled:opacity-60"
    >
      <Share2 className="h-4 w-4" aria-hidden />
      {busy ? "Skapar bild..." : "Dela ditt år"}
    </button>
  );
};
