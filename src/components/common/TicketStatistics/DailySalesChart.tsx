import {
  Bar,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import useMediaQuery from "~/hooks/useMediaQuery";
import type { RouterOutputs } from "~/utils/api";
import { formatNumber, SERIES_COLORS } from "./format";

type Overview = NonNullable<RouterOutputs["public"]["getTicketOverview"]>;

/** The previous game's day, drawn as a short line across the bar's slot. */
const PreviousMark = ({
  cx,
  cy,
  value
}: {
  cx?: number;
  cy?: number;
  value?: number | null;
}) =>
  cx === undefined ||
  cy === undefined ||
  value === null ||
  value === undefined ? (
    <g />
  ) : (
    <line
      x1={cx - 12}
      x2={cx + 12}
      y1={cy}
      y2={cy}
      stroke={SERIES_COLORS.previous}
      strokeWidth={3}
      strokeLinecap="round"
    />
  );

export const DailySalesChart = ({ overview }: { overview: Overview }) => {
  const narrow = useMediaQuery("(max-width: 640px)");
  const { game, previous, daily } = overview;
  if (!daily.some((d) => d.current !== null)) return null;

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-slate-700 bg-slate-800 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Sålda per dygn</h2>
        <span className="text-sm text-slate-400">
          Staplar = {game.awayTeam}
          {previous ? ` · streck = ${previous.opponent} samma dygn` : ""}
        </span>
      </div>
      <div className="h-56 w-full sm:h-64">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={daily}
            margin={{ top: 8, right: narrow ? 8 : 16, bottom: 0, left: 0 }}
          >
            <XAxis
              dataKey="daysLeft"
              interval={narrow ? 3 : 1}
              tickFormatter={(d: number) => `${d} d`}
              stroke="#94a3b8"
              fontSize={12}
            />
            <YAxis
              width={narrow ? 44 : 56}
              tickFormatter={(v: number) => formatNumber(v)}
              stroke="#94a3b8"
              fontSize={12}
            />
            <Tooltip
              cursor={{ fill: "rgba(148,163,184,0.12)" }}
              contentStyle={{
                backgroundColor: "#0f172a",
                border: "1px solid #475569",
                borderRadius: 8
              }}
              labelStyle={{ color: "#f8fafc", fontWeight: 700 }}
              labelFormatter={(d) =>
                `${d as number}–${(d as number) - 1} dagar före avspark`
              }
              formatter={(value, name) => [formatNumber(value as number), name]}
            />
            <Bar
              dataKey="current"
              name={game.awayTeam}
              fill={SERIES_COLORS.current}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
            {previous && (
              <Line
                dataKey="previous"
                name={previous.opponent}
                stroke="none"
                dot={(props) => (
                  <PreviousMark
                    key={`${props.index}`}
                    cx={props.cx}
                    cy={props.cy}
                    value={props.value as number | null}
                  />
                )}
                activeDot={false}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
};
