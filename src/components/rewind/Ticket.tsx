import { type LucideIcon } from "lucide-react";
import { type CSSProperties, type ReactNode } from "react";
import { cn } from "~/lib/utils";
import styles from "./rewind.module.css";

/** One card of the rewind, drawn as a match ticket: header, the card's story, a stub of small facts. */
export interface RewindCard {
  key: string;
  /** Small heading next to the logo */
  kicker: string;
  icon: LucideIcon;
  content: ReactNode;
  /** Small facts on the ticket's stub, below the perforation */
  stub?: { label: string; value: ReactNode }[];
  /** A button under the ticket, e.g. sharing */
  action?: ReactNode;
  /** A rubber stamp across the ticket ("Legend!"), placed where the card leaves room */
  stamp?: { text: string; color: string; style: CSSProperties };
  /** Small print under the card's story, e.g. what an estimate assumes */
  footnote?: ReactNode;
}

/** The ticket's size as laid out; the deck scales it to fit the screen */
export const TICKET_W = 340;
export const TICKET_H = 560;

export const BLUE = "#1d4ed8";
export const RED = "#dc2626";
export const GOLD = "#ca8a04";

/** A headline figure in the display face */
export const Big = ({ children, size, color = BLUE }: { children: ReactNode; size: number; color?: string }) => (
  <p className={cn(styles.display, "m-0 [overflow-wrap:anywhere]")} style={{ fontSize: size, color }}>
    {children}
  </p>
);

/** A figure followed by its unit in black: "15 bortaresor" */
export const BigWith = ({ value, unit, size = 50 }: { value: ReactNode; unit: string; size?: number }) => (
  <p className={cn(styles.display, "m-0")} style={{ fontSize: size, color: BLUE }}>
    {value} <span className="text-zinc-900">{unit}</span>
  </p>
);

export const Lead = ({ children }: { children: ReactNode }) => <p className="m-0 text-[19px] font-bold">{children}</p>;

export const Note = ({ children }: { children: ReactNode }) => (
  <p className="m-0 text-[15px] leading-[1.45] text-zinc-700">{children}</p>
);

const Label = ({ children, className }: { children: ReactNode; className?: string }) => (
  <p className={cn("m-0 text-[10px] font-extrabold uppercase tracking-[0.14em] text-zinc-500", className)}>{children}</p>
);

/** The ticket itself. `className` carries the spin; it is laid out 560px tall, notches on the perforation. */
export const Ticket = ({ card, className, style }: { card: RewindCard; className?: string; style?: CSSProperties }) => {
  const Icon = card.icon;
  return (
    <div
      className={cn(styles.ticket, "absolute inset-x-0 top-0 flex h-[560px] flex-col rounded-[18px] bg-[#f6f4ef] text-zinc-900", className)}
      style={style}
    >
      <div className="flex items-center justify-between px-[22px] pt-5">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small static logo */}
          <img src="/static/logo-144.png" alt="Västra Sidan" width={36} height={36} />
          <Label className="text-blue-700">{card.kicker}</Label>
        </div>
        <Icon className="h-[26px] w-[26px] text-blue-700" strokeWidth={1.8} aria-hidden />
      </div>
      <div className={cn(styles.top, "flex h-[352px] flex-col justify-center gap-3 px-[22px] text-left")}>
        {card.content}
        {card.footnote && <p className="m-0 text-xs leading-snug text-zinc-500">{card.footnote}</p>}
      </div>
      <div className="mx-[22px] border-t-2 border-dashed border-black/20" />
      <div className="flex flex-1 flex-col justify-between px-[22px] pb-5 pt-[18px]">
        <div className="flex justify-between gap-3">
          {card.stub?.map((field, k) => (
            // Labels can repeat: two visits in one year
            <div key={`${k}-${field.label}`} className={cn(styles.field, "flex min-w-0 flex-col gap-[3px]")}>
              <Label>{field.label}</Label>
              <p className={cn("m-0 truncate font-extrabold text-zinc-900", card.stub!.length > 2 ? "text-[15px]" : "text-[17px]")}>
                {field.value}
              </p>
            </div>
          ))}
        </div>
        <div className={cn(styles.barcode, "h-[30px] w-full opacity-85")} aria-hidden />
      </div>
      {card.stamp && (
        <div
          className={cn(
            styles.stamp,
            styles.display,
            "pointer-events-none absolute rounded-[10px] border-4 px-3.5 py-2 text-[34px] uppercase tracking-[0.04em]"
          )}
          style={{ borderColor: card.stamp.color, color: card.stamp.color, ...card.stamp.style }}
        >
          {card.stamp.text}
        </div>
      )}
    </div>
  );
};
