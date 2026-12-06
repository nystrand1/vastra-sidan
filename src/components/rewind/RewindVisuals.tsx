import { createContext, useContext, useEffect, useState } from "react";
import { cn } from "~/lib/utils";
import { REWIND_ORIGIN } from "~/utils/rewindAssumptions";
import { formatNumber } from "./copy";
import styles from "./rewind.module.css";
import { type RewindData } from "./RewindCards";
import { BLUE, RED } from "./Ticket";

/**
 * How long the card shown waits for its spin before animating, in ms (0 for the first card); null on
 * the card spinning away, which shows everything as it was.
 */
export const SpinDelay = createContext<number | null>(0);

const delay = (ms: number) => ({ animationDelay: `calc(var(--d) + ${Math.round(ms)}ms)` });

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A number that counts up from 0 once the ticket has landed. */
export const CountUp = ({ value, after = 400 }: { value: number; after?: number }) => {
  const spin = useContext(SpinDelay);
  const still = spin === null || prefersReducedMotion();
  const wait = (spin ?? 0) + after;
  const [shown, setShown] = useState(() => (still ? value : 0));
  useEffect(() => {
    if (still) return;
    let frame = 0;
    const start = performance.now() + wait;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 1100));
      setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, wait, still]);
  return <>{formatNumber(shown)}</>;
};

const MAP_W = 270;
const MAP_H = 230;
const PAD = 16;
const LABEL_H = 13;
// Bold 11px text, about this wide per character
const CHAR_W = 6.7;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const BIG_CITIES = ["Stockholm", "Göteborg", "Malmö"];

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Routes from Uppsala to every city the user went to, drawn one after another. */
export const RewindMap = ({ destinations }: { destinations: RewindData["destinations"] }) => {
  const points = [REWIND_ORIGIN, ...destinations];
  // Longitude shrinks with latitude: about 0.5 around southern Sweden
  const squeeze = Math.cos((points.reduce((sum, p) => sum + p.lat, 0) / points.length) * (Math.PI / 180));
  const xs = points.map((p) => p.lng * squeeze);
  const ys = points.map((p) => -p.lat);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((MAP_W - 2 * PAD) / (maxX - minX || 1), (MAP_H - 2 * PAD) / (maxY - minY || 1));
  const offX = (MAP_W - (maxX - minX) * scale) / 2;
  const offY = (MAP_H - (maxY - minY) * scale) / 2;
  const at = (p: { lat: number; lng: number }) => ({
    x: offX + (p.lng * squeeze - minX) * scale,
    y: offY + (-p.lat - minY) * scale
  });
  const home = at(REWIND_ORIGIN);
  const step = 1400 / Math.max(1, destinations.length);
  const stops = destinations.map((d) => ({ ...d, ...at(d) }));

  // Cities that would sit on top of each other (Stockholm and Solna) share one label
  const groups: (typeof stops)[] = [];
  for (const stop of stops) {
    const near = groups.find((g) => Math.hypot(g[0]!.x - stop.x, g[0]!.y - stop.y) < 18);
    if (near) near.push(stop);
    else groups.push([stop]);
  }
  // Each label goes beside its dot where it covers no dot and no label placed before: Uppsala's first
  const placed: Box[] = [
    { x: home.x - 30, y: home.y - 27, w: 60, h: LABEL_H },
    { x: home.x - 11, y: home.y - 11, w: 22, h: 22 },
    ...stops.map((p) => ({ x: p.x - 6, y: p.y - 6, w: 12, h: 12 }))
  ];
  // The most visited first; on a crowded map a label with no free spot is left out rather than covering another
  const byTrips = [...groups].sort((a, b) => b.reduce((n, g) => n + g.trips, 0) - a.reduce((n, g) => n + g.trips, 0));
  const labels = byTrips.flatMap((group) => {
    const [first] = group;
    // Named after the city with the most trips, or the bigger city: Stockholm, not Solna
    const main = group.reduce((a, b) =>
      b.trips > a.trips || (b.trips === a.trips && BIG_CITIES.includes(b.city) && !BIG_CITIES.includes(a.city)) ? b : a
    );
    const trips = group.reduce((sum, g) => sum + g.trips, 0);
    const opponents = group.flatMap((g) => g.opponents);
    const text = trips === 1 && opponents.length === 1 ? opponents[0]! : `${main.city} ×${trips}`;
    const w = text.length * CHAR_W;
    const beside = (dy: number) => {
      const y = first!.y - LABEL_H / 2 + dy;
      return [
        { x: first!.x + 9, y, anchor: "start" as const },
        { x: first!.x - 9 - w, y, anchor: "end" as const }
      ];
    };
    // Above or below the dot, kept inside the margins
    const centred = (y: number) => ({
      x: Math.min(MAP_W + 14 - w, Math.max(-14, first!.x - w / 2)),
      y,
      anchor: "start" as const
    });
    const candidates = [
      ...beside(0),
      centred(first!.y - 8 - LABEL_H),
      centred(first!.y + 8),
      centred(first!.y + 8 + LABEL_H),
      ...[-LABEL_H, LABEL_H, 2 * LABEL_H].flatMap(beside)
    ];
    // Labels may reach into the ticket's margins
    const fits = (c: (typeof candidates)[number]) => c.x >= -14 && c.x + w <= MAP_W + 14;
    const spot = candidates.find((c) => fits(c) && !placed.some((p) => overlaps(p, { x: c.x, y: c.y, w, h: LABEL_H })));
    if (!spot) return [];
    placed.push({ x: spot.x, y: spot.y, w, h: LABEL_H });
    const x = spot.anchor === "start" ? spot.x : spot.x + w;
    // A label pushed away from its dot gets a thin line to it
    const near = {
      x: Math.min(Math.max(first!.x, spot.x), spot.x + w),
      y: Math.min(Math.max(first!.y, spot.y), spot.y + LABEL_H)
    };
    const leader = Math.hypot(near.x - first!.x, near.y - first!.y) > 12 ? near : null;
    return [{ text, x, y: spot.y + LABEL_H - 3, anchor: spot.anchor, city: first!.city, dot: first!, leader }];
  });
  const labelDelay = (city: string) => 500 + stops.findIndex((s) => s.city === city) * step + 850;

  return (
    <svg
      viewBox={`0 0 ${MAP_W} ${MAP_H}`}
      width={MAP_W}
      height={MAP_H}
      className="max-w-full self-center overflow-visible"
      role="img"
      aria-label={`Karta: ${destinations.map((d) => d.city).join(", ")}`}
    >
      {stops.map((p, k) => {
        const dx = p.x - home.x;
        const dy = p.y - home.y;
        const c = { x: home.x + dx / 2 - dy * 0.2, y: home.y + dy / 2 + dx * 0.2 };
        const start = 500 + k * step;
        return (
          <g key={p.city}>
            <path className={styles.route} d={`M${home.x} ${home.y} Q${c.x} ${c.y} ${p.x} ${p.y}`} style={delay(start)} />
            <circle className={styles.pop} cx={p.x} cy={p.y} r={5} fill="#111" style={delay(start + 800)} />
          </g>
        );
      })}
      {labels.map((l) => (
        <g key={l.city} className={styles.pop} style={delay(labelDelay(l.city))}>
          {l.leader && <line x1={l.dot.x} y1={l.dot.y} x2={l.leader.x} y2={l.leader.y} stroke="#111" strokeWidth={1} />}
          <text x={l.x} y={l.y} textAnchor={l.anchor} fontSize={11} fontWeight={800} fill="#111">
            {l.text}
          </text>
        </g>
      ))}
      <circle cx={home.x} cy={home.y} r={10} fill="none" stroke={BLUE} strokeWidth={3} />
      <circle cx={home.x} cy={home.y} r={5} fill={BLUE} />
      <text x={home.x} y={home.y - 17} textAnchor="middle" fontSize={11} fontWeight={900} fill={BLUE}>
        {REWIND_ORIGIN.city}
      </text>
    </svg>
  );
};

