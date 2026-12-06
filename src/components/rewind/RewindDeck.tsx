import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type TouchEvent } from "react";
import { cn } from "~/lib/utils";
import styles from "./rewind.module.css";
import { SpinDelay } from "./RewindVisuals";
import { Ticket, TICKET_H, TICKET_W, type RewindCard } from "./Ticket";

const SPIN_OUT_MS = 700;
// Small screens get a smaller ticket, but not so small it cannot be read: below this the page scrolls
const MIN_SCALE = 0.78;
const MAX_SCALE = 1.1;

/** The scale and top that fit the ticket into its box, re-measured when the screen changes size */
const useFit = () => {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, top: 0 });
  // The deck renders only in the browser, once the rewind has loaded
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, width / TICKET_W, height / TICKET_H));
      setFit({ scale, top: Math.max(0, (height - TICKET_H * scale) / 2) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { box, ...fit };
};

interface DeckState {
  index: number;
  /** The card spinning away, until its spin ends */
  leaving: number | null;
  /** 1 forward, -1 back */
  dir: number;
  /** Counts moves, so each one remounts the cards and restarts their animations */
  move: number;
}

/**
 * The rewind's cards as match tickets, one at a time: tap the right of the card (or swipe left, or press →)
 * for the next, the left third for the previous. The ticket spins round to show the next card.
 */
export const RewindDeck = ({ cards }: { cards: RewindCard[] }) => {
  const [state, setState] = useState<DeckState>({ index: 0, leaving: null, dir: 1, move: 0 });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  // The deck only renders in the browser, once the rewind has loaded
  const [reducedMotion] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  const { box, scale, top } = useFit();

  useEffect(() => () => clearTimeout(timer.current), []);

  const go = useCallback(
    (dir: number) => {
      setState((s) => {
        const index = Math.max(0, Math.min(cards.length - 1, s.index + dir));
        if (index === s.index) return s;
        return { index, leaving: reducedMotion ? null : s.index, dir, move: s.move + 1 };
      });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setState((s) => ({ ...s, leaving: null })), SPIN_OUT_MS);
    },
    [cards.length, reducedMotion]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (swiped.current) {
      swiped.current = false;
      return;
    }
    // Links and buttons on a card (sharing, the away trips page) work as usual
    if ((e.target as HTMLElement).closest("a, button")) return;
    const box = e.currentTarget.getBoundingClientRect();
    go(e.clientX - box.left < box.width / 3 ? -1 : 1);
  };

  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0]!;
    touch.current = { x: t.clientX, y: t.clientY };
    swiped.current = false;
  };

  const onTouchEnd = (e: TouchEvent) => {
    const start = touch.current;
    const t = e.changedTouches[0];
    touch.current = null;
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(t.clientY - start.y)) {
      swiped.current = true;
      go(dx < 0 ? 1 : -1);
    }
  };

  const { index, leaving, dir, move } = state;
  const spinning = move > 0 && !reducedMotion;
  const enter = move === 0 ? styles.first : dir > 0 ? styles.inR : styles.inL;

  return (
    // Edge to edge on phones; the stage fills the screen below the site's menu, up to 700px
    <div className="-mx-4 sm:mx-auto sm:w-full sm:max-w-[420px]">
      <div
        className={cn(styles.stage, "relative cursor-pointer select-none overflow-hidden text-white sm:rounded-2xl")}
        onClick={onClick}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div className={cn(styles.stripes, "absolute inset-0")} aria-hidden />
        <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/55 via-zinc-950/20 to-zinc-950/75" aria-hidden />
        <div className="absolute inset-x-4 top-3 z-10 flex gap-1" aria-hidden>
          {cards.map((card, i) => (
            <div key={card.key} className="h-1 flex-1 overflow-hidden bg-white/30">
              {i < index && <div className="h-1 bg-yellow-400" />}
              {i === index && <div key={move} className={cn(styles.progress, "h-1 bg-yellow-400")} />}
            </div>
          ))}
        </div>
        <p className="absolute right-5 top-[22px] z-10 m-0 text-[13px] font-bold leading-none text-white/75" aria-live="polite">
          {index + 1} / {cards.length}
        </p>
        {/* The ticket is laid out at one size and scaled to fit, so it looks the same on every screen */}
        <div ref={box} className="absolute inset-x-4 bottom-[68px] top-11">
          <div
            className={cn(styles.scaler, "absolute left-1/2")}
            style={{ width: TICKET_W, height: TICKET_H, top, transform: `translateX(-50%) scale(${scale})` }}
          >
            {leaving !== null && cards[leaving] && (
              <SpinDelay.Provider value={null}>
                <Ticket
                  key={`out-${move}`}
                  card={cards[leaving]}
                  className={cn(dir > 0 ? styles.outL : styles.outR, styles.leaving, "z-[1]")}
                />
              </SpinDelay.Provider>
            )}
            <SpinDelay.Provider value={spinning ? SPIN_OUT_MS : 0}>
              <Ticket key={`in-${move}`} card={cards[index]!} className={cn(enter, spinning && styles.spinning, "z-[2]")} />
            </SpinDelay.Provider>
          </div>
        </div>
        <div className="absolute inset-x-4 bottom-3 z-10">
          {cards[index]!.action ??
            (index === 0 && cards.length > 1 && (
              <p className="m-0 py-3 text-center text-sm font-semibold text-white/85">Tryck eller svep för att se ditt år →</p>
            ))}
        </div>
        <div className="absolute bottom-2 left-2 z-10 flex gap-2">
          <button type="button" onClick={() => go(-1)} className="sr-only focus:not-sr-only focus:rounded focus:bg-white focus:px-3 focus:py-1 focus:text-black">
            Föregående
          </button>
          <button type="button" onClick={() => go(1)} className="sr-only focus:not-sr-only focus:rounded focus:bg-white focus:px-3 focus:py-1 focus:text-black">
            Nästa
          </button>
        </div>
      </div>
    </div>
  );
};
