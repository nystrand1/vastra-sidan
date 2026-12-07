import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import type { RouterOutputs } from "~/utils/api";

type TicketData = RouterOutputs["public"]["getTicketStatistics"];

interface TotalChartProps {
  data: TicketData;
}

export const TotalChart = ({ data }: TotalChartProps) => {
  const chartData = data.map((record) => ({
    createdAt: record.createdAt,
    "Sålda biljetter": record.ticketsSold
  }));

  return (
    <ResponsiveContainer className="h-56 w-full" height={400}>
      <LineChart data={chartData}>
        <XAxis
          dataKey="createdAt"
          type="number"
          scale="time"
          domain={["dataMin", "dataMax"]}
          tickFormatter={(value) =>
            formatSwedishTime(value as number, "dd MMM")
          }
        />
        <YAxis />
        <Tooltip
          wrapperClassName="!bg-slate-800 rounded-lg"
          labelClassName="bg-slate-800 text-white"
          labelFormatter={(value) =>
            formatSwedishTime(value as number, "yyyy-MM-dd HH:mm")
          }
        />
        <Line
          dot={false}
          type="monotone"
          dataKey="Sålda biljetter"
          stroke="#3b82f6"
        />
      </LineChart>
    </ResponsiveContainer>
  );
};
