import { useMemo } from "react";
import { Source, Layer } from "react-map-gl/maplibre";
import { gridImage } from "../../lib/grid-image";
import type { Surface } from "../../types/map";

export default function GridLayer({
  grid,
  opacity,
  beforeId,
}: {
  grid: NonNullable<Surface["grid"]>;
  opacity: number;
  beforeId?: string;
}) {
  const image = useMemo(() => gridImage(grid), [grid]);
  const [west, north] = grid.northwest,
    [east, south] = grid.southeast;
  return (
    <Source
      id="concentration-grid"
      type="image"
      url={image}
      coordinates={[
        [west, north],
        [east, north],
        [east, south],
        [west, south],
      ]}
    >
      <Layer
        id="grid-color"
        type="raster"
        beforeId={beforeId}
        paint={{
          "raster-opacity": opacity,
          "raster-resampling": "linear",
          "raster-fade-duration": 0,
        }}
      />
    </Source>
  );
}

export function inspectGrid(
  grid: NonNullable<Surface["grid"]>,
  lng: number,
  lat: number,
) {
  const [w, n] = grid.northwest,
    [e, s] = grid.southeast;
  if (lng < w || lng >= e || lat > n || lat <= s) return null;
  const mercator = (v: number) =>
    Math.log(Math.tan(Math.PI / 4 + (v * Math.PI) / 360));
  const row = Math.floor(
    ((mercator(n) - mercator(lat)) / (mercator(n) - mercator(s))) *
      grid.values.length,
  );
  const col = Math.floor(((lng - w) / (e - w)) * grid.values[0].length);
  return grid.values[row]?.[col] ?? null;
}
