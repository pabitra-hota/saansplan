"use client";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { useEffect, useRef, useState, useMemo } from "react";
import Map, { ScaleControl, type MapRef } from "react-map-gl/maplibre";
import {
  Wind,
  Sun,
  Moon,
  MapPin,
  Layers3,
  Radio,
  Search,
  Info,
  Globe2,
  Map as MapIcon,
  SlidersHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Clock3,
  X,
  Activity,
} from "lucide-react";
import {
  INITIAL_VIEW,
  MAP_STYLE,
  OFFLINE_STYLE,
  MIN_ZOOM,
  MAX_ZOOM,
} from "../../lib/map-config";
import { bands, band } from "../../lib/pollution-colors";
import type { Dataset, Period } from "../../types/map";
import GridLayer, { inspectGrid } from "./grid-layer";
import Zones from "./pollution-zone-layer";
import Stations from "./station-layer";
import Controls from "./map-controls";
import { useTheme } from "./use-theme";
import ReadingsBulletin from "./readings-bulletin";
import Legend from "./map-legend";
import Panel from "./location-panel";
import Timeline from "./forecast-timeline";
import Offline from "./offline-map";
import { WeatherOverlayLayer } from "./weather-overlay-layer";
import { useSaansPlan } from "../../context/saansplan-context";
import type { MapLayerType } from "../../types/saansplan";
const INITIAL_POINT: [number, number] = [
  INITIAL_VIEW.longitude,
  INITIAL_VIEW.latitude,
];
import { istHourKey } from "../../lib/ist-hour";
import { mapWeatherReading } from "../../lib/map-weather-reading";

