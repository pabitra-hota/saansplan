"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Bell, BellRing, Clock, ShieldAlert } from "lucide-react";
import { useSaansPlan } from "../../context/saansplan-context";
import { pm25ToAqiSubindex } from "../../lib/air-quality";
import { fetchThreshold } from "../../lib/api";
import type { ThresholdResponse } from "../../types/saansplan";
import { CardSkeleton, RangeBar } from "../../components/ui/cards";

const AlertsThresholdChart = dynamic(
  () =>
    import("../../components/charts/alerts-chart").then(
      (m) => m.AlertsThresholdChart,
    ),
  { ssr: false, loading: () => <CardSkeleton lines={5} /> },
);

const QUICK_PM25 = [30, 60, 90, 121, 251];
const QUICK_AQI = [201, 301, 401];

export default function AlertsPage() {
  const {
    selectedLocation, cityForecast, calendarHour,
    thresholdMetric,
    setThresholdMetric,
    thresholdValue,
    setThresholdValue,
    t,
  } = useSaansPlan();

  const [localResult, setResult] = useState<ThresholdResponse | null>(null);
  const [source, setSource] = useState<"backend" | "local">("local");
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">("default");
  const [warningsEnabled, setWarningsEnabled] = useState(false);
  const [reminderTime, setReminderTime] = useState("20:00");
  const [reminderScheduled, setReminderScheduled] = useState(false);

  const city = calendarHour || cityForecast?.mode === "live_model" ? cityForecast : null;
  const lower = city && (thresholdMetric === "pm25" ? city.pm25.lower : pm25ToAqiSubindex(city.pm25.lower));
  const upper = city && (thresholdMetric === "pm25" ? city.pm25.upper : pm25ToAqiSubindex(city.pm25.upper));
  const result: ThresholdResponse | null = lower != null && upper != null
    ? {status:lower >= thresholdValue ? "likely" : upper >= thresholdValue ? "possible" : "unlikely",
       first_crossing_time:null, note:`${city?.mode === "historical_replay" ? "Historical replay · " : ""}Delhi city · ${city?.target_date} · 90% interval ${lower}–${upper} ${thresholdMetric === "pm25" ? "µg/m³" : "PM2.5 AQI sub-index"}.`}
    : localResult;
  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifPerm("unsupported");
      return;
    }
    setNotifPerm(Notification.permission);
  }, []);

  useEffect(() => {
    if (!selectedLocation || city || calendarHour) return;
    let active = true;
    fetchThreshold(
      {
        location_id: selectedLocation.id,
        metric: thresholdMetric,
        threshold: thresholdValue,
      },
      selectedLocation,
    ).then((res) => {
      if (!active) return;
      setResult(res.data);
      setSource(res.source);
    });
    return () => {
      active = false;
    };
  }, [selectedLocation, city, calendarHour, thresholdMetric, thresholdValue]);

  // 15-minute in-app notification check while tab is open
  useEffect(() => {
    if (calendarHour || !warningsEnabled || notifPerm !== "granted" || !selectedLocation || !result) {
      return;
    }

    const maybeNotify = () => {
      if (result.status !== "likely" && result.status !== "possible") return;
      const dayKey = new Date().toISOString().slice(0, 10);
      const dedupeKey = `saansplan-notified-${city ? "delhi" : selectedLocation.id}-${thresholdMetric}-${thresholdValue}-${dayKey}`;
      try {
        if (localStorage.getItem(dedupeKey)) return;
        localStorage.setItem(dedupeKey, "1");
      } catch {}
      new Notification(`SaansPlan Alert · ${city ? "Delhi city" : selectedLocation.name}`, {
        body: `${result.status.toUpperCase()}: ≥ ${thresholdValue} ${thresholdMetric === "pm25" ? "µg/m³" : "AQI"}. ${result.note}`,
      });
    };

    maybeNotify();
    const interval = setInterval(maybeNotify, 15 * 60 * 1000);
    return () => clearInterval(interval);
  }, [calendarHour, warningsEnabled, notifPerm, selectedLocation, result, thresholdMetric, thresholdValue]);

  // Evening reminder timer while tab is open
  useEffect(() => {
    if (!reminderScheduled || notifPerm !== "granted" || !selectedLocation) return;
    const [hh, mm] = reminderTime.split(":").map(Number);
    const now = new Date();
    const target = new Date();
    target.setHours(hh, mm, 0, 0);
    if (target <= now) target.setDate(target.getDate() + 1);
    const delay = target.getTime() - now.getTime();
    const timer = setTimeout(() => {
      new Notification(`SaansPlan Evening Reminder · ${selectedLocation.name}`, {
        body: `Check tomorrow's forecast (threshold ≥ ${thresholdValue}).`,
      });
    }, delay);
    return () => clearTimeout(timer);
  }, [reminderScheduled, reminderTime, notifPerm, selectedLocation, thresholdValue]);

  async function enableWarnings() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifPerm("unsupported");
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === "granted") {
      setWarningsEnabled(true);
    }
  }

  if (!selectedLocation) return <CardSkeleton lines={5} />;

  const statusBadge =
    result?.status === "likely"
      ? { bg: "#fee2e2", fg: "#991b1b", label: "Likely" }
      : result?.status === "possible"
        ? { bg: "#ffedd5", fg: "#9a3412", label: "Possible" }
        : result?.status === "unlikely"
          ? { bg: "#dcfce7", fg: "#166534", label: "Unlikely" }
          : { bg: "#f1f5f9", fg: "#475569", label: "Unavailable" };

  return (
    <div className="space-y-6">
      <section
        className="rounded-2xl border p-5 md:p-6 space-y-4"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--muted)" }}>
              {city ? "Delhi city" : selectedLocation.name} · {t.alerts.title}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">
              Threshold Alert (≥ {thresholdValue}{" "}
              {thresholdMetric === "pm25" ? "µg/m³" : "AQI sub-index"})
            </h1>
          </div>
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold"
            style={{ background: statusBadge.bg, color: statusBadge.fg }}
          >
            <ShieldAlert size={16} />
            {statusBadge.label}
          </span>
        </div>

        <p className="text-sm">
          {result?.note ?? t.common.loading}
        </p>
        <p className="text-xs" style={{ color: "var(--muted)" }}>
          Evaluated via {city ? "SaansPlan city model" : source === "backend" ? "backend /api/threshold" : "local forecast range"} · Local threshold check only (not an official GRAP activation).
        </p>

        {!city && <RangeBar
          p10={selectedLocation.forecast?.tomorrow_p10}
          p50={selectedLocation.forecast?.tomorrow_p50 ?? selectedLocation.tomorrow}
          p90={selectedLocation.forecast?.tomorrow_p90}
        />}
      </section>

      {/* Controls */}
      <section
        className="rounded-2xl border p-5 space-y-4"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold" style={{ color: "var(--muted)" }}>
            Metric:
          </span>
          <button
            type="button"
            onClick={() => setThresholdMetric("pm25")}
            className="min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold"
            style={{
              background: thresholdMetric === "pm25" ? "var(--teal)" : "transparent",
              color: thresholdMetric === "pm25" ? "#fff" : "var(--ink)",
              borderColor: "var(--line)",
            }}
          >
            PM2.5 (µg/m³)
          </button>
          <button
            type="button"
            onClick={() => setThresholdMetric("aqi_subindex")}
            className="min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold"
            style={{
              background:
                thresholdMetric === "aqi_subindex" ? "var(--teal)" : "transparent",
              color: thresholdMetric === "aqi_subindex" ? "#fff" : "var(--ink)",
              borderColor: "var(--line)",
            }}
          >
            PM2.5 AQI sub-index
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span>
              Threshold: <strong>≥ {thresholdValue}</strong>
            </span>
            <span style={{ color: "var(--muted)" }}>
              {thresholdMetric === "pm25" ? "10 – 300 µg/m³" : "100 – 500 AQI"}
            </span>
          </div>
          <input
            type="range"
            min={thresholdMetric === "pm25" ? 10 : 100}
            max={thresholdMetric === "pm25" ? 300 : 500}
            step={1}
            value={thresholdValue}
            onChange={(e) => setThresholdValue(Number(e.target.value))}
            aria-label="Threshold slider"
            className="w-full accent-teal-700"
          />
          <div className="flex flex-wrap gap-2">
            {(thresholdMetric === "pm25" ? QUICK_PM25 : QUICK_AQI).map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setThresholdValue(val)}
                className="min-h-[36px] rounded-lg border px-3 text-xs font-semibold"
                style={{
                  borderColor:
                    thresholdValue === val ? "var(--teal)" : "var(--line)",
                  background:
                    thresholdValue === val ? "var(--page)" : "transparent",
                }}
              >
                {val}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Threshold Crossing Chart */}
      <section
        className="rounded-2xl border p-5 space-y-3"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h2 className="text-base font-semibold">
          Hourly Threshold Crossing Preview
        </h2>
        <AlertsThresholdChart
          hourly={selectedLocation.pm25_hourly_indicative ?? []}
          metric={thresholdMetric}
          threshold={thresholdValue}
          crossingTime={result?.first_crossing_time ?? null}
        />
        <p className="text-xs" style={{ color: "var(--muted)" }}>
          {selectedLocation.air_source && selectedLocation.air_source + " · "}Shaded red area indicates values ≥ {thresholdValue}.
        </p>
      </section>

      {/* Browser Notifications */}
      <section
        className="rounded-2xl border p-5 space-y-4"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Bell size={16} style={{ color: "var(--teal)" }} />
              Browser Warnings &amp; Evening Reminder
            </h2>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              {t.alerts.tab_open_note}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void enableWarnings()}
            disabled={notifPerm === "unsupported"}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
            style={{ background: "var(--teal)" }}
          >
            <BellRing size={15} />
            {warningsEnabled ? "Warnings active" : t.alerts.enable_warnings}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <Clock size={15} style={{ color: "var(--muted)" }} />
          <span>Remind me the evening before at</span>
          <input
            type="time"
            value={reminderTime}
            onChange={(e) => setReminderTime(e.target.value)}
            className="rounded-lg border bg-transparent px-2 py-1"
            style={{ borderColor: "var(--line)" }}
          />
          <button
            type="button"
            onClick={() => setReminderScheduled((v) => !v)}
            className="min-h-[36px] rounded-lg border px-3 font-semibold"
            style={{ borderColor: "var(--line)" }}
          >
            {reminderScheduled ? "Reminder scheduled" : "Set reminder"}
          </button>
          <span style={{ color: "var(--muted)" }}>
            Permission: {notifPerm}
          </span>
        </div>
      </section>
    </div>
  );
}
