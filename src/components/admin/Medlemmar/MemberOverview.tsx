import { type ReactNode } from "react";
import type { MembershipType } from "~/generated/prisma/browser";
import { cn } from "~/lib/utils";
import type { MemberListRow } from "~/server/utils/admin/memberList";
import { TYPE_ORDER, typeLabel } from "~/utils/adminMembers";

export type TypeFilter = MembershipType | "ALL";

const DOT: Record<TypeFilter, string> = {
  ALL: "bg-slate-400",
  REGULAR: "bg-blue-400",
  YOUTH: "bg-orange-400",
  FAMILY: "bg-teal-400",
  HONORARY: "bg-yellow-400"
};

export const MemberOverview = ({
  rows,
  viewLabel,
  type,
  onTypeChange,
  children
}: {
  rows: MemberListRow[];
  viewLabel: string;
  type: TypeFilter;
  onTypeChange: (type: TypeFilter) => void;
  children?: ReactNode;
}) => {
  const families = rows.filter((row) => row.type === "FAMILY" && row.isFamilyOwner).length;
  const tiles: { value: TypeFilter; label: string; count: number; sub?: string }[] = [
    { value: "ALL", label: "Alla", count: rows.length },
    ...TYPE_ORDER.map((t) => ({
      value: t,
      label: typeLabel(t),
      count: rows.filter((row) => row.type === t).length,
      sub: t === "FAMILY" ? (families === 1 ? "1 familj" : `${families} familjer`) : undefined
    }))
  ];

  return (
    <section
      aria-labelledby="member-overview-heading"
      className="flex flex-col gap-4 rounded-xl bg-slate-800 p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="member-overview-heading" className="text-xl font-semibold">
          {rows.length === 1 ? "1 medlem" : `${rows.length} medlemmar`}
        </h3>
        <span className="text-sm text-slate-400">{viewLabel}</span>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2">
        {tiles.map((tile) => {
          const selected = type === tile.value;
          return (
            <li key={tile.value}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => onTypeChange(tile.value)}
                className={cn(
                  "flex w-full flex-col gap-0.5 rounded-md border p-2 text-left hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400",
                  selected ? "border-blue-500 bg-slate-700" : "border-slate-700 bg-slate-900"
                )}
              >
                <span className="flex items-center gap-2 text-sm">
                  <span aria-hidden className={cn("h-2 w-2 rounded-full", DOT[tile.value])} />
                  {tile.label}
                </span>
                <span className="text-xl font-semibold">{tile.count}</span>
                {tile.sub && <span className="text-xs text-slate-400">{tile.sub}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-slate-400">Klicka på en typ för att bara visa dem.</p>
      {children && (
        <div className="flex flex-col gap-2 border-t border-slate-600 pt-4 md:hidden">
          {children}
        </div>
      )}
    </section>
  );
};
