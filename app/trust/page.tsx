"use client";

import React from "react";
import dynamic from "next/dynamic";
import { ShieldCheck, ThumbsUp } from "lucide-react";
import { useSaansPlan } from "../../context/saansplan-context";

import { CityScorecard } from "../../components/ui/city-forecast";
import { CardSkeleton } from "../../components/ui/cards";

const ActualVsPredictedAndErrorCharts = dynamic(
  () =>
    import("../../components/charts/trust-charts").then(
      (m) => m.ActualVsPredictedAndErrorCharts,
    ),
  { ssr: false, loading: () => <CardSkeleton lines={6} /> },
);

const MaeByMonthChart = dynamic(
  () =>
    import("../../components/charts/trust-charts").then(
      (m) => m.MaeByMonthChart,
    ),
  { ssr: false, loading: () => <CardSkeleton lines={4} /> },
);

export default function TrustPage() {
  const {
    cityEvaluation,
    evaluationData,
    loadingEvaluation,
    selectedLocation,
    feedback,
    t,
  } = useSaansPlan();

  if (cityEvaluation) return <CityScorecard evaluation={cityEvaluation}/>;

  if (loadingEvaluation && !evaluationData) {
    return <CardSkeleton lines={8} />;
  }

  if (!evaluationData) {
    return (
      <div
        className="rounded-2xl border p-6 text-sm"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h1 className="mb-2 text-xl font-semibold">{t.trust.title}</h1>
        Model scores will appear here when an evaluated prediction model is connected.
        <p className="mt-3">{t.common.was_this_right} · {t.common.yes} {feedback.yes} · {t.common.no} {feedback.no}</p>
      </div>
    );
  }

  const modelRows = [
    { key: "saansplan", name: "SaansPlan", ...evaluationData.models.saansplan },
    {
      key: "persistence",
      name: "Tomorrow = today (Persistence)",
      ...evaluationData.models.persistence,
    },
    { key: "cams_raw", name: "Raw CAMS", ...evaluationData.models.cams_raw },
    {
      key: "rolling7",
      name: "7-day average",
      ...evaluationData.models.rolling7,
    },
  ];
  const bestMae = Math.min(...modelRows.map((m) => m.mae));
  const bestRmse = Math.min(...modelRows.map((m) => m.rmse));
  const bestSkill = Math.max(...modelRows.map((m) => m.skill_vs_persistence));

  const wb = evaluationData.weather_benefit;
  const weatherImprovementPct =
    wb && wb.mae_without_weather > 0
      ? Math.round(
          ((wb.mae_without_weather - wb.mae_with_weather) /
            wb.mae_without_weather) *
            1000,
        ) / 10
      : null;

  const locSeries =
    (selectedLocation && evaluationData.series[selectedLocation.id]) ||
    Object.values(evaluationData.series)[0] ||
    [];

  return (
    <div className="space-y-6">
      <section
        className="rounded-2xl border p-5 md:p-6 space-y-2"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <ShieldCheck size={22} style={{ color: "var(--teal)" }} />
            {t.trust.title}
          </h1>
          <span className="text-xs" style={{ color: "var(--muted)" }}>
            Test period: {evaluationData.test_period} · Samples:{" "}
            {evaluationData.sample_count}
          </span>
        </div>
        <p className="text-sm" style={{ color: "var(--muted)" }}>
          {Math.round(evaluationData.range_coverage_p10_p90 * 100)}% of real values
          fell inside our p10–p90 range (target 80%).
        </p>
      </section>

      {/* Scorecard */}
      <section
        className="rounded-2xl border p-5 space-y-3 overflow-x-auto"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h2 className="text-base font-semibold">{t.trust.scorecard}</h2>
        <table className="w-full text-left text-xs md:text-sm border-collapse">
          <thead>
            <tr className="border-b" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
              <th className="py-2 pr-3">Model</th>
              <th className="py-2 px-3">MAE (µg/m³)</th>
              <th className="py-2 px-3">RMSE (µg/m³)</th>
              <th className="py-2 pl-3">Skill vs Persistence</th>
            </tr>
          </thead>
          <tbody>
            {modelRows.map((m) => (
              <tr key={m.key} className="border-b" style={{ borderColor: "var(--line)" }}>
                <td className="py-2.5 pr-3 font-semibold">{m.name}</td>
                <td className="py-2.5 px-3">
                  <span className={m.mae === bestMae ? "font-bold text-emerald-600" : ""}>
                    {m.mae.toFixed(1)}
                  </span>
                </td>
                <td className="py-2.5 px-3">
                  <span className={m.rmse === bestRmse ? "font-bold text-emerald-600" : ""}>
                    {m.rmse.toFixed(1)}
                  </span>
                </td>
                <td className="py-2.5 pl-3">
                  <span
                    className={
                      m.skill_vs_persistence === bestSkill
                        ? "font-bold text-emerald-600"
                        : ""
                    }
                  >
                    {(m.skill_vs_persistence * 100).toFixed(0)}%
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Actual vs Predicted & Error Chart */}
      <section
        className="rounded-2xl border p-5 space-y-4"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h2 className="text-base font-semibold">
          {t.trust.actual_vs_pred} — {selectedLocation?.name ?? "Delhi NCR"}
        </h2>
        <ActualVsPredictedAndErrorCharts series={locSeries} />
      </section>

      {/* MAE by month & Weather Benefit */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section
          className="rounded-2xl border p-5 space-y-3"
          style={{ background: "var(--panel)", borderColor: "var(--line)" }}
        >
          <h2 className="text-base font-semibold">MAE by Month</h2>
          <MaeByMonthChart data={evaluationData.mae_by_month} />
        </section>

        <section
          className="rounded-2xl border p-5 space-y-4"
          style={{ background: "var(--panel)", borderColor: "var(--line)" }}
        >
          <h2 className="text-base font-semibold">{t.trust.weather_help}</h2>
          {wb ? (
            <div className="space-y-2 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div
                  className="rounded-xl border p-3"
                  style={{ borderColor: "var(--line)" }}
                >
                  <p className="text-xs" style={{ color: "var(--muted)" }}>
                    MAE without weather
                  </p>
                  <p className="text-xl font-bold">{wb.mae_without_weather} µg/m³</p>
                </div>
                <div
                  className="rounded-xl border p-3"
                  style={{ borderColor: "var(--line)" }}
                >
                  <p className="text-xs" style={{ color: "var(--muted)" }}>
                    MAE with weather
                  </p>
                  <p className="text-xl font-bold">{wb.mae_with_weather} µg/m³</p>
                </div>
              </div>
              <p className="text-sm font-semibold">
                Improvement:{" "}
                <span
                  className={
                    (weatherImprovementPct ?? 0) >= 0
                      ? "text-emerald-600"
                      : "text-red-600"
                  }
                >
                  {weatherImprovementPct != null ? `${weatherImprovementPct}%` : "—"}
                </span>
              </p>
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                Period: {wb.evaluation_period} · Samples: {wb.sample_count}
              </p>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>
              Experiment pending
            </p>
          )}

          <div
            className="rounded-xl border p-3 text-xs"
            style={{ borderColor: "var(--line)", background: "var(--page)" }}
          >
            <ThumbsUp size={13} className="mr-1 inline" />
            Local &ldquo;Was this right?&rdquo; feedback: Yes {feedback.yes} · No{" "}
            {feedback.no} ({t.common.feedback_note})
          </div>
        </section>
      </div>

      {/* Severe-day catcher */}
      <section
        className="rounded-2xl border p-5 space-y-3 overflow-x-auto"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h2 className="text-base font-semibold">{t.trust.severe_catcher}</h2>
        <table className="w-full text-left text-xs md:text-sm border-collapse">
          <thead>
            <tr className="border-b" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
              <th className="py-2 pr-3">Threshold</th>
              <th className="py-2 px-3">Rule / Baseline</th>
              <th className="py-2 px-3">Hit rate</th>
              <th className="py-2 pl-3">False-alarm ratio</th>
            </tr>
          </thead>
          <tbody>
            {evaluationData.thresholds.map((row, idx) => (
              <tr
                key={`${row.threshold_ugm3}-${row.rule}-${idx}`}
                className="border-b"
                style={{ borderColor: "var(--line)" }}
              >
                <td className="py-2 pr-3 font-semibold">
                  ≥ {row.threshold_ugm3} µg/m³
                </td>
                <td className="py-2 px-3">{row.rule}</td>
                <td className="py-2 px-3">{Math.round(row.hit_rate * 100)}%</td>
                <td className="py-2 pl-3">
                  {Math.round(row.false_alarm_ratio * 100)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Feature Importance + Notes */}
      <section
        className="rounded-2xl border p-5 space-y-3"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h2 className="text-base font-semibold">{t.trust.feature_importance}</h2>
        <div className="space-y-2">
          {evaluationData.feature_importance.slice(0, 10).map((f) => (
            <div key={f.feature} className="space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="font-medium">{f.label}</span>
                <span style={{ color: "var(--muted)" }}>
                  {Math.round(f.importance * 100)}%
                </span>
              </div>
              <div
                className="h-2 w-full rounded-full"
                style={{ background: "var(--line)" }}
              >
                <div
                  className="h-2 rounded-full"
                  style={{
                    width: `${Math.min(100, Math.round(f.importance * 250))}%`,
                    background: "var(--teal)",
                  }}
                />
              </div>
            </div>
          ))}
        </div>
        {evaluationData.notes.length > 0 && (
          <ul className="mt-3 list-disc pl-5 text-xs space-y-1" style={{ color: "var(--muted)" }}>
            {evaluationData.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </section>

    </div>
  );
}
