import { z } from "zod";
import { localities } from "./model-locations";
import {
  classifyVentilation,
  computeVentilationCoefficient,
} from "./air-quality";
import type {
  ForecastApiResponse,
  ForecastLocationRecord,
} from "../types/saansplan";

const fields = [
  "temperature_2m",
  "relative_humidity_2m",
  "wind_speed_10m",
  "wind_direction_10m",
  "rain",
  "surface_pressure",
  "boundary_layer_height",
];
const series = z.object({
  location_id: z.number().int().nonnegative().optional(),
  hourly: z.record(z.string(), z.array(z.number().nullable())),
  current: z
    .object({ time: z.number(), pm2_5: z.number().nullable() })
    .optional(),
});

async function requestSeries(
  endpoint: string,
  parameters: Record<string, string>,
) {
  const query = new URLSearchParams({
    latitude: localities.map((l) => l.coordinates[1]).join(","),
    longitude: localities.map((l) => l.coordinates[0]).join(","),
    timeformat: "unixtime",
    forecast_hours: "72",
    past_hours: "48",
    ...parameters,
  });
  const response = await fetch(endpoint + "?" + query, {
    next: { revalidate: 600 },
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) throw new Error("Provider unavailable");
  const rows = z.array(series).parse(await response.json());
  return new Map(rows.map((row, index) => [row.location_id ?? index, row]));
}

export async function publicConditions(reference?: number): Promise<ForecastApiResponse> {
  const [weather, air] = await Promise.allSettled([
    requestSeries("https://api.open-meteo.com/v1/forecast", {
      hourly: fields.join(","),
    }),
    requestSeries("https://air-quality-api.open-meteo.com/v1/air-quality", {
      current: "pm2_5",
      hourly: "pm2_5",

    }),
  ]);
  const now = reference ?? Date.now();
  const hour = Math.floor((now + (reference == null ? 0 : 1800000)) / 3600000) * 3600;
  const locations = localities.map((loc, index): ForecastLocationRecord => {
    const wx =
      weather.status === "fulfilled"
        ? weather.value.get(index)?.hourly
        : undefined;
    const aq = air.status === "fulfilled" ? air.value.get(index) : undefined;
    const weatherHours = (wx?.time ?? []).flatMap((time, i) => {
      if (!wx || time == null || time < hour) return [];
      const [
        temperature_c,
        humidity_pct,
        wind_speed_kmh,
        wind_direction_deg,
        rainfall_mm,
        pressure_hpa,
        boundary_layer_height_m,
      ] = fields.map((field) => wx[field]?.[i] ?? null);
      const ventilation_m2s = computeVentilationCoefficient(
        boundary_layer_height_m,
        wind_speed_kmh,
      );
      return [
        {
          time: new Date(time * 1000).toISOString(),
          temperature_c,
          humidity_pct,
          wind_speed_kmh,
          wind_direction_deg,
          rainfall_mm,
          pressure_hpa,
          boundary_layer_height_m,
          ventilation_m2s,
          ventilation_class: classifyVentilation(ventilation_m2s),
        },
      ];
    });
    const points = (aq?.hourly.time ?? []).flatMap((time, i) =>
      time == null ? [] : [{ time, pm25: aq?.hourly.pm2_5?.[i] ?? null }],
    );
    const past = points.filter(
      (p) => p.time > hour - 86400 && p.time <= hour && p.pm25 != null,
    );
    const point = points.find(p => p.time === hour);
    const current = reference == null && aq?.current?.pm2_5 != null ? aq.current : point && { time: point.time, pm2_5: point.pm25 };
    return {
      ...loc,
      coordinates: [loc.coordinates[0], loc.coordinates[1]],
      today:
        past.length === 24
          ? Math.round(
              (past.reduce((sum, p) => sum + (p.pm25 ?? 0), 0) / 24) * 10,
            ) / 10
          : null,
      tomorrow: null,
      weather_hourly: weatherHours,
      weather_source: "Open-Meteo",
      air_source: "CAMS via Open-Meteo",
      current_air:
        current &&
        current.time >= hour - 3600 &&
        current.time <= now / 1000 + (reference == null ? 0 : 3599) &&
        current.pm2_5 != null
          ? {
              time: new Date(current.time * 1000).toISOString(),
              pm25: current.pm2_5,
            }
          : undefined,
      pm25_hourly_indicative: points
        .filter((p) => p.time >= hour)
        .map((p) => ({ ...p, time: new Date(p.time * 1000).toISOString() })),
    };
  });
  if (
    !locations.some(
      (l) => l.current_air || l.weather_hourly?.length || l.today != null || l.pm25_hourly_indicative?.length,
    )
  )
    throw new Error("Conditions unavailable");
  return {
    generated_at: new Date(now).toISOString(),
    locations,
    map_surfaces: [],
  };
}
