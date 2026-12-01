"use client";

import React from "react";
import { categoryBadgeStyle } from "../../lib/air-quality";

export function CategoryPill({ category, label = category }: { category: string; label?: string }) {
  const s = categoryBadgeStyle(category);
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold"
      style={{ background: s.bg, color: s.fg }}
    >
      <span
        className="h-2 w-2 rounded-full"
        style={{ background: s.dot }}
      />
      {label}
    </span>
  );
}

/**
 * Range bar with a dot: shows p10–p90 interval and p50 dot on a 0–350 µg/m³ scale.
 */
export function RangeBar({
  p10,
  p50,
  p90,
  maxScale = 350,
}: {
  p10: number | null | undefined;
  p50: number | null | undefined;
  p90: number | null | undefined;
  maxScale?: number;
}) {
  if (p10 == null || p50 == null || p90 == null) {
    return (
      <div
        className="rounded-xl border px-3 py-2 text-xs"
        style={{ borderColor: "var(--line)", color: "var(--muted)" }}
      >
        Range unavailable
      </div>
    );
  }
  const scale = Math.max(maxScale, p90 * 1.1, 100);
  const leftPct = Math.min(100, Math.max(0, (p10 / scale) * 100));
  const widthPct = Math.min(100 - leftPct, Math.max(2, ((p90 - p10) / scale) * 100));
  const dotPct = Math.min(98, Math.max(2, (p50 / scale) * 100));

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-semibold">
          Likely {p50} ({p10}–{p90}) µg/m³
        </span>
        <span style={{ color: "var(--muted)" }}>p10 – p50 – p90</span>
      </div>
      <div
        className="relative h-3 w-full rounded-full"
        style={{ background: "var(--line)" }}
        role="img"
        aria-label={`PM2.5 forecast range from ${p10} to ${p90}, likely ${p50} µg/m³`}
      >
        <div
          className="absolute top-0 bottom-0 rounded-full opacity-45"
          style={{
            left: `${leftPct}%`,
            width: `${widthPct}%`,
            background: "var(--teal)",
          }}
        />
        <div
          className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
          style={{ left: `${dotPct}%`, background: "var(--teal)" }}
        />
      </div>
    </div>
  );
}

export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div
      className="animate-pulse rounded-2xl border p-5 space-y-3"
      style={{ background: "var(--panel)", borderColor: "var(--line)" }}
    >
      <div className="h-4 w-1/3 rounded bg-slate-300/40" />
      {Array.from({ length: lines }).map((_, idx) => (
        <div key={idx} className="h-3 w-full rounded bg-slate-300/30" />
      ))}
    </div>
  );
}
