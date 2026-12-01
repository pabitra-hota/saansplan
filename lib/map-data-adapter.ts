import { z } from "zod";
import { coordinate, collection } from "./geo-validation";

const reading = z.number().nonnegative().nullable();
const details = z.object({
  latest_pm25: reading.optional(),
  uncertainty: z
    .tuple([z.number().nonnegative(), z.number().nonnegative()])
    .refine(([low, high]) => low <= high)
    .optional(),
  confidence: z.string().optional(),
  weather: z.string().optional(),
  warning: z.string().optional(),
  activity_window: z.string().optional(),
  source: z.string().optional(),
  updated_at: z.iso.datetime({ offset: true }).optional(),
});
const location = z.object({
  id: z.string(),
  name: z.string(),
  coordinates: coordinate,
  today: reading,
  tomorrow: reading,
  details: z.partialRecord(z.enum(["today", "tomorrow"]), details).optional(),
});
const grid = z
  .object({
    northwest: coordinate,
    southeast: coordinate,
    values: z.array(z.array(reading).min(2).max(512)).min(2).max(512),
  })
  .refine(
    (g) =>
      g.northwest[0] < g.southeast[0] &&
      g.northwest[1] > g.southeast[1] &&
      g.values.every((row) => row.length === g.values[0].length),
  );
const surface = z
  .object({
    surface_id: z.string(),
    valid_at: z.iso.datetime({ offset: true }),
    period: z.enum(["today", "tomorrow"]),
    metric: z.literal("PM2.5"),
    unit: z.literal("µg/m³"),
    averaging_hours: z.literal(24),
    surface_kind: z.enum(["synthetic", "interpolated", "modeled"]),
    methodology: z.string(),
    uncertainty: z.string().optional(),
    spatial_resolution_km: z.number().positive().nullable(),
    coverage: z.string(),
    source: z.string(),
    generated_at: z.iso.datetime({ offset: true }),
    is_synthetic: z.boolean(),
    geojson: collection,
    grid: grid.optional(),
  })
  .refine(
    (s) =>
      (s.geojson.features.length > 0 || !!s.grid) &&
      (s.surface_kind !== "synthetic" || s.is_synthetic),
  );
export function adapt(raw: unknown) {
  const envelope = z
    .object({
      locations: z.array(z.unknown()).catch([]),
      map_surfaces: z.array(z.unknown()).catch([]),
    })
    .safeParse(raw);
  const input = envelope.success
    ? envelope.data
    : { locations: [], map_surfaces: [] };
  const locations = input.locations.flatMap((entry) => {
    const r = location.safeParse(entry);
    return r.success ? [r.data] : [];
  });
  return {
    locations,
    map_surfaces: input.map_surfaces.flatMap((entry) => {
      const r = surface.safeParse(entry);
      return r.success ? [r.data] : [];
    }),
  };
}
