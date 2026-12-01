"use client";

import React, { useMemo } from "react";
import { Layer, Marker, Source } from "react-map-gl/maplibre";
import { Navigation } from "lucide-react";
import type { ForecastLocationRecord, MapLayerType } from "../../types/saansplan";
import { windArrowRotation } from "../../lib/air-quality";

function tempColor(c: number | null): string {
  if (c == null) return "#94a3b8";
  if (c < 10) return "#2563eb"; // cold blue
  if (c < 16) return "#06b6d4"; // cool cyan
  if (c < 22) return "#f59e0b"; // warm amber
  if (c < 28) return "#f97316"; // hot orange
  return "#dc2626"; // very hot red
}

function rainColor(mm: number | null): string {
  if (mm == null) return "#94a3b8";
  if (mm <= 0) return "#cbd5e1";
  if (mm < 1) return "#60a5fa";
  if (mm < 3) return "#2563eb";
  return "#1e3a8a";
}

function ventColor(cls: string | undefined): string {
  if (cls === "Poor") return "#ef4444";
  if (cls === "Fair") return "#f59e0b";
  if (cls === "Good") return "#22c55e";
  return "#94a3b8";
}

export function WeatherOverlayLayer({
  locations,
  activeLayer,
  windOverlay,
  hourIndex,
  selectedId,
  onSelect,
}: {
  locations: ForecastLocationRecord[];
  activeLayer: MapLayerType;
  windOverlay: boolean;
  hourIndex: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const showWeatherCircles =
    activeLayer === "temperature" ||
    activeLayer === "rainfall" ||
    activeLayer === "ventilation";

  const showWindArrows = activeLayer === "wind" || windOverlay;

  const geojson = useMemo(() => {
    return {
      type: "FeatureCollection" as const,
      features: locations.map((loc) => {
        const w = loc.weather_hourly?.[hourIndex];
        let color = "#94a3b8";
        let label = "—";
        if (activeLayer === "temperature") {
          color = tempColor(w?.temperature_c ?? null);
          label = w?.temperature_c != null ? `${w.temperature_c}°C` : "—";
        } else if (activeLayer === "rainfall") {
          color = rainColor(w?.rainfall_mm ?? null);
          label = w?.rainfall_mm != null ? `${w.rainfall_mm}mm` : "—";
        } else if (activeLayer === "ventilation") {
          color = ventColor(w?.ventilation_class);
          label = w?.ventilation_class ?? "Unavailable";
        }
        return {
          type: "Feature" as const,
          geometry: { type: "Point" as const, coordinates: loc.coordinates },
          properties: {
            id: loc.id,
            name: loc.name,
            color,
            label,
          },
        };
      }),
    };
  }, [locations, activeLayer, hourIndex]);

  return (
    <>
      <Source id="weather-stations" type="geojson" data={geojson}>
        <Layer
          id="weather-station-circles"
          type="circle"
          layout={{ visibility: showWeatherCircles ? "visible" : "none" }}
          paint={{
            "circle-radius": 9,
            "circle-color": ["get", "color"],
            "circle-stroke-width": 2,
            "circle-stroke-color": "#ffffff",
          }}
        />
      </Source>

      {showWeatherCircles &&
        locations.map((loc) => {
          const w = loc.weather_hourly?.[hourIndex];
          const text =
            activeLayer === "temperature"
              ? w?.temperature_c != null
                ? `${w.temperature_c}°C`
                : "—"
              : activeLayer === "rainfall"
                ? w?.rainfall_mm != null
                  ? `${w.rainfall_mm} mm`
                  : "—"
                : w?.ventilation_class ?? "—";
          return (
            <Marker
              key={`wx-${loc.id}`}
              longitude={loc.coordinates[0]}
              latitude={loc.coordinates[1]}
              anchor="bottom"
            >
              <button
                type="button"
                className={"pin " + (loc.id === selectedId ? "chosen" : "")}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(loc.id);
                }}
              >
                <i
                  style={{
                    background:
                      activeLayer === "temperature"
                        ? tempColor(w?.temperature_c ?? null)
                        : activeLayer === "rainfall"
                          ? rainColor(w?.rainfall_mm ?? null)
                          : ventColor(w?.ventilation_class),
                  }}
                />
                {loc.name} · {text}
              </button>
            </Marker>
          );
        })}

      {showWindArrows &&
        locations.map((loc) => {
          const w = loc.weather_hourly?.[hourIndex];
          const rot = windArrowRotation(w?.wind_direction_deg);
          const speed = w?.wind_speed_kmh;
          if (rot == null || speed == null) return null;
          const size = Math.min(26, Math.max(14, Math.round(12 + speed * 0.6)));
          return (
            <Marker
              key={`wind-${loc.id}`}
              longitude={loc.coordinates[0]}
              latitude={loc.coordinates[1]}
              anchor="center"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(loc.id);
                }}
                title={`${loc.name}: ${speed} km/h`}
                className="flex flex-col items-center gap-0.5 rounded-full bg-white/85 px-1.5 py-0.5 text-[10px] font-bold text-slate-900 shadow"
              >
                <Navigation
                  size={size}
                  style={{
                    transform: `rotate(${rot}deg)`,
                    color: "#0284c7",
                    fill: "#0284c7",
                  }}
                />
                <span>{speed} km/h</span>
              </button>
            </Marker>
          );
        })}
    </>
  );
}