export default function Explorer({ data }: { data: Dataset }) {
  const { dark } = useTheme();
  const {
    forecastData, cityForecast, setCalendarHour,
    selectedLocationId,
    setSelectedLocationId,
    mapLayer,
    setMapLayer,
  } = useSaansPlan();
  const [requestedPeriod, setPeriod] = useState<Period>("today"),
    [id, setId] = useState<string | null>(
      selectedLocationId ||
        data.locations[0]?.id ||
        null,
    ),
    [windOverlay, setWindOverlay] = useState(false),
    [mode, setMode] = useState("Zones"),
    [layers, setLayers] = useState(false),
    [opacity, setOpacity] = useState(0.35),
    [borders, setBorders] = useState(true),
    [stations, setStations] = useState(false),
    [labels, setLabels] = useState(true),
    [warnings, setWarnings] = useState(true),
    [offline, setOffline] = useState(false),
    [tileError, setTileError] = useState(false),
    [base, setBase] = useState(MAP_STYLE),
    [query, setQuery] = useState(""),
    [search, setSearch] = useState(false),
    [modal, setModal] = useState(""),
    [zoom, setZoom] = useState(9.5),
    [before, setBefore] = useState<string>();
  const [zonePoint, setZonePoint] = useState<[number, number] | null>(null);
  const [gridPoint, setGridPoint] = useState<[number, number] | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [zonesVisible, setZonesVisible] = useState(true);
  const [ready, setReady] = useState(false);
  const [sheet, setSheet] = useState(false);
  function inspect(key: string | null) {
    setCollapsed(false);
    setId(key);
    if (key && !key.startsWith("area:") && key !== "grid") {
      setSelectedLocationId(key);
    }
    setZonePoint(null);
    setSheet(true);
  }
  const hasTomorrow = mapLayer === "pollution" && (
    data.locations.some(location => location.tomorrow != null) ||
    data.map_surfaces.some(surface => surface.period === "tomorrow" && !surface.is_synthetic && (surface.grid || surface.geojson.features.some(feature => feature.properties.available)))
  );
  const period = hasTomorrow ? requestedPeriod : "today";
  const visibleLocations = period === "tomorrow" ? data.locations.filter(l => l.id === "delhi") : data.locations;
  function changePeriod(value: Period) {
    setPeriod(value);
    if (value === "tomorrow") inspect("delhi");
  }
  const hourIndex = 0;
  const richLocations = forecastData?.locations ?? [];
  const weatherHours = richLocations.find(l => l.id === selectedLocationId)?.weather_hourly ?? [];
  const maxHours = weatherHours.length;
  const map = useRef<MapRef>(null),
    frame = useRef<HTMLDivElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const surfaces = data.map_surfaces.filter((s) => s.period === period),
    surface = surfaces.find((s) =>
      mode === "Surface"
        ? !!s.grid || s.surface_kind !== "synthetic"
        : s.geojson.features.length > 0,
    ),
    zone =
      mode === "Stations" || (mode === "Zones" && !zonesVisible)
        ? undefined
        : surface,
    points = mode === "Stations" || stations || !surface;
  const activeFeature = useMemo(() => {
    if (!surface || !id) return undefined;
    if (id.startsWith("area:") && zonePoint)
      return surface.geojson.features.find((f) =>
        booleanPointInPolygon(zonePoint, f),
      );
    return surface.geojson.features.find(
      (f) => id === "area:" + f.id || f.properties.location_id === id,
    );
  }, [surface, id, zonePoint]);
  const feature = activeFeature?.properties;
  const locality = data.locations.find(
    (s) => s.id === (feature?.location_id ?? id),
  );
  const cell =
    gridPoint && surface?.grid && mode === "Surface"
      ? inspectGrid(surface.grid, ...gridPoint)
      : null;
  function gridValue(p: Period) {
    const g = data.map_surfaces.find(
      (s) =>
        s.period === p &&
        s.grid &&
        s.source === surface?.source &&
        s.methodology === surface?.methodology,
    )?.grid;
    return gridPoint && g ? inspectGrid(g, ...gridPoint) : null;
  }
  const selected =
    id === "grid" && cell !== null
      ? {
          id,
          name: "Regional grid cell",
          coordinates: gridPoint!,
          today: gridValue("today"),
          tomorrow: gridValue("tomorrow"),
          details: undefined,
        }
      : id?.startsWith("area:") && activeFeature
        ? {
            ...locality,
            id,
            name: locality?.name ?? feature?.name ?? String(activeFeature.id),
            coordinates: locality?.coordinates ?? INITIAL_POINT,
            today: locality?.today ?? null,
            tomorrow: locality?.tomorrow ?? null,
            [period]: feature?.available ? feature.representative : null,
          }
        : locality;
  const richSelected = richLocations.find(
    (l) => l.id === (locality?.id ?? id),
  );
  const details = selected?.details?.[period];
  const ranking = useMemo(
    () =>
      data.locations
        .filter((s) => s[period] != null)
        .sort((a, b) => b[period]! - a[period]!),
    [period, data],
  );
  useEffect(() => {
    if (data.locations.some(l => l.id === selectedLocationId)) setId(selectedLocationId);
  }, [data.locations, selectedLocationId]);
  const meta = surface ?? surfaces[0],
    timestamp = meta
      ? new Date(meta.valid_at).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        })
      : forecastData?.generated_at ? new Date(forecastData.generated_at).toLocaleString("en-IN", {timeZone:"Asia/Kolkata", dateStyle:"medium", timeStyle:"short"}) + " IST" : "Unavailable";
  useEffect(() => {
    const m = map.current?.getMap();
    if (!m || typeof base !== "string") return;
    const apply = () => {
      for (const l of m.getStyle()?.layers ?? [])
        if (
          l.type === "symbol" &&
          l.layout?.["text-field"] &&
          /place|settlement|locality/i.test(l.id)
        )
          m.setLayoutProperty(l.id, "visibility", labels ? "visible" : "none");
    };
    if (m.isStyleLoaded()) apply();
    else m.once("idle", apply);
    return () => {
      m.off("idle", apply);
    };
  }, [labels, base, before]);
  useEffect(() => {
    if (!sheet) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !dialog.current?.open) setSheet(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [sheet]);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  useEffect(() => {
    const observer = new ResizeObserver(() => map.current?.resize());
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (offline || ready) return;
    const timer = setTimeout(() => {
      setTileError(true);
      setOffline(true);
    }, 15000);
    return () => clearTimeout(timer);
  }, [offline, ready]);
  useEffect(() => {
    const canvas = map.current?.getCanvas();
    if (!canvas || offline) return;
    const lost = () => setOffline(true);
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [ready, offline]);
  useEffect(() => {
    const m = map.current?.getMap();
    if (!ready || !m || typeof base === "string" || offline) return;
    const apply = () => {
      if (m.getLayer("map-ground"))
        m.setPaintProperty(
          "map-ground",
          "background-color",
          dark ? "#182827" : "#eef1ed",
        );
      if (m.getLayer("street-map")) {
        m.setPaintProperty(
          "street-map",
          "raster-brightness-min",
          dark ? 0.9 : 0.15,
        );
        m.setPaintProperty(
          "street-map",
          "raster-brightness-max",
          dark ? 0.08 : 1,
        );
      }
    };
    if (m.getStyle()?.layers?.length) apply();
    else m.once("styledata", apply);
    return () => {
      m.off("styledata", apply);
    };
  }, [dark, ready, base, offline]);
  function choose(key: string) {
    inspect(key);
    setSearch(false);
    setQuery("");
    const s = data.locations.find((s) => s.id === key);
    if (s)
      map.current?.flyTo({
        center: s.coordinates,
        zoom: Math.max(10.4, map.current.getZoom()),
        duration: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? 0
          : 650,
      });
  }
  function act(key: string) {
    const m = map.current;
    if (key === "Map layers") setLayers((p) => !p);
    const motion = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? { duration: 0 }
      : {};
    if (key === "Zoom in") m?.zoomIn(motion);
    if (key === "Zoom out") m?.zoomOut(motion);
    if (key === "Reset view")
      m?.easeTo({
        center: [INITIAL_VIEW.longitude, INITIAL_VIEW.latitude],
        zoom: 9.5,
        bearing: 0,
        pitch: 0,
        ...motion,
      });
    if (key === "Fullscreen") {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void frame.current?.closest("main")?.requestFullscreen?.();
    }
  }
  const searchResults = visibleLocations.filter((s) =>
    s.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      {mapLayer === "pollution" ? <ReadingsBulletin
        locations={visibleLocations}
        period={period}
        surface={meta}
        select={choose}
      /> : <section className="surface" aria-label="Locality weather readings">
        <strong>{mapWeatherReading(mapLayer, richSelected, hourIndex)?.label}</strong>
        <div className="flex gap-3 overflow-x-auto py-2">
          {richLocations.map(location => {
            const reading = mapWeatherReading(mapLayer, location, hourIndex)!;
            return <button className="shrink-0 rounded-lg border px-3 py-2" key={location.id} onClick={() => choose(location.id)} aria-pressed={location.id === richSelected?.id}>
              {location.name} · {reading.value == null ? "Unavailable" : reading.value + " " + reading.unit}
            </button>;
          })}
        </div>
      </section>}
      <div className="map-workspace">
        <div className="breadcrumb">
          <Globe2 size={14} /> Workspace <span>/</span>{" "}
          <strong>Map explorer</strong>
        </div>
        <div className="intro">
          <div>
            <h1>Pollution explorer</h1>
            <p>
              Hourly readings cover four CPCB station sites. The daily model forecast covers Delhi city.
            </p>
          </div>
          <div className="region">
            <MapPin size={16} /> Delhi, India
          </div>
        </div>
        <div className={"layout" + (collapsed ? " wide-map" : "")}>
          <section className="mapcard">
            <div className="maptitle">
              <h3>
                <MapIcon size={19} /> Regional map
              </h3>
              <span>
                <i /> {visibleLocations.length} localities
                <button
                  className="collapsePanel"
                  aria-label={collapsed ? "Show insights" : "Hide insights"}
                  onClick={() => setCollapsed((v) => !v)}
                >
                  {collapsed ? (
                    <PanelRightOpen size={17} />
                  ) : (
                    <PanelRightClose size={17} />
                  )}
                </button>
              </span>
            </div>
            <div className="frame" ref={frame} data-zoom={zoom.toFixed(2)}>
              {offline ? (
                <Offline
                  surface={zone}
                  locations={visibleLocations}
                  period={period}
                  opacity={opacity}
                  borders={borders}
                  stations={points}
                  labels={labels}
                  warnings={warnings}
                  select={inspect}
                  inspectGridPoint={(point) => {
                    setGridPoint(point);
                    inspect("grid");
                  }}
                />
              ) : (
                <Map
                  ref={map}
                  initialViewState={{ ...INITIAL_VIEW, latitude: 28.65, zoom: 10 }}
                  maxBounds={[76.85, 28.38, 77.38, 28.88]}
                  minZoom={MIN_ZOOM}
                  maxZoom={MAX_ZOOM}
                  mapStyle={base}
                  attributionControl={{ compact: false }}
                  onZoomEnd={(e) => setZoom(e.viewState.zoom)}
                  onLoad={(e) => {
                    setReady(true);
                    setBefore(
                      e.target
                        .getStyle()
                        .layers.find((l) => l.type === "symbol")?.id,
                    );
                  }}
                  onError={(e) => {
                    if (/webgl|context creation/i.test(e.error.message)) {
                      setOffline(true);
                      return;
                    }
                    setTileError(true);
                    if (typeof base === "string") {
                      setBefore(undefined);
                      setBase(OFFLINE_STYLE);
                    }
                  }}
                  onClick={(e) => {
                    const m = e.target;
                    const ids = [
                      "station-dots",
                      ...bands.map((b) => "area-" + b[0]),
                      "area-Insufficient data",
                    ].filter((k) => m.getLayer(k));
                    const f = m.queryRenderedFeatures(e.point, {
                      layers: ids,
                    })[0];
                    if (!f && mode === "Surface" && zone?.grid) {
                      setGridPoint([e.lngLat.lng, e.lngLat.lat]);
                      inspect("grid");
                    } else if (f?.source === "zones") {
                      inspect("area:" + f.properties.feature_key);
                      setZonePoint([e.lngLat.lng, e.lngLat.lat]);
                    } else inspect(f?.properties?.id ?? null);
                  }}
                >
                  {mode === "Surface" && zone?.grid ? (
                    <GridLayer
                      grid={zone.grid}
                      opacity={opacity}
                      beforeId={before}
                    />
                  ) : (
                    zone && (
                      <Zones
                        surface={zone}
                        opacity={mapLayer === "pollution" ? opacity : 0.12}
                        borders={borders}
                        beforeId={before}
                      />
                    )
                  )}
                  <ScaleControl position="bottom-left" unit="metric" />
                  <Stations
                    locations={visibleLocations}
                    period={period}
                    show={points && mapLayer === "pollution"}
                    labels={labels && mapLayer === "pollution"}
                    warnings={warnings && mapLayer === "pollution"}
                    selected={selected?.id ?? null}
                    zoom={zoom}
                    select={inspect}
                  />
                  {richLocations.length > 0 && (
                    <WeatherOverlayLayer
                      locations={richLocations}
                      activeLayer={mapLayer}
                      windOverlay={windOverlay && period === "today"}
                      hourIndex={hourIndex}
                      selectedId={selected?.id ?? null}
                      onSelect={inspect}
                    />
                  )}
                </Map>
              )}
              <div className="maptop">
                <div className="searchbox">
                  <Search size={17} />
                  <input
                    aria-label="Search localities"
                    placeholder="Search a locality…"
                    value={query}
                    onFocus={() => setSearch(true)}
                    onBlur={() => setTimeout(() => setSearch(false), 140)}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setSearch(false);
                      if (e.key === "Enter" && searchResults[0])
                        choose(searchResults[0].id);
                    }}
                  />
                  {search && (
                    <div className="results">
                      {searchResults.length
                        ? searchResults.map((s) => (
                            <button
                              key={s.id}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => choose(s.id)}
                            >
                              {s.name}
                            </button>
                          ))
                        : "No matching localities"}
                    </div>
                  )}
                </div>
                {hasTomorrow && <Timeline period={period} set={changePeriod} />}
              </div>
              {!ready && !offline && (
                <div className="notice" role="status">
                  Loading street map…
                </div>
              )}
              <Controls action={act} offline={offline} />
              {layers && (
                <div className="layers">
                  <h3>
                    Map layers
                    <button
                      aria-label="Close layers"
                      onClick={() => setLayers(false)}
                    >
                      <X size={16} />
                    </button>
                  </h3>
                  {hasTomorrow && <Timeline period={period} set={changePeriod} />}
                  <label>
                    Visualization
                    <select
                      value={mode}
                      onChange={(e) => setMode(e.target.value)}
                    >
                      {["Zones", "Surface", "Stations"].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                  {[
                    [zonesVisible, setZonesVisible, "Pollution zones"],
                    [stations, setStations, "Station markers"],
                    [borders, setBorders, "Zone boundaries"],
                    [warnings, setWarnings, "Warning icons"],
                    [labels, setLabels, "Locality labels"],
                  ].map(([v, set, n]) => (
                    <label key={String(n)}>
                      {String(n)}
                      <input
                        type="checkbox"
                        checked={Boolean(v)}
                        onChange={(e) =>
                          (set as typeof setLabels)(e.target.checked)
                        }
                      />
                    </label>
                  ))}
                  <label>
                    Opacity {Math.round(opacity * 100)}%
                    <input
                      type="range"
                      min=".1"
                      max=".8"
                      step=".01"
                      value={opacity}
                      onChange={(e) => setOpacity(+e.target.value)}
                    />
                  </label>
                </div>
              )}
              {(tileError || offline || (!surface && mode !== "Stations")) && (
                <div className="notice" role="status">
                  {!surface && mode !== "Stations"
                    ? "No supported surface available. Showing localities."
                    : "Street map unavailable. Showing available locality data."}
                </div>
              )}
            </div>
            <div className="switchMode flex-wrap">
              <span>Layer</span>
              {(
                [
                  ["pollution", "Pollution"],
                  ["wind", "Wind"],
                  ["temperature", "Temp"],
                  ["rainfall", "Rain"],
                  ["ventilation", "Clearing"],
                ] as Array<[MapLayerType, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  aria-pressed={mapLayer === key}
                  onClick={() => setMapLayer(key)}
                >
                  {label}
                </button>
              ))}
              <label className="ml-2 flex items-center gap-1.5 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={windOverlay}
                  onChange={(e) => setWindOverlay(e.target.checked)}
                />
                Wind arrows
              </label>
              <button className="layerBtn" onClick={() => setLayers(!layers)}>
                <SlidersHorizontal size={15} />
                Layers
              </button>
            </div>
            {(mapLayer !== "pollution" || windOverlay) && period === "today" && maxHours > 0 && (
              <div
                className="flex flex-wrap items-center gap-3 border-b px-4 py-2 text-xs"
                style={{ borderColor: "var(--line)" }}
              >
                <span className="font-semibold">
                  Weather forecast (
                  {weatherHours[hourIndex]?.time
                    ? new Date(
                        weatherHours[hourIndex].time,
                      ).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        weekday: "short",
                        hour: "numeric",
                        hour12: true,
                      })
                    : "—"}
                  )
                </span>
                <input
                  type="range"
                  min={0}
                  max={maxHours - 1}
                  value={hourIndex}
                  onChange={(e) => setCalendarHour(istHourKey(Date.parse(weatherHours[Number(e.target.value)].time)))}
                  aria-label="Forecast hour slider"
                  className="flex-1 min-w-[140px] accent-teal-700"
                />
              </div>
            )}
            <Legend layer={mapLayer} />
            {offline && (
              <details className="directory">
                <summary>Reporting locations ({visibleLocations.length})</summary>
                {visibleLocations.map((s) => (
                  <button key={s.id} onClick={() => inspect(s.id)}>
                    {s.name}
                    <span>
                      {s[period] ?? "—"} µg/m³ · {band(s[period])[0]}
                    </span>
                  </button>
                ))}
              </details>
            )}
          </section>
          {!collapsed && (
            <Panel
              sheet={sheet}
              dismiss={() => setSheet(false)}
              selected={selected}
              weatherReading={mapWeatherReading(mapLayer, richSelected, hourIndex)}
              richLocation={richSelected}
              hourIndex={hourIndex}
              ranking={ranking}
              period={period}
              select={choose}
              expand={() => setModal("Local forecast")}
              surface={surface}
            />
          )}
        </div>
        <footer>
          <Info size={15} />
          {meta?.is_synthetic
            ? "Demo pollution zones — synthetic visualization."
            : (meta?.source ?? (period === "today" ? richLocations.find(l => l.id === id)?.air_source ?? "Locality data" : cityForecast?.mode === "historical_replay" ? "Delhi city · Historical replay" : "Delhi city forecast"))}
          <span>
            <Clock3 size={14} /> Valid {period === "tomorrow" ? cityForecast?.target_date ?? forecastData?.saved_prediction?.target_date : timestamp}
          </span>
        </footer>
      </div>
      <dialog aria-label={modal} ref={dialog} onCancel={() => setModal("")}>
        <div className="row">
          <h2>{modal}</h2>
          <button aria-label="Close" onClick={() => setModal("")}>
            <X />
          </button>
        </div>
        {modal === "Local forecast" && selected && (
          <>
            <h3>{selected.name}</h3>
            {(["today", "tomorrow"] as const).filter(p => p === "today" || selected.tomorrow != null).map((p) => (
              <div className="fact" key={p}>
                <span>{p === "today" ? "Selected hour" : "City forecast"}</span>
                <strong>
                  {selected[p] ?? "—"} µg/m³ · {band(selected[p])[0]}
                </strong>
              </div>
            ))}
          </>
        )}
        {modal === "Local forecast" && feature && (
          <>
            <div className="fact">
              <span>Zone concentration range</span>
              {feature.minimum ?? "—"}–{feature.maximum ?? "—"} µg/m³
            </div>
            <div className="fact">
              <span>Confidence</span>
              {feature.confidence}
            </div>
          </>
        )}
        {modal === "Local forecast" &&
          details &&
          Object.entries({
            "Forecast interval": details.uncertainty
              ? details.uncertainty.join("–") + " µg/m³"
              : undefined,
            "Forecast confidence": details.confidence,
            Weather: details.weather,
            Warning: details.warning,
            "Latest available PM2.5":
              details.latest_pm25 != null
                ? details.latest_pm25 + " µg/m³"
                : undefined,
            "Lower-exposure window": details.activity_window,
          })
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div className="fact" key={k}>
                <span>{k}</span>
                {v}
              </div>
            ))}
        <p>
          {meta?.methodology && meta.methodology + ". "}
          {meta?.is_synthetic
            ? "Coordinates are approximate. Values and zone boundaries illustrate the interface."
            : ""}
        </p>
        <div className="fact">
          <span>Source</span>
          {(modal === "Local forecast" && details?.source) || meta?.source}
        </div>
        <div className="fact">
          <span>Spatial resolution</span>
          {meta?.spatial_resolution_km
            ? meta.spatial_resolution_km + " km"
            : "Unspecified"}
        </div>
        {meta?.uncertainty && (
          <div className="fact">
            <span>Surface uncertainty</span>
            {meta.uncertainty}
          </div>
        )}
        <div className="fact">
          <span>Updated</span>
          {(
            (modal === "Local forecast" && details?.updated_at) ||
            meta?.generated_at
          )?.replace("T", " ")}
        </div>
      </dialog>
    </>
  );
}
