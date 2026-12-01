import Link from "next/link";
import { MapPin, ArrowUpRight, Flame, X, ChevronRight } from "lucide-react";
import type { Locality, Period, Surface } from "../../types/map";
import type { ForecastLocationRecord } from "../../types/saansplan";
import { bands, band } from "../../lib/pollution-colors";
import type { mapWeatherReading } from "../../lib/map-weather-reading";
export default function Panel({
  selected,
  weatherReading,
  richLocation,
  hourIndex = 0,
  ranking,
  period,
  select,
  expand,
  surface,
  sheet,
  dismiss,
}: {
  weatherReading: ReturnType<typeof mapWeatherReading>;
  sheet: boolean;
  dismiss: () => void;
  selected?: Locality;
  richLocation?: ForecastLocationRecord | null;
  hourIndex?: number;
  ranking: Locality[];
  period: Period;
  select: (id: string) => void;
  expand: () => void;
  surface?: Surface;
}) {
  const v = selected?.[period] ?? null;
  const category = band(v);
  const wx = richLocation?.weather_hourly?.[hourIndex];
  const fc = richLocation?.forecast;
  const fresh = richLocation?.data_freshness;
  return (
    <aside>
      <section className={"card detail " + (sheet ? "sheet-open" : "")}>
        <button
          className="dismissSheet"
          aria-label="Dismiss area details"
          onClick={dismiss}
        >
          <X size={18} />
        </button>
        <div className="eyebrow">
          <MapPin size={14} /> AREA INSIGHT
        </div>
        {selected ? (
          <>
            <h2>{selected.name}</h2>
            <div className="muted">
              {selected.id === "grid"
                ? surface?.is_synthetic
                  ? "Synthetic grid · Regional resolution"
                  : "Model grid · Regional resolution"
                : surface?.is_synthetic
                  ? "Delhi NCR · Approximate locality"
                  : selected.id === "delhi" ? "Delhi city · Daily model coverage" : "Delhi · CPCB station site"}
            </div>
            {richLocation?.hourly_aqi_unverified && <p>Hourly AQI (unverified) · <strong>{richLocation.hourly_aqi_unverified.value}</strong></p>}
            {richLocation?.daily_observation?.pm25 != null && <p>Full-day PM2.5 · {richLocation.daily_observation.date} · {richLocation.daily_observation.pm25.toFixed(1)} µg/m³</p>}
            {weatherReading ? <div aria-live="polite">
              <div className="reading"><strong>{weatherReading.value ?? "Unavailable"}</strong> {weatherReading.value != null && weatherReading.unit}</div>
              <p>{weatherReading.label}{weatherReading.time && " · " + new Date(weatherReading.time).toLocaleString("en-IN", {timeZone:"Asia/Kolkata", dateStyle:"medium", timeStyle:"short"}) + " IST"}</p>
            </div> : <>
            <div className="reading">
              <strong>{v ?? "—"}</strong> µg/m³{" "}
              <b>
                <i style={{ background: category[2] }} />
                {category[0]}
              </b>
            </div>
            <div className="muted">{period === "today" ? "Selected hour · PM2.5" : "Forecast 24-hour mean PM2.5"} {period === "today" && richLocation?.air_source && " · " + richLocation.air_source}</div>
            <div className="meter">
              {bands.map((b) => (
                <i
                  key={b[0]}
                  style={{
                    background: b[2],
                    opacity: b[0] === category[0] ? 1 : 0.48,
                  }}
                />
              ))}
            </div>
            {selected.details?.[period]?.warning && (
              <p className="areaWarning" role="status">
                {selected.details[period]?.warning}
              </p>
            )}
            {(fc?.tomorrow_p50 ?? selected.tomorrow) != null && <div className="fact">
              <span>Daily city forecast</span>
              <strong>
                {fc?.tomorrow_p50 ?? selected.tomorrow ?? "—"} µg/m³
                {fc?.tomorrow_p10 != null && fc?.tomorrow_p90 != null
                  ? ` (${fc.tomorrow_p10}–${fc.tomorrow_p90})`
                  : ""}
              </strong>
            </div>}
            </>}
            {wx && period === "today" && (
              <>
                <div className="fact">
                  <span>Weather</span>
                  <strong>
                    {wx.temperature_c ?? "—"}°C · {wx.wind_speed_kmh ?? "—"} km/h
                  </strong>
                </div>
                <div className="fact">
                  <span>Air-Clearing Power</span>
                  <strong>{wx.ventilation_class}</strong>
                </div>
              </>
            )}
            {fresh && (
              <div className="fact">
                <span>Freshness</span>
                <strong>
                  {fresh.status === "stale_using_backup"
                    ? `Backup (${fresh.backup_station_id ?? "nearby"})`
                    : fresh.status}
                </strong>
              </div>
            )}
            <div className="fact">
              <span>Surface type</span>
              <strong>{surface?.surface_kind ?? "Station only"}</strong>
            </div>
            <button className="forecastBtn" onClick={expand}>
              View full forecast <ArrowUpRight size={15} />
            </button>
            <Link
              href="/forecast"
              className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border py-2 text-xs font-semibold no-underline"
              style={{ borderColor: "var(--line)", color: "var(--teal)" }}
            >
              Open forecast &amp; why <ArrowUpRight size={14} />
            </Link>
          </>
        ) : (
          <p>No reliable reading is available for this location.</p>
        )}
      </section>
      <section className="card hotspots">
        <div className="row">
          <h3>
            <Flame size={18} /> Pollution hotspots
          </h3>
          <small>TOP 5</small>
        </div>
        {ranking.slice(0, 5).map((s, i) => (
          <button key={s.id} onClick={() => select(s.id)}>
            <em>{String(i + 1).padStart(2, "0")}</em>
            <span>
              {s.name}
              <small>
                <i style={{ background: band(s[period])[2] }} />
                {band(s[period])[0]}
              </small>
            </span>
            <b>{s[period]}</b>
            <ChevronRight size={14} />
          </button>
        ))}
      </section>
    </aside>
  );
}
