import { sv } from "date-fns/locale/sv";
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import useMediaQuery from "~/hooks/useMediaQuery";
import type { RouterOutputs } from "~/utils/api";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { formatNumber, SERIES_COLORS } from "./format";
import { Kpi } from "./KpiCards";

type Season = RouterOutputs["public"]["getSeasonOverview"];

const OTHER_COMPETITION = "#64748b";
/** Row height per game; names wrap on phones, up to three lines */
const ROW_HEIGHT = { narrow: 46, wide: 34 };

export const SeasonOverview = ({
  season,
  selectedGameId,
  onSelectGame
}: {
  season: Season;
  selectedGameId: string | null;
  onSelectGame: (gameId: string) => void;
}) => {
  const narrow = useMediaQuery("(max-width: 640px)");
  const { league, previousAverage, withoutSales } = season;
  const rows = season.games
    .filter((g) => g.sold !== null)
    .map((g) => ({
      ...g,
      label: `${g.opponent} ${formatSwedishTime(g.kickoff, "d/M", { locale: sv })}`
    }));
  const vsPrevious =
    league.average !== null && previousAverage
      ? (league.average - previousAverage) / previousAverage
      : null;

  return (
    <section className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Snitt per seriematch"
          value={league.average === null ? "–" : formatNumber(league.average)}
          note={
            vsPrevious === null
              ? "sålda biljetter vid avspark"
              : `${vsPrevious < 0 ? "−" : "+"}${Math.abs(Math.round(vsPrevious * 100))} % mot ${season.season - 1} (${formatNumber(previousAverage!)})`
          }
        />
        <Kpi
          label="Flest sålda"
          value={league.highest ? formatNumber(league.highest.sold) : "–"}
          valueClassName="text-green-300"
          note={league.highest?.opponent}
        />
        <Kpi
          label="Minst sålda"
          value={league.lowest ? formatNumber(league.lowest.sold) : "–"}
          valueClassName="text-orange-300"
          note={league.lowest?.opponent}
        />
        <Kpi
          label="Spelade seriematcher"
          value={String(league.games)}
          note={
            league.games > 0
              ? `${formatNumber(league.total)} biljetter totalt`
              : undefined
          }
        />
      </div>

      {rows.length > 0 && (
        <div className="flex flex-col gap-4 rounded-xl border border-slate-700 bg-slate-800 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold">
              Sålda biljetter per hemmamatch
            </h2>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-400">
              <span className="flex items-center gap-1.5">
                <span
                  className="h-3 w-3 rounded-sm"
                  style={{ backgroundColor: SERIES_COLORS.current }}
                />
                Serien
              </span>
              <span className="flex items-center gap-1.5">
                <span
                  className="h-3 w-3 rounded-sm"
                  style={{ backgroundColor: OTHER_COMPETITION }}
                />
                Cup och träning
              </span>
            </div>
          </div>
          <div
            className="w-full"
            style={{
              height: rows.length * ROW_HEIGHT[narrow ? "narrow" : "wide"] + 40
            }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={rows}
                layout="vertical"
                margin={{
                  top: 16,
                  right: narrow ? 44 : 56,
                  bottom: 0,
                  left: 0
                }}
              >
                <XAxis type="number" hide />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={narrow ? 118 : 190}
                  tickLine={false}
                  axisLine={false}
                  stroke="#cbd5e1"
                  fontSize={narrow ? 12 : 13}
                  interval={0}
                />
                <Tooltip
                  cursor={{ fill: "rgba(148,163,184,0.12)" }}
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    border: "1px solid #475569",
                    borderRadius: 8
                  }}
                  labelStyle={{ color: "#f8fafc", fontWeight: 700 }}
                  formatter={(value, _name, item) => {
                    const row = item.payload as (typeof rows)[number];
                    return [
                      `${formatNumber(value as number)}${row.upcoming ? " hittills" : ""}`,
                      row.competition ?? "Träningsmatch"
                    ];
                  }}
                />
                <Bar
                  dataKey="sold"
                  radius={[0, 3, 3, 0]}
                  isAnimationActive={false}
                  cursor="pointer"
                  onClick={(data) =>
                    onSelectGame((data.payload as (typeof rows)[number]).id)
                  }
                >
                  {rows.map((row) => (
                    <Cell
                      key={row.id}
                      fill={
                        row.isLeague ? SERIES_COLORS.current : OTHER_COMPETITION
                      }
                      fillOpacity={row.upcoming ? 0.45 : 1}
                      stroke={row.id === selectedGameId ? "#f8fafc" : "none"}
                      strokeWidth={2}
                    />
                  ))}
                  <LabelList
                    dataKey="sold"
                    position="right"
                    fill="#cbd5e1"
                    fontSize={12}
                    formatter={(v) => formatNumber(v as number)}
                  />
                </Bar>
                {league.average !== null && (
                  <ReferenceLine
                    x={league.average}
                    stroke={SERIES_COLORS.average}
                    strokeDasharray="4 4"
                    label={{
                      value: `Snitt ${formatNumber(league.average)}`,
                      position: "top",
                      fill: "#e2e8f0",
                      fontSize: 12
                    }}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-sm text-slate-400">
            Klicka på en match för att se hur biljetterna såldes. Snittet räknar
            spelade seriematcher; en ljusare stapel är en kommande match.
            {withoutSales > 0 &&
              ` ${withoutSales} ${withoutSales === 1 ? "match" : "matcher"} sålde inga biljetter här och visas inte.`}
          </p>
        </div>
      )}
    </section>
  );
};
