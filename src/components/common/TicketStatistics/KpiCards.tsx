import { cn } from "~/lib/utils";
import type { RouterOutputs } from "~/utils/api";
import { formatDaysLeft, formatNumber, formatSigned } from "./format";

type Overview = NonNullable<RouterOutputs["public"]["getTicketOverview"]>;

export const Kpi = ({
  label,
  value,
  note,
  valueClassName = ""
}: {
  label: string;
  value: string;
  note?: string;
  valueClassName?: string;
}) => (
  <div className="flex flex-col gap-1.5 rounded-xl border border-slate-700 bg-slate-800 p-4">
    <span className="text-sm text-slate-400">{label}</span>
    <span
      className={cn("text-3xl font-extrabold tabular-nums", valueClassName)}
    >
      {value}
    </span>
    {note && <span className="text-sm text-slate-400">{note}</span>}
  </div>
);

export const KpiCards = ({ overview }: { overview: Overview }) => {
  const {
    game,
    sold,
    lastDay,
    lastWeek,
    previous,
    refDaysLeft,
    lastWeekShare
  } = overview;
  const atKickoff = !game.upcoming;
  const daysLeft = Math.round(refDaysLeft ?? 0);
  const prevAt = previous?.soldAtSameTime ?? null;
  const vsPrevious = sold !== null && prevAt ? (sold - prevAt) / prevAt : null;
  const season = new Date(game.kickoff).getUTCFullYear();

  const previousNote = !game.isLeague
    ? "Jämförs bara för seriematcher"
    : !previous
      ? "Ingen tidigare seriematch med biljettdata"
      : prevAt === null
        ? `${previous.opponent} spårades inte så tidigt`
        : `${previous.opponent} hade ${formatNumber(prevAt)} ${atKickoff ? "vid avspark" : "vid samma läge"}`;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Kpi
        label="Sålda biljetter"
        value={sold === null ? "–" : formatNumber(sold)}
        note={
          atKickoff
            ? "vid avspark"
            : `hittills, ${formatDaysLeft(refDaysLeft ?? 0)} före avspark`
        }
      />
      <Kpi
        label={atKickoff ? "Sista dygnet före match" : "Senaste dygnet"}
        value={lastDay === null ? "–" : formatSigned(lastDay)}
        valueClassName="text-green-300"
        note={
          lastWeek === null
            ? "Mindre än en veckas data"
            : `${formatSigned(lastWeek)} ${atKickoff ? "sista veckan" : "senaste 7 dagarna"}`
        }
      />
      <Kpi
        label="Mot förra seriematchen"
        value={
          vsPrevious === null
            ? "–"
            : `${vsPrevious < 0 ? "−" : "+"}${Math.abs(Math.round(vsPrevious * 100))} %`
        }
        valueClassName="text-orange-300"
        note={previousNote}
      />
      <Kpi
        label={atKickoff ? "Matchen" : "Dagar kvar"}
        value={
          atKickoff ? "Spelad" : daysLeft === 0 ? "Idag" : String(daysLeft)
        }
        note={
          lastWeekShare === null
            ? undefined
            : `Seriematcher ${season}: median ${Math.round(lastWeekShare * 100)} % av biljetterna säljs sista veckan`
        }
      />
    </div>
  );
};
