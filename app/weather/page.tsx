"use client";

import React, { useMemo, useState } from "react";
import { istHourKey } from "../../lib/ist-hour";
import dynamic from "next/dynamic";
import {
  CloudRain,
  Compass,
  Droplets,
  Gauge,
  Layers,
  Thermometer,
  Wind,
} from "lucide-react";
import { useSaansPlan } from "../../context/saansplan-context";
import {
  classifyVentilation,
  compassLabel,
  computeVentilationCoefficient,
  DEFAULT_VENTILATION_CONFIG,
  formatIstTime,
} from "../../lib/air-quality";
import { CardSkeleton } from "../../components/ui/cards";

const WeatherTimelineCharts = dynamic(
  () =>
    import("../../components/charts/weather-charts").then(
      (m) => m.WeatherTimelineCharts,
    ),
  { ssr: false, loading: () => <CardSkeleton lines={5} /> },
);

const TwoPanelPmWeatherChart = dynamic(
  () =>
    import("../../components/charts/weather-charts").then(
      (m) => m.TwoPanelPmWeatherChart,
    ),
  { ssr: false, loading: () => <CardSkeleton lines={5} /> },
);

function trendArrow(curr: number | null | undefined, next: number | null | undefined) {
  if (curr == null || next == null) return "—";
  if (next - curr > 0.5) return "↑ Rising";
  if (curr - next > 0.5) return "↓ Falling";
  return "→ Steady";
}