const RESULT_LETTER = { won: "V", drawn: "O", lost: "F" } as const;

const ResultBadge = ({ result, size }: { result: keyof typeof RESULT_LETTER; size: number }) => (
  <span
    className={cn(
      "flex shrink-0 items-center justify-center text-xs font-extrabold",
      result === "drawn" ? "border-2 border-zinc-900 text-zinc-900" : "text-white"
    )}
    style={{ width: size, height: size, background: result === "won" ? BLUE : result === "lost" ? RED : undefined }}
    aria-label={{ won: "Vinst", drawn: "Oavgjort", lost: "Förlust" }[result]}
  >
    {RESULT_LETTER[result]}
  </span>
);

/** Results in one competition: a list with names for a few matches, a grid of abbreviations for more. */
export const Results = ({ results }: { results: RewindData["results"][number]["matches"] }) => {
  if (results.length <= 6) {
    return (
      <div className="flex flex-col">
        {results.map((r, k) => (
          <div key={k} className={cn(styles.ink, "flex items-center gap-3 border-b border-black/10 py-1.5")} style={delay(350 + k * 140)}>
            <ResultBadge result={r.result} size={24} />
            <span className="flex-1 truncate text-[15px] font-bold">{r.opponent}</span>
            <span className={cn(styles.display, "text-xl")}>
              {r.siriusGoals}–{r.opponentGoals}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-5 gap-2">
      {results.map((r, k) => (
        <div key={k} className={cn(styles.ink, "flex flex-col items-center gap-0.5")} style={delay(350 + k * 70)}>
          <span className="text-[10px] font-extrabold tracking-[0.06em] text-zinc-600" title={r.opponent}>
            {r.abbreviation}
          </span>
          <ResultBadge result={r.result} size={28} />
          <span className={cn(styles.display, "text-[15px]")}>
            {r.siriusGoals}–{r.opponentGoals}
          </span>
        </div>
      ))}
    </div>
  );
};

/** Trips per month, in the season's order, as bars that grow in one after another. */
export const MonthBars = ({ perMonth, monthOrder }: { perMonth: number[]; monthOrder: number[] }) => {
  const most = Math.max(1, ...perMonth);
  return (
    <div className="flex h-[170px] items-end gap-[5px]" aria-hidden>
      {monthOrder.map((month, k) => {
        const trips = perMonth[month]!;
        return (
          <div key={month} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="text-xs font-extrabold">{trips > 0 ? trips : ""}</span>
            {trips > 0 && (
              <div
                className={cn(styles.grow, "w-full")}
                style={{ height: Math.round((trips / most) * 120), background: BLUE, ...delay(300 + k * 70) }}
              />
            )}
            <span className="text-[11px] font-bold text-zinc-500">{MONTH_LETTERS[month]}</span>
          </div>
        );
      })}
    </div>
  );
};

const MONTH_LETTERS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
