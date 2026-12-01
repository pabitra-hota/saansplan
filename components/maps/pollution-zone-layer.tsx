import { useMemo } from "react";
import { Source, Layer } from "react-map-gl/maplibre";
import { bands, unknownBand } from "../../lib/pollution-colors";
import type { Surface } from "../../types/map";
export default function Zones({
  surface,
  opacity,
  borders,
  beforeId,
}: {
  surface: Surface;
  opacity: number;
  borders: boolean;
  beforeId?: string;
}) {
  const data = useMemo(
    () => ({
      ...surface.geojson,
      features: surface.geojson.features.map((f) => ({
        ...f,
        properties: { ...f.properties, feature_key: String(f.id) },
      })),
    }),
    [surface.geojson],
  );
  return (
    <Source id="zones" type="geojson" data={data} promoteId="feature_key">
      {[
        ...bands.map((b) => [b[0], b[2]]),
        [unknownBand[0], unknownBand[2]],
      ].map(([name, color]) => (
        <Layer
          key={name}
          beforeId={beforeId}
          id={"area-" + name}
          type="fill"
          filter={["==", ["get", "severity"], name]}
          paint={{ "fill-color": color, "fill-opacity": opacity }}
        />
      ))}
      <Layer
        id="outlines"
        beforeId={beforeId}
        type="line"
        paint={{
          "line-color": "#766e5b",
          "line-opacity": borders ? 0.65 : 0,
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 14, 1.4],
        }}
      />
    </Source>
  );
}
