import { z } from "zod";

export type DataMode = "live" | "cached" | "demo";
export type Language = "en" | "hi";
export type Persona =
  | "parent"
  | "commuter"
  | "elderly"
  | "runner"
  | "outdoor_worker";

export type MapLayerType =
  | "pollution"
  | "wind"
  | "temperature"
  | "rainfall"
  | "ventilation";

export type DemoScenarioId =
  | "normal"
  | "cold-calm"
  | "windy"
  | "rain"
  | "severe"
  | "missing-weather"
  | "missing-blh"
  | "stale-backup"
  | "unavailable";

export const HealthResponseSchema = z.object({
  status: z.string(),
  version: z.string().optional(),
  timestamp: z.string().optional(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const WeatherHourlyPointSchema = z.object({
  time: z.string(),
  temperature_c: z.number().nullable(),
  humidity_pct: z.number().nullable(),
  wind_speed_kmh: z.number().nullable(),
  wind_direction_deg: z.number().nullable(),
  rainfall_mm: z.number().nullable(),
  pressure_hpa: z.number().nullable(),
  boundary_layer_height_m: z.number().nullable(),
  ventilation_m2s: z.number().nullable(),
  ventilation_class: z.enum(["Poor", "Fair", "Good", "Unavailable"]).catch("Unavailable"),
});
export type WeatherHourlyPoint = z.infer<typeof WeatherHourlyPointSchema>;

export const Pm25HourlyPointSchema = z.object({
  time: z.string(),
  pm25: z.number().nullable(),
});
export type Pm25HourlyPoint = z.infer<typeof Pm25HourlyPointSchema>;

export const DriverSchema = z.object({
  label: z.string(),
  direction: z.enum(["up", "down"]),
  contribution: z.number(),
  window: z.string().optional(),
  detail: z.string().optional(),
});
export type Driver = z.infer<typeof DriverSchema>;

export const DataFreshnessSchema = z.object({
  last_obs_at: z.string().nullable(),
  hours_late: z.number().nullable(),
  status: z.enum(["fresh", "stale_using_backup", "unavailable"]),
  backup_station_id: z.string().nullable().optional(),
});
export type DataFreshness = z.infer<typeof DataFreshnessSchema>;

export const LocationForecastDetailSchema = z.object({
  today_observed_mean: z.number().nullable(),
  tomorrow_p10: z.number().nullable(),
  tomorrow_p50: z.number().nullable(),
  tomorrow_p90: z.number().nullable(),
  category_p50: z.string(),
  category_p90: z.string(),
  aqi_subindex_p50: z.number().nullable(),
  alert_level: z.enum(["likely", "possible", "unlikely", "unavailable"]),
  confidence_text: z.enum(["High", "Medium", "Low"]),
  cams_tomorrow: z.number().nullable(),
  persistence_tomorrow: z.number().nullable(),
});
export type LocationForecastDetail = z.infer<typeof LocationForecastDetailSchema>;

export const ForecastLocationRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  coordinates: z.tuple([z.number(), z.number()]),
  today: z.number().nullable(),
  tomorrow: z.number().nullable(),
  forecast: LocationForecastDetailSchema.optional(),
  weather_hourly: z.array(WeatherHourlyPointSchema).optional(),
  pm25_hourly_indicative: z.array(Pm25HourlyPointSchema).optional(),
  drivers: z.array(DriverSchema).optional(),
  data_freshness: DataFreshnessSchema.optional(),
  weather_source: z.string().optional(),
  air_source: z.string().optional(),
  hourly_aqi_unverified: z.object({ time: z.string(), value: z.number() }).optional(),
  daily_observation: z.object({ date: z.string(), pm25: z.number().nullable(), aqi: z.number().nullable() }).optional(),
  current_air: z.object({ time: z.string(), pm25: z.number() }).optional(),
});
export type ForecastLocationRecord = z.infer<typeof ForecastLocationRecordSchema>;

export const ForecastApiResponseSchema = z.object({
  generated_at: z.string().optional(),
  archive: z.boolean().optional(),
  saved_prediction: z.object({
    issue_date: z.string(), target_date: z.string(), aqi: z.number().nullable(), pm25: z.number().nullable()
  }).optional(),
  scenario: z.string().optional(),
  locations: z.array(ForecastLocationRecordSchema),
  map_surfaces: z.array(z.unknown()).optional(),
});
export type ForecastApiResponse = z.infer<typeof ForecastApiResponseSchema>;

export const ModelScoreSchema = z.object({
  mae: z.number(),
  rmse: z.number(),
  skill_vs_persistence: z.number(),
});

export const ThresholdMetricSchema = z.object({
  threshold_ugm3: z.number(),
  rule: z.string(),
  model: z.string(),
  hit_rate: z.number(),
  false_alarm_ratio: z.number(),
});

export const MaeByMonthSchema = z.object({
  month: z.string(),
  saansplan: z.number(),
  persistence: z.number().optional(),
  cams: z.number().optional(),
});

export const EvaluationSeriesPointSchema = z.object({
  date: z.string(),
  actual: z.number().nullable(),
  p10: z.number().nullable(),
  p50: z.number().nullable(),
  p90: z.number().nullable(),
  persistence: z.number().nullable(),
  cams: z.number().nullable(),
});

export const FeatureImportanceSchema = z.object({
  feature: z.string(),
  label: z.string(),
  importance: z.number(),
});

export const EvaluationResponseSchema = z.object({
  models: z.object({
    saansplan: ModelScoreSchema,
    persistence: ModelScoreSchema,
    cams_raw: ModelScoreSchema,
    rolling7: ModelScoreSchema,
  }),
  thresholds: z.array(ThresholdMetricSchema),
  range_coverage_p10_p90: z.number(),
  mae_by_month: z.array(MaeByMonthSchema),
  weather_benefit: z
    .object({
      mae_without_weather: z.number(),
      mae_with_weather: z.number(),
      sample_count: z.number(),
      evaluation_period: z.string(),
    })
    .nullable(),
  series: z.record(z.string(), z.array(EvaluationSeriesPointSchema)),
  feature_importance: z.array(FeatureImportanceSchema),
  test_period: z.string(),
  sample_count: z.number(),
  notes: z.array(z.string()),
});
export type EvaluationResponse = z.infer<typeof EvaluationResponseSchema>;

export const ExplainResponseSchema = z.object({
  headline: z.string(),
  why: z.array(z.string()),
  confidence_text: z.string(),
  generated_by: z.string(),
});
export type ExplainResponse = z.infer<typeof ExplainResponseSchema>;

export const RoutineItemSchema = z.object({
  label: z.string(),
  time: z.string(),
});
export type RoutineItem = z.infer<typeof RoutineItemSchema>;

export const AdviceResponseSchema = z.object({
  verdict: z.string(),
  day_plan: z.array(
    z.object({
      time: z.string(),
      label: z.string(),
      advice: z.string(),
      status: z.string().optional(),
    }),
  ),
  health_notes: z.array(z.string()),
  see_doctor_if: z.array(z.string()),
  sources: z.array(z.string()),
  generated_by: z.string(),
});
export type AdviceResponse = z.infer<typeof AdviceResponseSchema>;

export const ThresholdResponseSchema = z.object({
  status: z.enum(["likely", "possible", "unlikely", "unavailable"]),
  first_crossing_time: z.string().nullable(),
  note: z.string(),
});
export type ThresholdResponse = z.infer<typeof ThresholdResponseSchema>;

export const NewsItemSchema = z.object({
  title: z.string(),
  source: z.string(),
  url: z.string().url(),
  published_at: z.string(),
  summary: z.string(),
  tag: z.string(),
});
export const NewsResponseSchema = z.array(NewsItemSchema);
export type NewsItem = z.infer<typeof NewsItemSchema>;

export const ChatResponseSchema = z.object({
  answer: z.string(),
  tools_used: z.array(z.string()),
  sources: z.array(z.string()),
  generated_by: z.string(),
});
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

export const NearestResponseSchema = z.object({
  location_id: z.string(),
  distance_km: z.number(),
});
export type NearestResponse = z.infer<typeof NearestResponseSchema>;

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  tools_used?: string[];
  sources?: string[];
  generated_by?: string;
  offlineFallback?: boolean;
}
