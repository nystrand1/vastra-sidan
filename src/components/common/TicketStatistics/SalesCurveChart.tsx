import { sv } from "date-fns/locale/sv";
import { useState } from "react";
import {
  Area,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import useMediaQuery from "~/hooks/useMediaQuery";
import { cn } from "~/lib/utils";
import { api, type RouterOutputs } from "~/utils/api";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import {
  CHART_DAYS,
  hourlyBeforeKickoff,
  toTimeline
} from "~/utils/ticketSales";
import { formatDaysLeft, formatNumber, SERIES_COLORS } from "./format";
import { GameMultiSelect } from "./GameMultiSelect";

type Overview = NonNullable<RouterOutputs["public"]["getTicketOverview"]>;
type HomeGame = RouterOutputs["public"]["getHomeGames"][number];

const Chip = ({
  color,
  label,
  pressed,
  onClick
}: {
  color: string;
  label: string;
  pressed: boolean;
  onClick?: () => void;
}) => (
  <button
    type="button"
    aria-pressed={pressed}
    onClick={onClick}
    disabled={!onClick}
    className={cn(
      "flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-sm text-slate-50 disabled:cursor-default",
      !pressed && "opacity-50"
    )}
    style={{
      borderColor: color,
      backgroundColor: pressed ? `${color}26` : "transparent"
    }}
  >
    <span className="h-0.5 w-3.5 rounded" style={{ backgroundColor: color }} />
    {label}
  </button>
);

export const SalesCurveChart = ({
  overview,
  homeGames
}: {
  overview: Overview;
  homeGames: HomeGame[];
}) => {
  const narrow = useMediaQuery("(max-width: 640px)");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [extraIds, setExtraIds] = useState<string[]>([]);
  const [now] = useState(() => Date.now());
  const { game, previous, curve, refDaysLeft } = overview;

  const toggle = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Other games the visitor adds, read the same way as the chosen one
  const choosable = homeGames.filter(
    (g) => g.id !== game.id && g.id !== previous?.id
  );
  const extraQueries = api.useQueries((t) =>
    extraIds.map((gameId) => t.public.getTicketStatistics({ gameId }))
  );
  const extras = extraIds.flatMap((id, i) => {
    const records = extraQueries[i]?.data;
    const extraGame = homeGames.find((g) => g.id === id);
    if (!records || !extraGame) return [];
    const hourly = hourlyBeforeKickoff(
      toTimeline(records, extraGame.date, now)
    );
    return [
      {
        id,
        key: `extra:${id}`,
        hourly,
        name: `${extraGame.awayTeam} ${formatSwedishTime(extraGame.date, "d MMM yy", { locale: sv })}`
      }
    ];
  });
  const colorOf = (id: string) =>
    SERIES_COLORS.extra[extraIds.indexOf(id) % SERIES_COLORS.extra.length]!;

  const data = curve.map((point, i) => {
    const row: Record<string, number | null> = { ...point };
    for (const extra of extras) row[extra.key] = extra.hourly[i] ?? null;
    return row;
  });

  const currentName = `${game.awayTeam}${game.upcoming ? " (nu)" : ""}`;
  const previousName = previous
    ? `Förra seriematchen: ${previous.opponent}`
    : "";
  const averageName = `Snitt seriematcher ${new Date(game.kickoff).getUTCFullYear()}`;
  const hasAverage = curve.some((p) => p.average !== null);
  const ticks = narrow ? [14, 10, 6, 0] : [14, 12, 10, 8, 6, 4, 2, 0];

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-slate-700 bg-slate-800 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Sista två veckorna före avspark</h2>
        <div className="flex flex-wrap gap-2">
          <Chip color={SERIES_COLORS.current} label={currentName} pressed />
          {previous && (
            <Chip
              color={SERIES_COLORS.previous}
              label={previousName}
              pressed={!hidden.has("previous")}
              onClick={() => toggle("previous")}
            />
          )}
          {hasAverage && (
            <Chip
              color={SERIES_COLORS.average}
              label={averageName}
              pressed={!hidden.has("average")}
              onClick={() => toggle("average")}
            />
          )}
        </div>
      </div>

      <div className="h-72 w-full sm:h-96">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 8, right: narrow ? 8 : 16, bottom: 0, left: 0 }}
          >
            <XAxis
              dataKey="daysLeft"
              type="number"
              domain={[0, CHART_DAYS]}
              reversed
              ticks={ticks}
              tickFormatter={(d: number) =>
                d === 0 ? (narrow ? "Match" : "Avspark") : `${d} d`
              }
              stroke="#94a3b8"
              fontSize={12}
            />
            <YAxis
              width={narrow ? 44 : 56}
              tickFormatter={(v: number) =>
                narrow && v >= 1000 ? `${v / 1000}k` : formatNumber(v)
              }
              stroke="#94a3b8"
              fontSize={12}
            />
            <Tooltip
              wrapperClassName="!bg-slate-900 rounded-lg"
              contentStyle={{
                backgroundColor: "#0f172a",
                border: "1px solid #475569",
                borderRadius: 8
              }}
              labelStyle={{ color: "#f8fafc", fontWeight: 700 }}
              labelFormatter={(d) => `${formatDaysLeft(d as number)} kvar`}
              formatter={(value, name) => [formatNumber(value as number), name]}
            />
            {hasAverage && (
              <Line
                dataKey="average"
                name={averageName}
                stroke={SERIES_COLORS.average}
                strokeWidth={2}
                strokeDasharray="2 5"
                dot={false}
                connectNulls
                hide={hidden.has("average")}
                isAnimationActive={false}
              />
            )}
            {previous && (
              <Line
                dataKey="previous"
                name={previous.opponent}
                stroke={SERIES_COLORS.previous}
                strokeWidth={2.5}
                strokeDasharray="8 6"
                dot={false}
                hide={hidden.has("previous")}
                isAnimationActive={false}
              />
            )}
            {extras.map((extra) => (
              <Line
                key={extra.key}
                dataKey={extra.key}
                name={extra.name}
                stroke={colorOf(extra.id)}
                strokeWidth={2.5}
                dot={false}
                isAnimationActive={false}
              />
            ))}
            <Area
              dataKey="current"
              name={game.awayTeam}
              stroke={SERIES_COLORS.current}
              strokeWidth={3.5}
              fill={SERIES_COLORS.current}
              fillOpacity={0.16}
              dot={false}
              isAnimationActive={false}
            />
            {game.upcoming &&
              refDaysLeft !== null &&
              refDaysLeft <= CHART_DAYS && (
                <ReferenceLine
                  x={refDaysLeft}
                  stroke="#e2e8f0"
                  strokeDasharray="3 4"
                  label={{
                    value: "Idag",
                    position: "insideTopRight",
                    fill: "#e2e8f0",
                    fontSize: 12
                  }}
                />
              )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {extras.map((extra) => (
          <Chip
            key={extra.key}
            color={colorOf(extra.id)}
            label={extra.name}
            pressed
            onClick={() =>
              setExtraIds((ids) => ids.filter((x) => x !== extra.id))
            }
          />
        ))}
        <GameMultiSelect
          games={choosable}
          selectedIds={extraIds}
          onToggle={(id) =>
            setExtraIds((ids) =>
              ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
            )
          }
          getColor={(id) => (extraIds.includes(id) ? colorOf(id) : "#64748b")}
          label="+ Lägg till match"
        />
      </div>

      <p className="text-sm text-slate-400">
        Kurvorna är linjerade på dagar kvar till avspark. Snittet visas bara där
        minst 5 spelade seriematcher har data. Träningsmatcher och matcher utan
        biljettförsäljning räknas inte med.
      </p>
    </section>
  );
};
