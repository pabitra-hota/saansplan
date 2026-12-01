import { Source, Layer, Marker } from "react-map-gl/maplibre";
import { useMemo } from "react";
import type { Locality, Period } from "../../types/map";
import { band, warningSymbol } from "../../lib/pollution-colors";
export default function Stations({
  locations,
  period,
  show,
  labels,
  warnings,
  selected,
  zoom,
  select,
}: {
  locations: Locality[];
  period: Period;
  show: boolean;
  labels: boolean;
  warnings: boolean;
  selected: string | null;
  zoom: number;
  select: (s: string) => void;
}) {
  const data = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: locations.map((s) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: s.coordinates },
        properties: { id: s.id, color: band(s[period])[2] },
      })),
    }),
    [locations, period],
  );
  return (
    <>
      <Source id="stations" type="geojson" data={data}>
        <Layer
          id="station-dots"
          type="circle"
          layout={{ visibility: show ? "visible" : "none" }}
          paint={{
            "circle-radius": 5,
            "circle-color": ["get", "color"],
            "circle-stroke-width": 2,
            "circle-stroke-color": "#fff",
          }}
        />
      </Source>
      {locations
        .filter(
          (s, i) =>
            s.id === selected ||
            ((show || zoom >= 11) && i < 32) ||
            [1, 5, 6, 9, 15, 17, 18, 19].includes(i),
        )
        .map((s) => (
          <Marker
            key={s.id}
            longitude={s.coordinates[0]}
            latitude={s.coordinates[1]}
            anchor="bottom"
          >
            <button
              className={"pin " + (s.id === selected ? "chosen" : "")}
              onClick={(e) => {
                e.stopPropagation();
                select(s.id);
              }}
              aria-label={s.name + ", " + band(s[period])[0]}
              title={s.name + " · " + band(s[period])[0]}
            >
              <i style={{ background: band(s[period])[2] }} />
              {labels ? s.name : ""}
              {(show || s.id === selected) && " " + (s[period] ?? "—")}
              {warnings && (
                <span style={{ color: band(s[period])[2] }}>
                  {warningSymbol(s[period])}
                </span>
              )}
            </button>
          </Marker>
        ))}
    </>
  );
}
