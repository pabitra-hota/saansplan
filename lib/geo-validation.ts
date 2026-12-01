import { band } from "./pollution-colors";
import { z } from "zod";
export const coordinate = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);
const ring = z
  .array(coordinate)
  .min(4)
  .refine(
    (r) =>
      r.length >= 4 &&
      r[0].every((v, i) => v === r.at(-1)![i]) &&
      new Set(r.map((p) => p.join(","))).size >= 3,
  );
const polygon = z.array(ring).min(1);
const value = z.number().nonnegative().nullable();
export const collection = z.object({
  type: z.literal("FeatureCollection"),
  features: z
    .array(
      z.object({
        type: z.literal("Feature"),
        id: z.union([z.string(), z.number()]),
        geometry: z.discriminatedUnion("type", [
          z.object({ type: z.literal("Polygon"), coordinates: polygon }),
          z.object({
            type: z.literal("MultiPolygon"),
            coordinates: z.array(polygon).min(1),
          }),
        ]),
        properties: z
          .object({
            name: z.string().optional(),
            location_id: z.string().nullish(),
            severity: z.enum([
              "Good",
              "Satisfactory",
              "Moderate",
              "Poor",
              "Very Poor",
              "Severe",
              "Insufficient data",
            ]),
            minimum: value,
            maximum: value,
            representative: value,
            confidence: z.string(),
            available: z.boolean(),
          })
          .refine((p) => {
            if (!p.available)
              return (
                p.representative === null && p.severity === "Insufficient data"
              );
            if (
              p.minimum !== null &&
              p.maximum !== null &&
              p.minimum > p.maximum
            )
              return false;
            return (
              p.representative === null ||
              (p.severity === band(p.representative)[0] &&
                (p.minimum === null || p.representative >= p.minimum) &&
                (p.maximum === null || p.representative <= p.maximum))
            );
          }),
      }),
    )
    .refine((fs) => new Set(fs.map((f) => f.id)).size === fs.length),
});
