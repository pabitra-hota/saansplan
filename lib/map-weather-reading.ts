import type { ForecastLocationRecord, MapLayerType } from "../types/saansplan";

const metrics = {
  temperature: ["Temperature", "temperature_c", "°C"],
  wind: ["Wind speed", "wind_speed_kmh", "km/h"],
  rainfall: ["Rainfall", "rainfall_mm", "mm"],
  ventilation: ["Air-clearing power", "ventilation_m2s", "m²/s"],
} as const;

export function mapWeatherReading(layer: MapLayerType, location: ForecastLocationRecord | undefined, hour: number) {
  if (layer === "pollution") return null;
  const [label, field, unit] = metrics[layer];
  const weather = location?.weather_hourly?.[hour];
  return { label, value: weather?.[field] ?? null, unit, time: weather?.time };
}
