"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  PhoneCall,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useSaansPlan } from "../../context/saansplan-context";
import { tomorrowSlot } from "../../lib/ist-hour";
import { fetchAdvice } from "../../lib/api";
import type { AdviceResponse, Persona } from "../../types/saansplan";
import { CardSkeleton } from "../../components/ui/cards";

const PERSONAS: Array<{ id: Persona; label: string }> = [
  { id: "parent", label: "Parent / School" },
  { id: "commuter", label: "Commuter" },
  { id: "elderly", label: "Elderly / respiratory-sensitive" },
  { id: "runner", label: "Runner" },
  { id: "outdoor_worker", label: "Outdoor worker" },
];

export default function RoutinePage() {
  const {
    replayDate, calendarHour, cityForecast, selectedLocation,
    dataGeneratedAt,
    persona,
    setPersona,
    routine,
    setRoutine,
    language,
    t,
  } = useSaansPlan();

  const [advice, setAdvice] = useState<AdviceResponse | null>(null);
  const [offlineMsg, setOfflineMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handlePlanDay() {
    if (!selectedLocation) return;
    if (calendarHour && !cityForecast) {
      setOfflineMsg("No city forecast is available for this selection.");
      return;
    }
    setLoading(true);
    const res = await fetchAdvice({
      issue_date: replayDate,
      location_id: selectedLocation.id,
      persona,
      language,
      routine,
    });
    if (res.ok) {
      setAdvice(res.data);
      setOfflineMsg(null);
    } else {
      setAdvice(null);
      setOfflineMsg(res.error);
    }
    setLoading(false);
  }

  function updateItem(idx: number, field: "label" | "time", val: string) {
    const next = routine.map((item, i) =>
      i === idx ? { ...item, [field]: val } : item,
    );
    setRoutine(next);
  }

  function addItem() {
    setRoutine([...routine, { label: "Outdoor errand", time: "15:00" }]);
  }

  function removeItem(idx: number) {
    if (routine.length <= 1) return;
    setRoutine(routine.filter((_, i) => i !== idx));
  }

  if (!selectedLocation) return <CardSkeleton lines={5} />;

  const f = selectedLocation.forecast;

  return (
    <div className="space-y-6">
      <section
        className="rounded-2xl border p-5 md:p-6 space-y-4"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <CalendarClock size={22} style={{ color: "var(--teal)" }} />
          {t.routine.title} — {selectedLocation.name}
        </h1>

        <div className="space-y-2">
          <p
            className="text-xs font-semibold"
            style={{ color: "var(--muted)" }}
          >
            {t.routine.persona_label}
          </p>
          <div className="flex flex-wrap gap-2">
            {PERSONAS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPersona(p.id)}
                className="min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold"
                style={{
                  background: persona === p.id ? "var(--teal)" : "transparent",
                  color: persona === p.id ? "#fff" : "var(--ink)",
                  borderColor: "var(--line)",
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p
              className="text-xs font-semibold"
              style={{ color: "var(--muted)" }}
            >
              Your daily schedule
            </p>
            <button
              type="button"
              onClick={addItem}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold"
              style={{ borderColor: "var(--line)" }}
            >
              <Plus size={14} /> Add slot
            </button>
          </div>
          <div className="space-y-2">
            {routine.map((item, idx) => {
              const stamp = Date.parse(dataGeneratedAt ?? "");
              const hour = tomorrowSlot(
                selectedLocation.weather_hourly,
                item.time,
                stamp,
              );
              const air = tomorrowSlot(
                selectedLocation.pm25_hourly_indicative,
                item.time,
                stamp,
              );
              return (
                <div key={idx} className="flex flex-wrap items-center gap-2">
                  <input
                    type="time"
                    value={item.time}
                    onChange={(e) => updateItem(idx, "time", e.target.value)}
                    className="min-h-[40px] rounded-xl border bg-transparent px-3 text-xs"
                    style={{ borderColor: "var(--line)" }}
                  />
                  <input
                    type="text"
                    value={item.label}
                    onChange={(e) => updateItem(idx, "label", e.target.value)}
                    className="min-h-[40px] flex-1 min-w-[160px] rounded-xl border bg-transparent px-3 text-xs"
                    style={{ borderColor: "var(--line)" }}
                  />
                  <button
                    type="button"
                    onClick={() => removeItem(idx)}
                    aria-label="Remove slot"
                    className="grid min-h-[40px] min-w-[40px] place-items-center rounded-xl border"
                    style={{
                      borderColor: "var(--line)",
                      color: "var(--muted)",
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                  {(hour?.temperature_c != null || air?.pm25 != null) && (
                    <p
                      className="w-full text-xs"
                      style={{ color: "var(--muted)" }}
                    >
                      {t.common.tomorrow} · {item.time} IST
                      {hour?.temperature_c != null &&
                        " · " + hour.temperature_c + " °C"}
                      {air?.pm25 != null && " · PM2.5 " + air.pm25 + " µg/m³"}
                      {selectedLocation.air_source && " · CAMS / Open-Meteo"}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handlePlanDay()}
          disabled={loading}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          style={{ background: "var(--teal)" }}
        >
          <Sparkles size={16} />
          {loading ? "Planning…" : t.routine.plan_my_day}
        </button>
      </section>

      {advice && (
        <section
          className="rounded-2xl border p-5 space-y-4"
          style={{ background: "var(--panel)", borderColor: "var(--line)" }}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">{advice.verdict}</h2>
            <span className="text-[11px]" style={{ color: "var(--muted)" }}>
              {advice.generated_by}
            </span>
          </div>

          <div className="space-y-2">
            {advice.day_plan.map((slot, i) => (
              <div
                key={`${slot.time}-${i}`}
                className="rounded-xl border p-3 text-sm"
                style={{
                  borderColor: "var(--line)",
                  background: "var(--page)",
                }}
              >
                <span className="font-semibold">
                  {slot.time} · {slot.label}
                </span>
                <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
                  {slot.advice}
                </p>
              </div>
            ))}
          </div>

          {advice.health_notes.length > 0 && (
            <div className="space-y-1 text-xs">
              <p className="font-semibold">Health notes</p>
              <ul
                className="list-disc pl-5 space-y-1"
                style={{ color: "var(--muted)" }}
              >
                {advice.health_notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </div>
          )}

          {advice.see_doctor_if.length > 0 && (
            <div className="rounded-xl border border-red-300 bg-red-50/70 p-4 text-xs text-red-900 space-y-1.5">
              <p className="flex items-center gap-1.5 font-bold">
                <AlertTriangle size={14} />
                {t.routine.see_doctor_if}
              </p>
              <ul className="list-disc pl-5 space-y-0.5">
                {advice.see_doctor_if.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p className="flex items-center gap-1 font-bold pt-1">
                <PhoneCall size={13} />
                {t.routine.emergency}
              </p>
            </div>
          )}

          <p className="text-[11px]" style={{ color: "var(--muted)" }}>
            Sources: {advice.sources.join(", ") || "CPCB"}
          </p>
        </section>
      )}

      {offlineMsg && (
        <section
          className="rounded-2xl border p-5 space-y-2 text-sm"
          style={{ background: "var(--panel)", borderColor: "var(--line)" }}
        >
          <p className="font-semibold">{offlineMsg}</p>
          <p className="text-xs" style={{ color: "var(--muted)" }}>
            {selectedLocation.name} tomorrow forecast: likely{" "}
            {f?.tomorrow_p50 ?? selectedLocation.tomorrow ?? "—"} µg/m³ (
            {f?.category_p50 ?? "Unavailable"}).
          </p>
        </section>
      )}

      {/* Fixed Disclaimer */}
      <div
        className="rounded-2xl border p-4 text-xs"
        style={{
          background: "var(--panel)",
          borderColor: "var(--line)",
          color: "var(--muted)",
        }}
      >
        {t.routine.disclaimer}
      </div>
    </div>
  );
}
