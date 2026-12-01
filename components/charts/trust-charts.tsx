"use client";

import React, { useMemo } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { EvaluationResponse } from "../../types/saansplan";

export function ActualVsPredictedAndErrorCharts({
  series,
}: {
  series: EvaluationResponse["series"][string];
}) {
  const rows = useMemo(() => {
    return (series ?? []).map((pt) => {
      const residual =
        pt.actual != null && pt.p50 != null
          ? Math.round((pt.actual - pt.p50) * 10) / 10
          : null;
      return {
        date: pt.date,
        actual: pt.actual,
        p50: pt.p50,
        p10: pt.p10,
        p90: pt.p90,
        bandRange:
          pt.p10 != null && pt.p90 != null ? [pt.p10, pt.p90] : undefined,
        persistence: pt.persistence,
        residual,
      };
    });
  }, [series]);

  if (rows.length === 0) {
    return (
      <p className="text-xs" style={{ color: "var(--muted)" }}>
        Evaluation series unavailable for this locality.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-2 text-xs font-medium" style={{ color: "var(--muted)" }}>
          Actual vs Predicted (p50 solid, p10–p90 shaded, persistence dashed)
        </p>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} width={38} />
              <Tooltip />
              <Area
                type="monotone"
                dataKey="p90"
                name="p90 (high)"
                stroke="none"
                fill="#12675b"
                fillOpacity={0.14}
              />
              <Line
                type="monotone"
                dataKey="actual"
                name="Actual"
                stroke="#0f172a"
                strokeWidth={2}
                dot={{ r: 2 }}
              />
              <Line
                type="monotone"
                dataKey="p50"
                name="SaansPlan p50"
                stroke="#12675b"
                strokeWidth={2.5}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="persistence"
                name="Persistence"
                stroke="#94a3b8"
                strokeDasharray="5 5"
                strokeWidth={1.5}
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div>
        <p className="mb-2 text-xs font-medium" style={{ color: "var(--muted)" }}>
          Residual Error (Actual − SaansPlan p50, µg/m³)
        </p>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} width={38} />
              <Tooltip />
              <ReferenceLine y={0} stroke="#64748b" />
              <Bar dataKey="residual" name="Error (µg/m³)">
                {rows.map((r, idx) => (
                  <Cell
                    key={r.date + idx}
                    fill={(r.residual ?? 0) >= 0 ? "#ef4444" : "#0ea5e9"}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

export function MaeByMonthChart({
  data,
}: {
  data: EvaluationResponse["mae_by_month"];
}) {
  if (!data || data.length === 0) return null;
  return (
    <div className="h-52 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
          <XAxis dataKey="month" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 10 }} width={35} />
          <Tooltip />
          <Bar dataKey="saansplan" name="SaansPlan MAE" fill="#12675b" />
          <Bar dataKey="persistence" name="Persistence MAE" fill="#94a3b8" />
          <Bar dataKey="cams" name="Raw CAMS MAE" fill="#f59e0b" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
