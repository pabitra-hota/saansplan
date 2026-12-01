"use client";

import React, { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Pm25HourlyPoint, WeatherHourlyPoint } from "../../types/saansplan";

function formatHourIst(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      hour: "numeric",
      hour12: true,
    });
  } catch {
    return iso;
  }
}

export function WeatherTimelineCharts({
  weather,
  pm25,
  horizon,
  onSelectHour,
}: {
  weather: WeatherHourlyPoint[];
  pm25: Pm25HourlyPoint[];
  horizon: 24 | 48;
  onSelectHour?: (idx: number) => void;
}) {
  const rows = useMemo(() => {
    const sliced = weather.slice(0, horizon);
    return sliced.map((w, i) => ({
      idx: i,
      label: formatHourIst(w.time),
      temp: w.temperature_c,
      wind: w.wind_speed_kmh,
      rain: w.rainfall_mm,
      blh: w.boundary_layer_height_m,
      pm25: pm25[i]?.pm25 ?? null,
    }));
  }, [weather, pm25, horizon]);

  if (rows.length === 0) {
    return (
      <p className="text-xs" style={{ color: "var(--muted)" }}>
        Hourly weather timeline is unavailable.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={rows}
            syncId="weather-sync"
            onClick={(state) => {
              if (
                onSelectHour &&
                typeof state?.activeTooltipIndex === "number"
              ) {
                onSelectHour(state.activeTooltipIndex);
              }
            }}
          >
            <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={24} />
            <YAxis yAxisId="temp" tick={{ fontSize: 10 }} width={35} />
            <YAxis
              yAxisId="wind"
              orientation="right"
              tick={{ fontSize: 10 }}
              width={35}
            />
            <Tooltip />
            <Line
              yAxisId="temp"
              type="monotone"
              dataKey="temp"
              name="Temp (°C)"
              stroke="#f59e0b"
              strokeWidth={2}
              dot={false}
            />
            <Line
              yAxisId="wind"
              type="monotone"
              dataKey="wind"
              name="Wind (km/h)"
              stroke="#06b6d4"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} syncId="weather-sync">
            <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={24} />
            <YAxis tick={{ fontSize: 10 }} width={40} />
            <Tooltip />
            <Bar
              dataKey="blh"
              name="Boundary layer (m)"
              fill="#12675b"
              opacity={0.45}
            />
            <Bar dataKey="rain" name="Rain (mm)" fill="#2563eb" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function TwoPanelPmWeatherChart({
  weather,
  pm25,
  horizon,
}: {
  weather: WeatherHourlyPoint[];
  pm25: Pm25HourlyPoint[];
  horizon: 24 | 48;
}) {
  const rows = useMemo(() => {
    const count = Math.min(horizon, Math.max(weather.length, pm25.length));
    return Array.from({ length: count }).map((_, i) => {
      const time = weather[i]?.time ?? pm25[i]?.time ?? "";
      return {
        label: formatHourIst(time),
        pm25: pm25[i]?.pm25 ?? null,
        wind: weather[i]?.wind_speed_kmh ?? null,
        rain: weather[i]?.rainfall_mm ?? null,
      };
    });
  }, [weather, pm25, horizon]);

  if (rows.length === 0) {
    return (
      <p className="text-xs" style={{ color: "var(--muted)" }}>
        Two-panel chart unavailable — hourly series missing.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="h-48 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} syncId="pm-weather-sync">
            <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={24} />
            <YAxis tick={{ fontSize: 10 }} width={38} />
            <Tooltip />
            <Line
              type="monotone"
              dataKey="pm25"
              name="Indicative PM2.5 (µg/m³)"
              stroke="#ef4444"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="h-40 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} syncId="pm-weather-sync">
            <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={24} />
            <YAxis tick={{ fontSize: 10 }} width={38} />
            <Tooltip />
            <Bar dataKey="wind" name="Wind (km/h)" fill="#06b6d4" />
            <Bar dataKey="rain" name="Rain (mm)" fill="#2563eb" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
