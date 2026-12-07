import { useMemo } from "react";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import type { RouterOutputs } from "~/utils/api";
import { toDailySales } from "./ticketData";

type TicketData = RouterOutputs["public"]["getTicketStatistics"];

interface DailyChartProps {
  data: TicketData;
}

export const DailyChart = ({ data }: DailyChartProps) => {
  const dailyData = useMemo(
    () =>
      toDailySales(data).map(({ day, sold }) => ({ day, "Sålda per dag": sold })),
    [data]
  );

  if (dailyData.length === 0) return null;

  return (
    <ResponsiveContainer className="h-56 w-full" height={400}>
      <BarChart data={dailyData}>
        <XAxis
          dataKey="day"
          tickFormatter={(value: string) =>
            formatSwedishTime(new Date(value), "dd MMM")
          }
        />
        <YAxis />
        <Tooltip
          wrapperClassName="!bg-slate-800 rounded-lg"
          labelClassName="bg-slate-800 text-white"
        />
        <Bar dataKey="Sålda per dag" fill="#3b82f6" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
};
