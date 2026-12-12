"use client";

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface AytTrendPoint {
  date: string;
  net: number;
  score: number | null;
}

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
  });
}

export default function AytExamTrend({
  points,
  fieldLabel,
}: {
  points: AytTrendPoint[];
  fieldLabel: string;
}) {
  if (points.length === 0) {
    return (
      <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-gray-300 p-6 text-center text-xs font-medium text-gray-500">
        AYT net gelişimi için deneme kaydı yok.
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={points} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
        <XAxis
          dataKey="date"
          tickFormatter={formatShortDate}
          tick={{ fontSize: 11 }}
          interval="preserveStartEnd"
        />
        <YAxis yAxisId="net" tick={{ fontSize: 11 }} width={44} />
        <YAxis
          yAxisId="score"
          orientation="right"
          tick={{ fontSize: 11 }}
          width={48}
        />
        <Tooltip />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Line
          yAxisId="net"
          type="monotone"
          dataKey="net"
          name={`${fieldLabel} Net`}
          stroke="#4f46e5"
          strokeWidth={2.5}
          dot={{ r: 3 }}
        />
        <Line
          yAxisId="score"
          type="monotone"
          dataKey="score"
          name={`${fieldLabel} Puan`}
          stroke="#f59e0b"
          strokeWidth={2}
          strokeDasharray="6 4"
          dot={{ r: 3 }}
          connectNulls
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
