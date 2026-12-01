import { z } from "zod";
import {
  AdviceResponseSchema,
  ChatResponseSchema,
  EvaluationResponseSchema,
  ExplainResponseSchema,
  ForecastApiResponseSchema,
  HealthResponseSchema,
  NearestResponseSchema,
  ThresholdResponseSchema,
  type AdviceResponse,
  type ChatResponse,
  type EvaluationResponse,
  type ExplainResponse,
  type ForecastApiResponse,
  type ForecastLocationRecord,
  type HealthResponse,
  type Language,
  type NearestResponse,
  type NewsItem,
  type Persona,
  type RoutineItem,
  type ThresholdResponse,
} from "../types/saansplan";
import { evaluateThresholdLocal, haversineKm } from "./air-quality";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const DEFAULT_TIMEOUT_MS = 8000;

export async function fetchJsonWithTimeout<T>(
  url: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  if (
    !process.env.NEXT_PUBLIC_API_URL &&
    url.startsWith(API_BASE_URL + "/api/") &&
    url !== process.env.NEXT_PUBLIC_FORECAST_URL
  )
    throw new Error("Model service is offline");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    const json: unknown = await res.json();
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new Error(`Schema validation failed for ${url}`);
    }
    return parsed.data;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkHealth(): Promise<HealthResponse | null> {
  try {
    return await fetchJsonWithTimeout(
      `${API_BASE_URL}/api/health`,
      HealthResponseSchema,
      { cache: "no-store" },
      3000,
    );
  } catch {
    return null;
  }
}

export async function loadConditions(hour?: string): Promise<ForecastApiResponse> {
  const publicFeed = fetchJsonWithTimeout(
    "/api/conditions" + (hour ? "?hour=" + encodeURIComponent(hour) : ""),
    ForecastApiResponseSchema,
    undefined,
    12500,
  );
  if (hour) return publicFeed;
  const modelUrl =
    process.env.NEXT_PUBLIC_FORECAST_URL ||
    (process.env.NEXT_PUBLIC_API_URL ? API_BASE_URL + "/api/forecast" : null);
  const modelFeed = modelUrl
    ? fetchJsonWithTimeout(modelUrl, ForecastApiResponseSchema)
    : Promise.resolve(null);
  const [publicResult, modelResult] = await Promise.allSettled([
    publicFeed,
    modelFeed,
  ]);
  const live = publicResult.status === "fulfilled" ? publicResult.value : null;
  const model = modelResult.status === "fulfilled" ? modelResult.value : null;
  if (!model?.locations.length) {
    if (live) return live;
    throw new Error("Current feeds unavailable");
  }
  if (!live) return model;
  const records = new Map(live.locations.map((l) => [l.id, l]));
  for (const record of model.locations) {
    const local = records.get(record.id);
    records.set(record.id, {
      ...local,
      ...record,
      weather_hourly: local?.weather_hourly?.length
        ? local.weather_hourly
        : record.weather_hourly,
      weather_source: local?.weather_hourly?.length
        ? local.weather_source
        : record.weather_source,
      today: record.today ?? local?.today ?? null,
      air_source: record.today != null ? record.air_source : local?.air_source,
      pm25_hourly_indicative:
        record.pm25_hourly_indicative ?? local?.pm25_hourly_indicative,
    });
  }
  return {
    ...model,
    generated_at: live.generated_at,
    locations: [...records.values()],
  };
}

export async function loadEvaluation(): Promise<EvaluationResponse | null> {
  if (!process.env.NEXT_PUBLIC_API_URL) return null;
  return fetchJsonWithTimeout(
    API_BASE_URL + "/api/evaluation",
    EvaluationResponseSchema,
  ).catch(() => null);
}

export async function fetchExplain(
  locationId: string,
  language: Language,
): Promise<{ ok: true; data: ExplainResponse } | { ok: false; error: string }> {
  try {
    const data = await fetchJsonWithTimeout(
      `${API_BASE_URL}/api/explain`,
      ExplainResponseSchema,
      {
        method: "POST",
        body: JSON.stringify({ location_id: locationId, language }),
      },
    );
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: "The assistant is offline. Here is the forecast data directly.",
    };
  }
}

export async function fetchAdvice(params: {
  issue_date?: string;
  location_id: string;
  persona: Persona;
  language: Language;
  routine: RoutineItem[];
}): Promise<{ ok: true; data: AdviceResponse } | { ok: false; error: string }> {
  try {
    if (!process.env.NEXT_PUBLIC_API_URL) {
      const persona = {commuter:"citizen",parent:"student",runner:"athlete",elderly:"elderly",outdoor_worker:"outdoor_worker"}[params.persona];
      const data = await fetchJsonWithTimeout("/api/engine/advisor", AdviceResponseSchema.extend({
        sources:z.array(z.object({name:z.string()})).transform(rows => rows.map(row => row.name)),
        see_doctor_if:z.string().transform(text => [text]), mode:z.string(), target_date:z.string(),
      }), {method:"POST", body:JSON.stringify({issue_date:params.issue_date,persona,language:params.language,routine:params.routine})}, 65000);
      return {ok:true, data:{...data, verdict: "Delhi city · " + (data.mode === "historical_replay" ? "Historical replay · " : "") + data.verdict}};
    }
    const data = await fetchJsonWithTimeout(
      `${API_BASE_URL}/api/advice`,
      AdviceResponseSchema,
      {
        method: "POST",
        body: JSON.stringify(params),
      },
    );
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: "The assistant is offline. Here is the forecast data directly.",
    };
  }
}

