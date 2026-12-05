import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "~/lib/utils";
import { type RewindCard } from "./RewindCards";
import { type RewindTheme } from "./theme";

/** Full-height cards side by side, swiped with CSS scroll snap, with dots and arrow buttons. */
export const RewindDeck = ({ cards, theme }: { cards: RewindCard[]; theme: RewindTheme }) => {
  const track = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);

  const goTo = useCallback(
    (index: number) => {
      const el = track.current;
      if (!el) return;
      const target = Math.max(0, Math.min(cards.length - 1, index));
      el.scrollTo({ left: target * el.clientWidth, behavior: "smooth" });
    },
    [cards.length]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") goTo(current + 1);
      if (e.key === "ArrowLeft") goTo(current - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, goTo]);

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
      <div className="flex gap-1" aria-hidden>
        {cards.map((card, i) => (
          <div key={card.key} className={cn("h-1 flex-1 rounded-full", i <= current ? "bg-white" : "bg-white/30")} />
        ))}
      </div>
      <div
        ref={track}
        onScroll={(e) => setCurrent(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        className="flex h-[70vh] min-h-[28rem] snap-x snap-mandatory overflow-x-auto rounded-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {cards.map((card) => (
          <section
            key={card.key}
            className={cn(
              "relative flex w-full shrink-0 snap-center flex-col items-center justify-center gap-6 p-8 text-center",
              theme.background
            )}
          >
            {card.content}
            {card.footnote && (
              <p className="absolute inset-x-6 bottom-5 text-xs leading-snug text-white/60">{card.footnote}</p>
            )}
          </section>
        ))}
      </div>
      <div className="flex justify-between">
        <button
          type="button"
          onClick={() => goTo(current - 1)}
          disabled={current === 0}
          className="rounded-md px-4 py-2 disabled:opacity-30"
        >
          ← Föregående
        </button>
        <span className="py-2 text-sm text-white/70">
          {current + 1} / {cards.length}
        </span>
        <button
          type="button"
          onClick={() => goTo(current + 1)}
          disabled={current === cards.length - 1}
          className="rounded-md px-4 py-2 disabled:opacity-30"
        >
          Nästa →
        </button>
      </div>
    </div>
  );
};
