import { readFile } from "node:fs/promises";
import path from "node:path";
import { localities } from "./model-locations";
import { istHourKey } from "./ist-hour";
import type {
  ForecastApiResponse,
  ForecastLocationRecord,
} from "../types/saansplan";

// These processed files are immutable while the app is running. Index once by
// local date so changing an hour only reads the relevant day(s).
const indexes = new Map<string, Promise<Map<string, string[]>>>();
const files = {
  city: path.join(process.cwd(), "aimodel/data/processed/delhi_city_daily.csv"),
  predictions: path.join(
    process.cwd(),
    "aimodel/data/processed/test_predictions.csv",
  ),
  legacy: path.join(
    process.cwd(),
    "aimodel/data/processed/stations_hourly_aqi_2017_23.csv",
  ),
  daily: path.join(
    process.cwd(),
    "aimodel/data/processed/stations_daily_2024_25.csv",
  ),
  hourly: path.join(
    process.cwd(),
    "aimodel/data/processed/stations_hourly_2024_25.csv",
  ),
};
function rowsByDate(file: keyof typeof files) {
  const cached = indexes.get(file);
  if (cached) return cached;
  const pending = readFile(files[file], "utf8")
    .then((csv) => {
      const days = new Map<string, string[]>();
      for (const line of csv.trimEnd().split(/\r?\n/).slice(1)) {
        const day =
          file === "predictions" ? line.split(",")[1] : line.slice(0, 10);
        const rows = days.get(day);
        if (rows) rows.push(line);
        else days.set(day, [line]);
      }
      return days;
    })
    .catch((error) => {
      indexes.delete(file);
      throw error;
    });
  indexes.set(file, pending);
  return pending;
}

function numeric(value: string | undefined) {
  return value?.trim() && Number.isFinite(Number(value)) ? Number(value) : null;
}

export async function archivedConditions(
  stamp: number,
): Promise<ForecastApiResponse> {
  const start = istHourKey(stamp - 23 * 3600000).replace("T", " ");
  const end = istHourKey(stamp).replace("T", " ");
  const sums = new Map<string, number[]>();
  const locations = localities.map((loc): ForecastLocationRecord => ({
    ...loc,
    today: null,
    tomorrow: null,
    air_source: "CPCB hourly archive",
    weather_source: "CPCB hourly archive",
  }));
  const day = end.slice(0, 10);
  const lookup = new Map(locations.map((l) => [l.id, l]));
  const response: ForecastApiResponse = {
    generated_at: new Date(stamp).toISOString(),
    archive: true,
    locations,
    map_surfaces: [],
  };
  const city = lookup.get("delhi")!;
  const cityRow = (await rowsByDate("city")).get(day)?.[0];
  if (cityRow) {
    // The pollutant description can contain quoted commas. AQI is the
    // second field, and PM2.5 and hours measured are the final two fields.
    const fields = cityRow.split(",");
    city.daily_observation = {
      date: day,
      aqi: numeric(fields[1]),
      pm25: numeric(fields.at(-2)),
    };
  }

  const issue = istHourKey(stamp - (end.slice(-2) < "18" ? 86400000 : 0)).slice(
    0,
    10,
  );
  for (const line of (await rowsByDate("predictions")).get(issue) ?? []) {
    const [metric, , target, , point] = line.split(",");
    if (metric !== "pm25" && metric !== "aqi") continue;
    response.saved_prediction ??= {
      issue_date: issue,
      target_date: target,
      pm25: null,
      aqi: null,
    };
    response.saved_prediction[metric] = numeric(point);
  }

  if (day < "2024-01-01") {
    if (day >= "2017-01-01") {
      for (const line of (await rowsByDate("legacy")).get(day) ?? []) {
        const [time, id, raw] = line.split(",");
        const loc = lookup.get(id);
        const value = numeric(raw);
        if (time.slice(0, 13) === end && loc && value != null)
          loc.hourly_aqi_unverified = { time: response.generated_at!, value };
      }
    }
    return response;
  }
  if (day > "2026-01-01") return response;
  for (const line of (await rowsByDate("daily")).get(day) ?? []) {
    const [, id, pm25] = line.split(",");
    const loc = lookup.get(id);
    if (loc)
      loc.daily_observation = { date: day, pm25: numeric(pm25), aqi: null };
  }
  const hours = await rowsByDate("hourly");
  const days = new Set([start.slice(0, 10), day]);
  for (const line of [...days].flatMap((d) => hours.get(d) ?? [])) {
    const hour = line.slice(0, 13);
    if (hour < start || hour > end) continue;
    const [timestamp, id, ...fields] = line.split(",");
    const loc = lookup.get(id);
    if (!loc) continue;
    const [pm25, , , , , , temp, humidity, wind, direction, pressure] =
      fields.map((s) =>
        s.trim() && Number.isFinite(Number(s)) ? Number(s) : null,
      );
    if (pm25 != null) {
      const values = sums.get(id) ?? [];
      values.push(pm25);
      sums.set(id, values);
    }
    if (hour !== end) continue;
    const time = new Date(timestamp.replace(" ", "T")).toISOString();
    if (pm25 != null)
      loc.current_air = { time, pm25: Math.round(pm25 * 10) / 10 };
    loc.weather_hourly = [
      {
        time,
        temperature_c: temp,
        humidity_pct: humidity,
        wind_speed_kmh: wind == null ? null : wind * 3.6,
        wind_direction_deg: direction,
        pressure_hpa: pressure == null ? null : pressure * 1.33322,
        rainfall_mm: null,
        boundary_layer_height_m: null,
        ventilation_m2s: null,
        ventilation_class: "Unavailable",
      },
    ];
  }
  for (const loc of locations) {
    const values = sums.get(loc.id);
    if (values?.length === 24)
      loc.today =
        Math.round((values.reduce((a, b) => a + b, 0) / 24) * 10) / 10;
  }
  return response;
}
