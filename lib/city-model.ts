import { z } from "zod";

const estimate = z.object({
  point: z.number(),
  lower: z.number(),
  upper: z.number(),
  category: z.string(),
  confidence: z.enum(["High", "Medium", "Low"]),
  unit: z.string(),
});
export const CityForecastSchema = z.object({
  location: z.literal("delhi"),
  mode: z.enum(["live_model", "historical_replay"]),
  target_date: z.iso.date(),
  issue_date: z.iso.date(),
  horizon_days: z.number(),
  last_observation_time: z.string().nullable(),
  model_version: z.string(),
  model: z.object({ algorithm: z.string(), training_cutoff: z.string() }),
  interval: z.string(),
  aqi: estimate,
  pm25: estimate,
  weather_source: z.string(),
  data_source: z.string(),
  warnings: z.array(z.string()),
  drivers: z
    .object({
      available: z.boolean(),
      sentences: z.array(z.string()).optional(),
    })
    .nullish(),
});
export type CityForecast = z.infer<typeof CityForecastSchema>;

const score = z.object({
  mae: z.number(),
  rmse: z.number(),
  sample_count: z.number(),
});
const models = z.object({
  lightgbm: score,
  persistence: score,
  cams_raw: score,
});
export const CityEvaluationSchema = z.object({
  test_period: z.object({ from: z.string(), to: z.string() }),
  models: z.object({ aqi: models, pm25: models }),
  interval_coverage: z.object({
    aqi: z.object({ empirical: z.number() }),
    pm25: z.object({ empirical: z.number() }),
  }),
});
export type CityEvaluation = z.infer<typeof CityEvaluationSchema>;
