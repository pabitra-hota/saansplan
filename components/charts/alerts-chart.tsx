"use client";

import React, { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { pm25ToAqiSubindex } from "../../lib/air-quality";
import type { Pm25HourlyPoint } from "../../types/saansplan";

function formatHourIst(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      weekday: "short",
      hour: "numeric",
      hour12: true,
    });
  } catch {
    return iso;
  }
}

export function AlertsThresholdChart({
  hourly,
  metric,
  threshold,
  crossingTime,
}: {
  hourly: Pm25HourlyPoint[];
  metric: "pm25" | "aqi_subindex";
  threshold: number;
  crossingTime: string | null;
}) {
  const rows = useMemo(() => {
    return hourly.map((pt) => {
      const value =
        pt.pm25 == null
          ? null
          : metric === "aqi_subindex"
            ? pm25ToAqiSubindex(pt.pm25)
            : pt.pm25;
      return {
        rawTime: pt.time,
        label: formatHourIst(pt.time),
        value,
      };
    });
  }, [hourly, metric]);

  const crossingLabel = useMemo(() => {
    if (!crossingTime) return null;
    const match = rows.find((r) => r.rawTime === crossingTime);
    return match?.label ?? formatHourIst(crossingTime);
  }, [rows, crossingTime]);

  const maxVal = useMemo(() => {
    const vals = rows.map((r) => r.value ?? 0);
    return Math.max(threshold * 1.25, ...vals, 100);
  }, [rows, threshold]);

  if (rows.length === 0) {
    return (
      <p className="text-xs" style={{ color: "var(--muted)" }}>
        Hourly forecast shape is unavailable for this scenario.
      </p>
    );
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={24} />
          <YAxis domain={[0, Math.ceil(maxVal)]} tick={{ fontSize: 10 }} width={40} />
          <Tooltip />
          <ReferenceArea
            y1={threshold}
            y2={Math.ceil(maxVal)}
            fill="#ef4444"
            fillOpacity={0.1}
          />
          <ReferenceLine
            y={threshold}
            stroke="#dc2626"
            strokeDasharray="4 4"
            label={{
              value: `Threshold ≥ ${threshold}`,
              position: "insideTopRight",
              fill: "#dc2626",
              fontSize: 11,
            }}
          />
          {crossingLabel && (
            <ReferenceLine
              x={crossingLabel}
              stroke="#f97316"
              strokeWidth={2}
              label={{
                value: "First crossing",
                position: "insideTopLeft",
                fill: "#f97316",
                fontSize: 11,
              }}
            />
          )}
          <Area
            type="monotone"
            dataKey="value"
            name={metric === "pm25" ? "PM2.5 (µg/m³)" : "PM2.5 AQI sub-index"}
            stroke="#12675b"
            fill="#12675b"
            fillOpacity={0.2}
            strokeWidth={2}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
