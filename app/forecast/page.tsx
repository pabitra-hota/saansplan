"use client";

import React, { useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Info, Sparkles } from "lucide-react";
import { useSaansPlan } from "../../context/saansplan-context";
import { SavedPrediction } from "../../components/ui/saved-prediction";
import { CityForecastPanel } from "../../components/ui/city-forecast";
import { pm25Category } from "../../lib/air-quality";
import { fetchExplain } from "../../lib/api";
import type { ExplainResponse } from "../../types/saansplan";
import { CardSkeleton, CategoryPill, RangeBar } from "../../components/ui/cards";

export default function ForecastPage() {
  const { cityForecast, forecastData, modelLoading, selectedLocation, calendarHour, refreshAll } = useSaansPlan();
  if (cityForecast) return <CityForecastPanel forecast={cityForecast}/>;
  if (forecastData?.saved_prediction) return <SavedPrediction/>;
  if (modelLoading) return <CardSkeleton lines={5}/>;
  if (selectedLocation?.forecast || selectedLocation?.tomorrow != null) return <LocalForecastPage/>;
  return <section className="surface"><h1 className="text-2xl font-semibold">Delhi city forecast</h1><p className="my-3">{calendarHour ? "No daily prediction was archived for this selection. Stored predictions cover available test dates in 2025–26 and are issued at 18:00 IST." : "The prediction engine is temporarily unavailable."}</p><button onClick={() => void refreshAll()}>Retry forecast</button></section>;
}

function LocalForecastPage() {
  const { selectedLocation, dataGeneratedAt, language, t } = useSaansPlan();
  const [explain, setExplain] = useState<ExplainResponse | null>(null);
  const [offlineMsg, setOfflineMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!selectedLocation) return;
    let active = true;
    setLoading(true);
    fetchExplain(selectedLocation.id, language).then((res) => {
      if (!active) return;
      if (res.ok) {
        setExplain(res.data);
        setOfflineMsg(null);
      } else {
        setExplain(null);
        setOfflineMsg(res.error);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [selectedLocation, language]);

  if (!selectedLocation) return <CardSkeleton lines={6} />;

  const f = selectedLocation.forecast;
  const tomorrowDate = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Kolkata", year:"numeric", month:"2-digit", day:"2-digit"});
  const tomorrowKey = tomorrowDate.format((Date.parse(dataGeneratedAt ?? "") || Date.now()) + 86400000);
  const baseline = selectedLocation.air_source ? selectedLocation.pm25_hourly_indicative?.filter(p => p.pm25 != null && tomorrowDate.format(new Date(p.time)) === tomorrowKey) : undefined;
  const cams = f?.cams_tomorrow ?? (baseline?.length === 24 ? Math.round(baseline.reduce((sum,p) => sum + (p.pm25 ?? 0),0)/24*10)/10 : null);
  const p50 = f?.tomorrow_p50 ?? selectedLocation.tomorrow;
  const p10 = f?.tomorrow_p10;
  const p90 = f?.tomorrow_p90;
  const today = f?.today_observed_mean ?? selectedLocation.today;

  return (
    <div className="space-y-6">
      {/* Forecast Range Card */}
      <section
        className="rounded-2xl border p-5 md:p-6 space-y-4"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--muted)" }}>
              {selectedLocation.name} · {t.forecast.title}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">
              Tomorrow: {p50 != null ? `${p50} µg/m³` : t.common.not_available}
            </h1>
          </div>
          <CategoryPill category={f?.category_p50 ?? pm25Category(p50)} />
        </div>

        <RangeBar p10={p10} p50={p50} p90={p90} />

        <div className="grid gap-3 sm:grid-cols-3 text-xs">
          <div className="rounded-xl border p-3" style={{ borderColor: "var(--line)" }}>
            <span style={{ color: "var(--muted)" }}>{selectedLocation.air_source ? t.live.mean + " · CAMS" : "Today observed"}</span>
            <p className="mt-1 text-base font-bold">
              {today != null ? `${today} µg/m³` : "—"}
            </p>
          </div>
          <div className="rounded-xl border p-3" style={{ borderColor: "var(--line)" }}>
            <span style={{ color: "var(--muted)" }}>Global CAMS tomorrow</span>
            <p className="mt-1 text-base font-bold">
              {cams != null ? `${cams} µg/m³` : "—"}
            </p>
          </div>
          <div className="rounded-xl border p-3" style={{ borderColor: "var(--line)" }}>
            <span style={{ color: "var(--muted)" }}>Confidence</span>
            <p className="mt-1 text-base font-bold">
              {f?.confidence_text ?? t.common.not_available}
            </p>
          </div>
        </div>
      </section>

      {/* AI Explainer Card */}
      <section
        className="rounded-2xl border p-5 space-y-3"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Sparkles size={16} style={{ color: "var(--teal)" }} />
            {t.forecast.explainer_title}
          </h2>
          {explain && (
            <span className="text-[11px]" style={{ color: "var(--muted)" }}>
              Generated by {explain.generated_by}
            </span>
          )}
        </div>

        {loading ? (
          <CardSkeleton lines={3} />
        ) : explain ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold">{explain.headline}</p>
            <ul className="list-disc pl-5 space-y-1 text-sm" style={{ color: "var(--muted)" }}>
              {explain.why.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        ) : (
          <div
            className="rounded-xl border p-4 text-sm space-y-1"
            style={{ borderColor: "var(--line)", background: "var(--page)" }}
          >
            <p className="font-medium">{offlineMsg}</p>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Forecast range: p10 = {p10 ?? "—"}, p50 = {p50 ?? "—"}, p90 ={" "}
              {p90 ?? "—"} µg/m³ ({f?.category_p50 ?? pm25Category(p50)}).
            </p>
          </div>
        )}
      </section>

      {/* Drivers */}
      <section
        className="rounded-2xl border p-5 space-y-3"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h2 className="text-base font-semibold">{t.forecast.drivers_title}</h2>
        {selectedLocation.drivers && selectedLocation.drivers.length > 0 ? (
          <div className="space-y-3">
            {selectedLocation.drivers.map((d) => {
              const isUp = d.direction === "up";
              return (
                <div key={d.label} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-medium">
                      {isUp ? (
                        <ArrowUpRight size={14} className="text-red-500" />
                      ) : (
                        <ArrowDownRight size={14} className="text-emerald-600" />
                      )}
                      {d.label}
                    </span>
                    <span className="font-semibold">
                      {d.contribution > 0 ? `+${d.contribution}` : d.contribution} µg/m³
                    </span>
                  </div>
                  <div
                    className="h-2 w-full rounded-full"
                    style={{ background: "var(--line)" }}
                  >
                    <div
                      className="h-2 rounded-full"
                      style={{
                        width: `${Math.min(100, Math.abs(d.contribution) * 1.5)}%`,
                        background: isUp ? "#ef4444" : "#22c55e",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs" style={{ color: "var(--muted)" }}>
            Driver breakdown unavailable.
          </p>
        )}
      </section>

      {/* How the forecast works */}
      <section
        className="rounded-2xl border p-5 space-y-2"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Info size={16} style={{ color: "var(--teal)" }} />
          {t.forecast.how_it_works}
        </h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>
          {f ? t.forecast.how_it_works_body : t.live.awaiting}
        </p>
      </section>
    </div>
  );
}