export default function WeatherPage() {
  const { selectedLocation, setCalendarHour, t } = useSaansPlan();
  const [horizon, setHorizon] = useState<24 | 48>(48);
  const selectedIdx = 0;
  const setSelectedIdx = (i: number) => {
    const time = selectedLocation?.weather_hourly?.[i]?.time;
    if (time) setCalendarHour(istHourKey(Date.parse(time)));
  };

  // Educational ventilation calculator sliders
  const [calcBlh, setCalcBlh] = useState<number>(500);
  const [calcWind, setCalcWind] = useState<number>(8);

  const weather = selectedLocation?.weather_hourly ?? [];
  const pm25 = selectedLocation?.pm25_hourly_indicative ?? [];
  const current = weather[selectedIdx] ?? weather[0] ?? null;
  const nextHour = weather[Math.min(selectedIdx + 3, Math.max(0, weather.length - 1))] ?? null;

  const calcVent = computeVentilationCoefficient(calcBlh, calcWind);
  const calcClass = classifyVentilation(calcVent);

  const missingVentInputs =
    current == null ||
    current.boundary_layer_height_m == null ||
    current.wind_speed_kmh == null;

  const heroSummary = useMemo(() => {
    if (!current || current.temperature_c == null) {
      return "Live weather details are unavailable for this locality.";
    }
    const parts: string[] = [`${current.temperature_c} °C`];
    if (current.wind_speed_kmh != null) {
      parts.push(
        `wind ${current.wind_speed_kmh} km/h ${compassLabel(current.wind_direction_deg)}`,
      );
    }
    if (current.rainfall_mm != null && current.rainfall_mm > 0) {
      parts.push(`rain ${current.rainfall_mm} mm`);
    }
    if (current.ventilation_class && current.ventilation_class !== "Unavailable") {
      parts.push(`Air-Clearing Power: ${current.ventilation_class}`);
    }
    return parts.join(" · ");
  }, [current]);

  if (!selectedLocation) {
    return <CardSkeleton lines={6} />;
  }

  const metrics = [
    {
      label: "Temperature",
      value: current?.temperature_c,
      unit: "°C",
      trend: trendArrow(current?.temperature_c, nextHour?.temperature_c),
      meaning: "Cooler air often traps emissions closer to the ground.",
      icon: Thermometer,
      accent: "text-amber-500",
    },
    {
      label: "Humidity",
      value: current?.humidity_pct,
      unit: "%",
      trend: trendArrow(current?.humidity_pct, nextHour?.humidity_pct),
      meaning: "High humidity can swell fine particles and reduce visibility.",
      icon: Droplets,
      accent: "text-sky-500",
    },
    {
      label: "Wind Speed",
      value: current?.wind_speed_kmh,
      unit: "km/h",
      trend: trendArrow(current?.wind_speed_kmh, nextHour?.wind_speed_kmh),
      meaning: "Stronger winds help disperse accumulated pollutants.",
      icon: Wind,
      accent: "text-cyan-500",
    },
    {
      label: "Wind Direction",
      value:
        current?.wind_direction_deg != null
          ? `${current.wind_direction_deg}° (${compassLabel(current.wind_direction_deg)})`
          : null,
      unit: "",
      trend: "Meteorological (from)",
      meaning: "Shows where incoming regional air is blowing from.",
      icon: Compass,
      accent: "text-cyan-600",
    },
    {
      label: "Rainfall",
      value: current?.rainfall_mm,
      unit: "mm",
      trend: trendArrow(current?.rainfall_mm, nextHour?.rainfall_mm),
      meaning: "Rain washes suspended particulates out of the air.",
      icon: CloudRain,
      accent: "text-blue-600",
    },
    {
      label: "Surface Pressure",
      value: current?.pressure_hpa,
      unit: "hPa",
      trend: trendArrow(current?.pressure_hpa, nextHour?.pressure_hpa),
      meaning: "High pressure often brings calm, stagnant conditions.",
      icon: Gauge,
      accent: "text-slate-500",
    },
    {
      label: "Boundary-Layer Height",
      value: current?.boundary_layer_height_m,
      unit: "m",
      trend: trendArrow(
        current?.boundary_layer_height_m,
        nextHour?.boundary_layer_height_m,
      ),
      meaning: "The vertical ceiling available for pollutants to mix.",
      icon: Layers,
      accent: "text-emerald-600",
    },
    {
      label: "Air-Clearing Power",
      value: current?.ventilation_m2s,
      unit: current?.ventilation_m2s != null ? `m²/s (${current.ventilation_class})` : "",
      trend: current?.ventilation_class ?? "Unavailable",
      meaning: "Boundary-layer height × wind speed.",
      icon: Wind,
      accent: "text-teal-600",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Hero */}
      <section
        className="rounded-2xl border p-5 md:p-6"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--muted)" }}>
          {selectedLocation.name} · {t.weather.title}
        </p>
        <div className="mt-2 flex flex-wrap items-baseline gap-4">
          <h1 className="text-4xl font-bold tracking-tight">
            {current?.temperature_c != null ? `${current.temperature_c} °C` : t.common.not_available}
          </h1>
          <p className="text-sm" style={{ color: "var(--muted)" }}>
            {heroSummary}
          </p>
        </div>
        <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>
          {selectedLocation.weather_source ?? t.common.not_available} {current && " · " + formatIstTime(current.time) + " IST"}
        </p>
      </section>

      {/* 8 Metric Cards */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((m) => {
          const Icon = m.icon;
          return (
            <div
              key={m.label}
              className="rounded-2xl border p-4 space-y-1.5"
              style={{ background: "var(--panel)", borderColor: "var(--line)" }}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold" style={{ color: "var(--muted)" }}>
                  {m.label}
                </span>
                <Icon size={16} className={m.accent} />
              </div>
              <p className="text-xl font-bold">
                {m.value != null ? `${m.value} ${m.unit}` : t.common.not_available}
              </p>
              <p className="text-[11px] font-medium" style={{ color: "var(--teal)" }}>
                {m.trend}
              </p>
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                {m.meaning}
              </p>
            </div>
          );
        })}
      </section>

      {/* 48-hour synchronized timeline */}
      <section
        className="rounded-2xl border p-5 space-y-4"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">{t.weather.timeline_title}</h2>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Times in Asia/Kolkata (IST). Click a point to inspect that hour.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border p-1" style={{ borderColor: "var(--line)" }}>
            {([24, 48] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizon(h)}
                className="min-h-[36px] rounded-lg px-3 text-xs font-semibold"
                style={{
                  background: horizon === h ? "var(--teal)" : "transparent",
                  color: horizon === h ? "#fff" : "var(--ink)",
                }}
              >
                {h}h
              </button>
            ))}
          </div>
        </div>

        {current && (
          <div
            className="rounded-xl border px-3.5 py-2 text-xs"
            style={{ borderColor: "var(--line)", background: "var(--page)" }}
          >
            Selected hour ({formatIstTime(current.time)}): Temp{" "}
            <strong>{current.temperature_c ?? "—"} °C</strong> · Wind{" "}
            <strong>{current.wind_speed_kmh ?? "—"} km/h</strong> · BLH{" "}
            <strong>{current.boundary_layer_height_m ?? "—"} m</strong> · Rain{" "}
            <strong>{current.rainfall_mm ?? "—"} mm</strong>
          </div>
        )}

        <WeatherTimelineCharts
          weather={weather}
          pm25={pm25}
          horizon={horizon}
          onSelectHour={setSelectedIdx}
        />
      </section>

      {/* Air-Clearing Power section */}
      <section
        className="rounded-2xl border p-5 space-y-4"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">{t.weather.acp_title}</h2>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              {t.weather.acp_note} (Poor &lt; {DEFAULT_VENTILATION_CONFIG.poor_below} m²/s, Fair {DEFAULT_VENTILATION_CONFIG.poor_below}–{DEFAULT_VENTILATION_CONFIG.fair_upper} m²/s, Good &gt; {DEFAULT_VENTILATION_CONFIG.fair_upper} m²/s).
            </p>
          </div>
        </div>

        {missingVentInputs ? (
          <div
            className="rounded-xl border p-4 text-sm"
            style={{ borderColor: "var(--line)", background: "var(--page)" }}
          >
            {t.weather.acp_unavailable}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold">
                  {current.ventilation_m2s} m²/s
                </span>
                <span className="text-sm font-semibold" style={{ color: "var(--teal)" }}>
                  {current.ventilation_class}
                </span>
              </div>
              {/* 3-segment gauge */}
              <div className="grid grid-cols-3 gap-1.5 text-center text-[11px] font-semibold">
                <div
                  className="rounded-lg py-1.5"
                  style={{
                    background:
                      current.ventilation_class === "Poor" ? "#ef4444" : "#fee2e2",
                    color:
                      current.ventilation_class === "Poor" ? "#fff" : "#991b1b",
                  }}
                >
                  Poor (&lt;{DEFAULT_VENTILATION_CONFIG.poor_below})
                </div>
                <div
                  className="rounded-lg py-1.5"
                  style={{
                    background:
                      current.ventilation_class === "Fair" ? "#f59e0b" : "#fef3c7",
                    color:
                      current.ventilation_class === "Fair" ? "#fff" : "#92400e",
                  }}
                >
                  Fair ({DEFAULT_VENTILATION_CONFIG.poor_below}–{DEFAULT_VENTILATION_CONFIG.fair_upper})
                </div>
                <div
                  className="rounded-lg py-1.5"
                  style={{
                    background:
                      current.ventilation_class === "Good" ? "#22c55e" : "#dcfce7",
                    color:
                      current.ventilation_class === "Good" ? "#fff" : "#166534",
                  }}
                >
                  Good (&gt;{DEFAULT_VENTILATION_CONFIG.fair_upper})
                </div>
              </div>

              <p className="text-xs" style={{ color: "var(--muted)" }}>
                Contributions: Boundary-layer height{" "}
                <strong>{current.boundary_layer_height_m} m</strong> × Wind{" "}
                <strong>{(current.wind_speed_kmh! / 3.6).toFixed(1)} m/s</strong> ({current.wind_speed_kmh} km/h).
              </p>

              {/* Hourly strip */}
              <div className="flex gap-1 overflow-x-auto pb-1">
                {weather.slice(0, 24).map((w, i) => {
                  const bg =
                    w.ventilation_class === "Poor"
                      ? "#ef4444"
                      : w.ventilation_class === "Fair"
                        ? "#f59e0b"
                        : w.ventilation_class === "Good"
                          ? "#22c55e"
                          : "#94a3b8";
                  return (
                    <button
                      key={w.time}
                      type="button"
                      onClick={() => setSelectedIdx(i)}
                      title={`${formatIstTime(w.time)}: ${w.ventilation_class} (${w.ventilation_m2s ?? "—"} m²/s)`}
                      className="h-6 w-3 shrink-0 rounded-sm"
                      style={{
                        background: bg,
                        outline:
                          i === selectedIdx ? "2px solid var(--ink)" : "none",
                      }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Educational calculator */}
            <div
              className="rounded-xl border p-4 space-y-3"
              style={{ borderColor: "var(--line)", background: "var(--page)" }}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Ventilation Explorer</h3>
                <span className="text-[11px]" style={{ color: "var(--muted)" }}>
                  {t.weather.acp_calc_note}
                </span>
              </div>
              <label className="block text-xs">
                Boundary-layer height: <strong>{calcBlh} m</strong>
                <input
                  type="range"
                  min={100}
                  max={2000}
                  step={50}
                  value={calcBlh}
                  onChange={(e) => setCalcBlh(Number(e.target.value))}
                  className="mt-1 w-full accent-teal-700"
                />
              </label>
              <label className="block text-xs">
                Wind speed: <strong>{calcWind} km/h</strong>
                <input
                  type="range"
                  min={1}
                  max={35}
                  step={1}
                  value={calcWind}
                  onChange={(e) => setCalcWind(Number(e.target.value))}
                  className="mt-1 w-full accent-teal-700"
                />
              </label>
              <p className="text-xs font-semibold">
                Result: {calcVent ?? "—"} m²/s ({calcClass})
              </p>
            </div>
          </div>
        )}
      </section>

      {/* How weather may influence the air */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">{t.weather.influence_title}</h2>
        {selectedLocation.drivers && selectedLocation.drivers.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-3">
            {selectedLocation.drivers.slice(0, 4).map((d) => (
              <div
                key={d.label}
                className="rounded-2xl border p-4 space-y-1.5"
                style={{
                  background: "var(--panel)",
                  borderColor: "var(--line)",
                }}
              >
                <span
                  className="inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold"
                  style={{ borderColor: "var(--line)", color: "var(--muted)" }}
                >
                  {d.window ?? "Next 24h"}
                </span>
                <h3 className="text-sm font-semibold">{d.label}</h3>
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  {d.detail ??
                    `This factor may push PM2.5 ${d.direction === "up" ? "higher" : "lower"}.`}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs" style={{ color: "var(--muted)" }}>
            Driver attribution is unavailable for this scenario.
          </p>
        )}
      </section>

      {/* Two-panel chart */}
      <section
        className="rounded-2xl border p-5 space-y-3"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h2 className="text-base font-semibold">
          Indicative PM2.5 vs Wind & Rain
        </h2>
        <TwoPanelPmWeatherChart
          weather={weather}
          pm25={pm25}
          horizon={horizon}
        />
        <p className="text-xs" style={{ color: "var(--muted)" }}>
          {t.weather.two_panel_caption}
        </p>
      </section>
    </div>
  );
}
