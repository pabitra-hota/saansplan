import { useMemo } from "react";
import { gridImage } from "../../lib/grid-image";
import type { Locality, Surface, Period } from "../../types/map";
import { band, severityColor, warningSymbol } from "../../lib/pollution-colors";
const project = ([x, y]: number[]) => [
  (x - 77.209) * 1750 + 450,
  (28.6139 - y) * 1990 + 300,
];
export default function OfflineMap({
  surface,
  locations,
  period,
  opacity,
  borders,
  stations,
  labels,
  warnings,
  select,
  inspectGridPoint,
}: {
  surface?: Surface;
  locations: Locality[];
  period: Period;
  opacity: number;
  borders: boolean;
  stations: boolean;
  labels: boolean;
  warnings: boolean;
  inspectGridPoint: (coordinates: [number, number]) => void;
  select: (id: string | null) => void;
}) {
  const grid = surface?.grid;
  const image = useMemo(() => (grid ? gridImage(grid) : null), [grid]);
  const [left, top] = project(grid?.northwest ?? [0, 0]),
    [right, bottom] = project(grid?.southeast ?? [0, 0]);
  return (
    <svg
      viewBox="0 0 900 600"
      preserveAspectRatio="xMidYMid meet"
      className="offline"
      aria-label="Local geographic coverage"
      onClick={() => select(null)}
    >
      <defs>
        <pattern id="grid" width="45" height="45" patternUnits="userSpaceOnUse">
          <path d="M45 0H0V45" fill="none" stroke="#dce4de" strokeWidth=".8" />
        </pattern>
      </defs>
      <rect width="900" height="600" fill="url(#grid)" />
      {grid && image && (
        <image
          href={image}
          x={left}
          y={top}
          width={right - left}
          height={bottom - top}
          preserveAspectRatio="none"
          opacity={opacity}
          onClick={(e) => {
            e.stopPropagation();
            const matrix = e.currentTarget.getScreenCTM();
            if (!matrix) return;
            const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(
              matrix.inverse(),
            );
            inspectGridPoint([
              (point.x - 450) / 1750 + 77.209,
              28.6139 - (point.y - 300) / 1990,
            ]);
          }}
        />
      )}
      {surface?.geojson.features.map((f) => {
        const polygons =
          f.geometry.type === "Polygon"
            ? [f.geometry.coordinates]
            : f.geometry.coordinates;
        const color = severityColor(f.properties.severity);
        return (
          <path
            key={f.id}
            d={polygons
              .flatMap((p) =>
                p.map(
                  (r) =>
                    "M" + r.map((c) => project(c).join(",")).join("L") + "Z",
                ),
              )
              .join(" ")}
            fill={color}
            fillRule="evenodd"
            fillOpacity={opacity}
            stroke={color}
            strokeOpacity={borders ? 0.65 : 0}
            onClick={(e) => {
              e.stopPropagation();
              select("area:" + f.id);
            }}
          />
        );
      })}
      {locations.map((s, i) => {
        const [x, y] = project(s.coordinates);
        return (
          <g
            key={s.id}
            transform={`translate(${x} ${y})`}
            onClick={(e) => {
              e.stopPropagation();
              select(s.id);
            }}
          >
            {stations && (
              <circle
                r="5"
                fill={band(s[period])[2]}
                stroke="white"
                strokeWidth="2"
              />
            )}
            {labels && ![0, 3, 8, 12].includes(i) && (
              <text y="-9" textAnchor="middle" className="maptext">
                {warnings ? warningSymbol(s[period]) + " " : ""}
                {s.name}
                {stations ? " · " + (s[period] ?? "—") : ""}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