export async function fetchThreshold(
  params: {
    location_id: string;
    metric: "pm25" | "aqi_subindex";
    threshold: number;
  },
  localLocation?: ForecastLocationRecord,
): Promise<{ data: ThresholdResponse; source: "backend" | "local" }> {
  try {
    const data = await fetchJsonWithTimeout(
      `${API_BASE_URL}/api/threshold`,
      ThresholdResponseSchema,
      {
        method: "POST",
        body: JSON.stringify(params),
      },
    );
    return { data, source: "backend" };
  } catch {
    const local = evaluateThresholdLocal(
      {
        p50: localLocation?.forecast?.tomorrow_p50 ?? localLocation?.tomorrow,
        p90: localLocation?.forecast?.tomorrow_p90,
        hourly: localLocation?.pm25_hourly_indicative,
      },
      params.metric,
      params.threshold,
    );
    return { data: local, source: "local" };
  }
}

export async function fetchNews(
  language: Language, hour = "",
): Promise<{ ok: true; data: NewsItem[] } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/headlines?language=" + language + (hour ? "&day=" + hour.slice(0,10) : ""), {
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error("Unavailable");
    const xml = new DOMParser().parseFromString(
      await response.text(),
      "application/xml",
    );
    if (!xml.querySelector("rss > channel")) throw new Error("Invalid RSS");
    const seen = new Set<string>();
    const now = hour ? Math.min(Date.now(), Date.parse(hour + ":59:59+05:30")) : Date.now();
    const data = Array.from(xml.querySelectorAll("channel > item"))
      .flatMap((item) => {
        const field = (name: string) =>
          item.querySelector(name)?.textContent?.trim() ?? "";
        const url = field("link");
        const source = field("source");
        const title = field("title");
        const published = Date.parse(field("pubDate"));
        if (
          !title ||
          !source ||
          !url.startsWith("https://") ||
          seen.has(url) ||
          !Number.isFinite(published) ||
          published > now ||
          now - published > 7 * 86400000
        )
          return [];
        seen.add(url);
        return [
          {
            title: title.endsWith(" - " + source)
              ? title.slice(0, -source.length - 3)
              : title,
            url,
            source,
            published_at: new Date(published).toISOString(),
            summary: "",
            tag: language === "hi" ? "दिल्ली एनसीआर" : "Delhi NCR",
          },
        ];
      })
      .sort((a, b) => b.published_at.localeCompare(a.published_at))
      .slice(0, 18);
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: "The news feed is temporarily unavailable.",
    };
  }
}

export async function fetchChat(params: {
  issue_date?: string;
  message: string;
  location_id: string;
  language: Language;
  history: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<{ ok: true; data: ChatResponse } | { ok: false; error: string }> {
  try {
    if (!process.env.NEXT_PUBLIC_API_URL) {
      const data = await fetchJsonWithTimeout("/api/engine/chat", ChatResponseSchema.extend({
        sources:z.array(z.object({name:z.string()})).transform(rows => rows.map(row => row.name)),
        mode:z.string(), target_date:z.string().nullable(),
      }), {method:"POST", body:JSON.stringify({issue_date:params.issue_date,message:params.message,language:params.language,history:params.history})}, 65000);
      return {ok:true, data:{...data, answer:"Delhi city · " + (data.mode === "historical_replay" ? "Historical replay · " : "") + (data.target_date ?? "") + "\n" + data.answer}};
    }
    const data = await fetchJsonWithTimeout(
      `${API_BASE_URL}/api/chat`,
      ChatResponseSchema,
      {
        method: "POST",
        body: JSON.stringify(params),
      },
    );
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: "The assistant is offline. Here is the forecast data directly.",
    };
  }
}

export async function fetchNearest(
  lat: number,
  lon: number,
  locations: ForecastLocationRecord[],
): Promise<NearestResponse | null> {
  try {
    const result = await fetchJsonWithTimeout(
      `${API_BASE_URL}/api/nearest?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
      NearestResponseSchema,
      { cache: "no-store" },
      4000,
    );
    if (locations.some(l => l.id === result.location_id)) return result;
  } catch { /* Fall back to the available locations below. */ }
  if (!locations.length) return null;
  let best = locations[0];
  let bestDist = haversineKm(
    lat,
    lon,
    best.coordinates[1],
    best.coordinates[0],
  );
  for (const loc of locations.slice(1)) {
    const d = haversineKm(lat, lon, loc.coordinates[1], loc.coordinates[0]);
    if (d < bestDist) {
      best = loc;
      bestDist = d;
    }
  }
  return {
    location_id: best.id,
    distance_km: Math.round(bestDist * 10) / 10,
  };
}
