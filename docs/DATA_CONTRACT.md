# SaansPlan forecast data
The map adapts the shared conditions and model response through adapt(). Supply locations with a unique string id, display name, coordinates [longitude, latitude], and nullable nonnegative today and tomorrow concentrations. Coordinates in the bundled demonstration are approximate locality centres.

map_surfaces is optional. Each entry includes surface_id, period (today or tomorrow), valid_at and generated_at (ISO datetimes with offset), metric (PM2.5), unit (µg/m³), averaging_hours (24), surface_kind (synthetic, interpolated, modeled), methodology, nullable spatial_resolution_km, coverage, source, is_synthetic, and geojson. Provide precomputed contour polygons for concentration grids. Clip contours to supported coverage before delivery.

geojson is a FeatureCollection of Polygon or MultiPolygon features with unique IDs and closed rings in longitude, latitude order. Feature properties include severity, minimum, maximum, representative, confidence, available, and optional location_id. Use null for unavailable concentrations. Only associate locality IDs where their information applies. Concentrations use the categories in lib/pollution-colors.ts. They represent PM2.5 and are not full AQI scores.

Malformed surfaces are discarded independently. Missing coverage produces a station-only view. Synthetic fixtures have no predictive confidence or independently verified spatial resolution. All times describe the supplied fixture period.

Modeled and interpolated surfaces may also include a grid with northwest and southeast outer corners and a rectangular values array in north-to-south row order. Grids use evenly spaced cells in Web Mercator display space. Use null to mask unsupported cells. Each dimension can contain 2–512 cells. A grid-only surface supplies an empty FeatureCollection. The surface view renders those supplied cells as a geographic raster.

Localities can optionally include details.today and details.tomorrow. Supported fields are uncertainty (ordered interval in µg/m³), confidence, weather, warning, activity_window, source, and updated_at. Features without an associated locality can supply a name.

The browser loads the forecast at runtime. Set NEXT_PUBLIC_FORECAST_URL before building to use your own CORS-enabled JSON endpoint. The default is the shared public conditions feed. A failed or empty response shows a retry control. A configured provider failure never substitutes demonstration predictions.

The bundled test fixture includes separate synthetic regional grids for both periods. Their approximately four-kilometre cells illustrate a spatial field independent of the locality readings. Clicks return the value for the containing cell. Transparent cells have no estimate.

An optional surface uncertainty string describes limits of a supplied model or interpolation. A locality period may include details.latest_pm25 when a separate latest observation is available. Omit this field when only a forecast is supplied.


---

# Backend API Contract (optional `NEXT_PUBLIC_API_URL`)

Mirrored in `types/saansplan.ts` and validated with Zod in `lib/api.ts` (8 s model timeout, independent public conditions feed):

- `GET /api/health` -> `{ status, version?, timestamp? }`
- `GET /api/forecast` -> `{ generated_at?, scenario?, locations: [{ id, name, coordinates, today, tomorrow, forecast: { today_observed_mean, tomorrow_p10, tomorrow_p50, tomorrow_p90, category_p50, category_p90, aqi_subindex_p50, alert_level, confidence_text, cams_tomorrow, persistence_tomorrow }, weather_hourly: [{ time, temperature_c, humidity_pct, wind_speed_kmh, wind_direction_deg, rainfall_mm, pressure_hpa, boundary_layer_height_m, ventilation_m2s, ventilation_class }], pm25_hourly_indicative: [{ time, pm25 }], drivers: [{ label, direction, contribution, window?, detail? }], data_freshness: { last_obs_at, hours_late, status, backup_station_id? }, weather_source? }], map_surfaces? }`
- `GET /api/evaluation` -> `{ models: { saansplan, persistence, cams_raw, rolling7 }, thresholds: [{ threshold_ugm3, rule, model, hit_rate, false_alarm_ratio }], range_coverage_p10_p90, mae_by_month, weather_benefit, series, feature_importance, test_period, sample_count, notes }`
- `POST /api/explain` `{ location_id, language }` -> `{ headline, why[], confidence_text, generated_by }`
- `POST /api/advice` `{ location_id, persona, language, routine: [{ label, time }] }` -> `{ verdict, day_plan: [{ time, label, advice, status? }], health_notes[], see_doctor_if[], sources[], generated_by }`
- `POST /api/threshold` `{ location_id, metric: "pm25" | "aqi_subindex", threshold }` -> `{ status, first_crossing_time, note }`
- `GET /api/news?language=en|hi` -> `[{ title, source, url, published_at, summary, tag }]`
- `POST /api/chat` `{ message, location_id, language, history }` -> `{ answer, tools_used[], sources[], generated_by }`
- `GET /api/nearest?lat=&lon=` -> `{ location_id, distance_km }`
