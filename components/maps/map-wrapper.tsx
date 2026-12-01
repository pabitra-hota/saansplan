"use client";
import dynamic from "next/dynamic";
import { useMemo } from "react";
import { adapt } from "../../lib/map-data-adapter";
import { useSaansPlan } from "../../context/saansplan-context";

const Explorer = dynamic(() => import("./pollution-map"), { ssr: false });
export default function Wrapper() {
  const { locations, cityForecast, forecastData, loadingForecast, refreshAll } =
    useSaansPlan();
  const data = useMemo(
    () =>
      adapt({
        locations: locations.map((l) => ({
          ...l,
          today: l.current_air?.pm25 ?? null,
          tomorrow:
            l.id === "delhi" ? (cityForecast?.pm25.point ?? forecastData?.saved_prediction?.pm25 ?? null) : null,
        })),
        map_surfaces: [],
      }),
    [locations, cityForecast, forecastData],
  );
  if (data.locations.length) return <Explorer data={data} />;
  return (
    <section className="loadState" aria-live="polite">
      <h1>Intelligence Map</h1>
      <p>
        {loadingForecast
          ? "Loading Delhi NCR conditions…"
          : "Current conditions are unavailable."}
      </p>
      {!loadingForecast && (
        <button onClick={() => void refreshAll()}>Retry</button>
      )}
    </section>
  );
}
