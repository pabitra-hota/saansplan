"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Navigation, Search, X } from "lucide-react";
import { useSaansPlan } from "../../context/saansplan-context";
import { fetchNearest } from "../../lib/api";
import { band } from "../../lib/pollution-colors";

export function LocationPromptBanner() {
  const {
    locations,
    setSelectedLocationId,
    setNearestNotice,
    locationPromptDismissed,
    dismissLocationPrompt,
    setPickerOpen,
    t,
  } = useSaansPlan();
  const [busy, setBusy] = useState(false);

  if (locationPromptDismissed) return null;

  async function handleUseMyLocation() {
    setBusy(true);
    try {
      if (typeof navigator !== "undefined" && navigator.geolocation) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            async (pos) => {
              const res = await fetchNearest(
                pos.coords.latitude,
                pos.coords.longitude,
                locations,
              );
              if (res) {
                setSelectedLocationId(res.location_id);
                const locName =
                  locations.find((l) => l.id === res.location_id)?.name ??
                  res.location_id;
                setNearestNotice(
                  `Nearest station: ${locName} · ${res.distance_km} km`,
                );
              }
              dismissLocationPrompt();
              resolve();
            },
            async () => {
              // Permission denied or failed -> IP city-level fallback
              await fallbackIpLookup();
              resolve();
            },
            { timeout: 6000, maximumAge: 300000 },
          );
        });
      } else {
        await fallbackIpLookup();
      }
    } finally {
      setBusy(false);
    }
  }

  async function fallbackIpLookup() {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const res = await fetch("https://ipapi.co/json/", {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as { city?: string };
        const city = json.city;
        if (!city) throw new Error("City unavailable");
        setNearestNotice(
          `Approximate (internet provider) location: ${city}. Pick your area for accuracy.`,
        );
      } else {
        setNearestNotice(
          "Location unavailable. Choose your monitoring station.",
        );
      }
    } catch {
      setNearestNotice("Location unavailable. Choose your monitoring station.");
    }
    dismissLocationPrompt();
    setPickerOpen(true);
  }

  return (
    <div
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm"
      style={{
        background: "var(--panel)",
        borderColor: "var(--line)",
      }}
    >
      <div className="flex items-center gap-2.5">
        <Navigation size={16} style={{ color: "var(--teal)" }} />
        <span>{t.common.use_my_location}</span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleUseMyLocation}
          disabled={busy}
          className="min-h-[44px] rounded-xl px-4 py-2 text-xs font-semibold text-white transition"
          style={{ background: "var(--teal)" }}
        >
          {busy ? "Locating…" : "Use my location"}
        </button>
        <button
          type="button"
          onClick={() => {
            dismissLocationPrompt();
            setPickerOpen(true);
          }}
          className="min-h-[44px] rounded-xl border px-3 py-2 text-xs font-medium"
          style={{ borderColor: "var(--line)" }}
        >
          Pick manually
        </button>
        <button
          type="button"
          aria-label="Dismiss location prompt"
          onClick={dismissLocationPrompt}
          className="grid min-h-[44px] min-w-[44px] place-items-center rounded-xl"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

export function LocalityPickerModal() {
  const {
    locations,
    selectedLocationId,
    setSelectedLocationId,
    pickerOpen,
    setPickerOpen,
    t,
  } = useSaansPlan();
  const [query, setQuery] = useState("");

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (pickerOpen) {
      setQuery("");
      dialog.current?.showModal();
    }
  }, [pickerOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return locations;
    return locations.filter(
      (l) => l.name.toLowerCase().includes(q) || l.id.toLowerCase().includes(q),
    );
  }, [locations, query]);

  if (!pickerOpen) return null;

  return (
    <dialog
      ref={dialog}
      onCancel={() => setPickerOpen(false)}
      className="station-dialog"
      aria-modal="true"
      aria-label="Select locality"
    >
      <div
        className="w-full max-w-md rounded-2xl border p-5 shadow-xl"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">Select Delhi NCR Locality</h2>
          <button
            type="button"
            onClick={() => setPickerOpen(false)}
            aria-label="Close locality picker"
            className="grid min-h-[44px] min-w-[44px] place-items-center rounded-xl"
          >
            <X size={18} />
          </button>
        </div>
        <div
          className="mb-3 flex items-center gap-2 rounded-xl border px-3 py-2"
          style={{ borderColor: "var(--line)" }}
        >
          <Search size={16} style={{ color: "var(--muted)" }} />
          <input
            type="text"
            aria-label={t.common.search_locality}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.common.search_locality}
            className="w-full bg-transparent text-sm outline-none"
            autoFocus
          />
        </div>
        <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
          {filtered.map((loc) => {
            const mean = loc.today;
            const [cat, , color] = band(mean);
            const active = loc.id === selectedLocationId;
            return (
              <button
                key={loc.id}
                type="button"
                onClick={() => {
                  setSelectedLocationId(loc.id);
                  setPickerOpen(false);
                }}
                className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition"
                style={{
                  background: active ? "var(--page)" : "transparent",
                  border: active
                    ? "1px solid var(--teal)"
                    : "1px solid transparent",
                }}
              >
                <span className="flex items-center gap-2 font-medium">
                  <MapPin size={14} style={{ color: "var(--teal)" }} />
                  {loc.name}
                </span>
                <span className="flex items-center gap-2 text-xs">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full"
                    style={{ background: color }}
                  />
                  <span>
                    {mean != null ? `${mean} µg/m³ · 24h` : "—"} · {cat}
                  </span>
                </span>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <p
              className="py-6 text-center text-xs"
              style={{ color: "var(--muted)" }}
            >
              No matching localities found.
            </p>
          )}
        </div>
      </div>
    </dialog>
  );
}
