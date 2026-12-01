# SaansPlan AI Engine — HTTP API

Base URL: `http://localhost:8000` · Interactive docs: `http://localhost:8000/docs` · JSON only · CORS: `http://localhost:3000` + `FRONTEND_ORIGIN`.

Every forecast-derived response carries the provenance fields `mode, issue_time, target_date, last_observation_time, data_source, model_version, weather_source, weather_eval_type`. Errors are `{"error", "detail"}` with a proper HTTP status.

Examples below are **real responses** captured from a running server by `scripts/make_api_docs.py` (long arrays truncated to 3 items, long strings to 300 chars).

## `GET /api/health`

Service status, model version, Gemini configured, data end date, modes available.

```bash
curl -s "http://localhost:8000/api/health"
```

Response `200`:

```json
{
  "status": "ok",
  "model_version": "saansplan-engine-1.0.0",
  "gemini": {
    "configured": true,
    "model": "gemini-3.8-flash"
  },
  "data_end_date": "2026-11-29",
  "modes_available": [
    "historical_replay",
    "external_cams",
    "live_model"
  ],
  "live_unavailable_reason": null,
  "models_loaded": [
    "aqi_h1.pkl",
    "aqi_h1_replay.pkl",
    "aqi_h2.pkl",
    "... 9 more"
  ]
}
```

## `GET /api/locations`

Delhi city + the four verified CPCB stations (only `delhi` has a model).

```bash
curl -s "http://localhost:8000/api/locations"
```

Response `200`:

```json
{
  "mode": "static",
  "locations": [
    {
      "id": "delhi",
      "name": "Delhi (city)",
      "type": "city",
      "lat": 28.6139,
      "lon": 77.209,
      "source": "City centre reference point (Connaught Place area)",
      "has_model": true,
      "coordinates": [
        77.209,
        28.6139
      ]
    },
    {
      "id": "dtu",
      "name": "DTU, Delhi - CPCB",
      "type": "station",
      "cpcb_site": "site_118",
      "lat": 28.75,
      "lon": 77.1113,
      "source": "Approximate public CPCB CAAQMS station coordinates (station listing / OpenAQ); not present in the data files. TODO: verify",
      "has_model": false,
      "coordinates": [
        77.1113,
        28.75
      ]
    },
    {
      "id": "ihbas",
      "name": "IHBAS, Dilshad Garden, Delhi - CPCB",
      "type": "station",
      "cpcb_site": "site_114",
      "lat": 28.6812,
      "lon": 77.3025,
      "source": "Approximate public CPCB CAAQMS station coordinates (station listing / OpenAQ); not present in the data files. TODO: verify",
      "has_model": false,
      "coordinates": [
        77.3025,
        28.6812
      ]
    },
    "... 2 more"
  ],
  "excluded": [
    {
      "file": "ipo2017-2023.csv",
      "reason": "byte-identical to ihbas2017-2023.csv (same MD5); not ITO",
      "label": "duplicate_of_ihbas"
    }
  ],
  "note": "Only 'delhi' has a validated forecast model; stations are listed for history and maps."
}
```

## `GET /api/forecast`

Next-day AQI + PM2.5. Without issue_date: live_model if observations are fresh (<=2 days), else the default replay date.

```bash
curl -s "http://localhost:8000/api/forecast?location=delhi"
```

Response `200`:

```json
{
  "mode": "live_model",
  "location": "delhi",
  "issue_time": "2026-12-01T18:00:00+05:30",
  "issue_date": "2026-12-01",
  "target_date": "2026-12-02",
  "horizon_days": 3,
  "last_observation_time": "2026-11-29T16:00:00+05:30",
  "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
  "model_version": "saansplan-engine-1.0.0",
  "weather_source": "Open-Meteo Forecast API (live forecast)",
  "weather_eval_type": "live_forecast",
  "aqi": {
    "point": 353.3,
    "lower": 274.2,
    "upper": 432.5,
    "confidence": "Medium",
    "unit": "AQI",
    "category": "Very Poor",
    "category_hi": "बहुत खराब",
    "color": "#FF0000",
    "range": [
      301,
      400
    ],
    "exceedance_probability": {
      "201": 1.0,
      "301": 0.935,
      "401": 0.172,
      "451": 0.04
    }
  },
  "model": {
    "variant": "main",
    "algorithm": "LightGBM (objective=l1, target=change, features=v2, blended with Random Forest w=0.5)",
    "training_cutoff": "2026-11-26"
  },
  "pm25": {
    "point": 232.8,
    "lower": 157.5,
    "upper": 308.1,
    "confidence": "Low",
    "unit": "µg/m³",
    "category": "Very Poor",
    "category_hi": "बहुत खराब",
    "color": "#FF0000",
    "range": [
      301,
      400
    ]
  },
  "interval": "90% split-conformal",
  "grap_risk": {
    "type": "predicted_risk_not_official",
    "is_official": false,
    "predicted_stage": 2,
    "predicted_stage_name": "Stage II - Very Poor",
    "stages_in_interval": [
      1,
      2,
      3
    ],
    "watch_stages": [
      3,
      4
    ],
    "headline": "GRAP Stage II risk, Stage IV watch.",
    "lead_time": {
      "horizon_days": 3,
      "issue_date": "2026-12-01",
      "target_date": "2026-12-02",
      "text": "tomorrow (2026-12-02), issued 2026-12-01 18:00 IST, ~1 day lead (daily resolution; 3 days after the latest observation)"
    },
    "wording": "Predicted threshold risk only. If such levels occur, they may lead authorities to consider GRAP measures; official decisions are published by CAQM.",
    "source_url": "https://caqm.nic.in/",
    "policy_verified_by_human": false
  },
  "alert_status": {
    "primary": {
      "metric": "aqi",
      "threshold": 451,
      "unit": "AQI",
      "status": "WATCH",
      "probability": 0.04,
      "rule": "exceedance_probability",
      "reason": "Estimated probability 4% is above the watch cut-off 3% (tuned to catch severe days).",
      "label": "AQI >= 451 (GRAP Stage IV band)",
      "is_official": false
    },
    "exceedance": [
      {
        "threshold": 201,
        "stage": 1,
        "label": "AQI >= 201 (GRAP Stage I band)",
        "probability": 1.0,
        "status": "WARNING",
        "reason": "Estimated probability 100% is at least 50%.",
        "watch_cutoff": 0.2
      },
      {
        "threshold": 301,
        "stage": 2,
        "label": "AQI >= 301 (GRAP Stage II band)",
        "probability": 0.935,
        "status": "WARNING",
        "reason": "Estimated probability 94% is at least 50%.",
        "watch_cutoff": 0.44
      },
      {
        "threshold": 401,
        "stage": 3,
        "label": "AQI >= 401 (GRAP Stage III band)",
        "probability": 0.172,
        "status": "WATCH",
        "reason": "Estimated probability 17%; raised to WATCH because a higher GRAP band is already on watch.",
        "watch_cutoff": 0.18
      },
      "... 1 more"
    ],
    "interval_rule": [
      {
        "metric": "aqi",
        "threshold": 201.0,
        "unit": "AQI",
        "status": "WARNING",
        "reason": "The whole 90% interval (274-432 AQI) is at or above 201.",
        "point": 353.3,
        "lower": 274.2,
        "upper": 432.5,
        "warnings": [],
        "is_official": false,
        "label": "GRAP Stage I entry (AQI >= 201)"
      },
      {
        "metric": "aqi",
        "threshold": 301.0,
        "unit": "AQI",
        "status": "WATCH",
        "reason": "The 90% interval (274-432 AQI) overlaps 301; crossing is possible but not certain.",
        "point": 353.3,
        "lower": 274.2,
        "upper": 432.5,
        "warnings": [],
        "is_official": false,
        "label": "GRAP Stage II entry (AQI >= 301)"
      },
      {
        "metric": "aqi",
        "threshold": 401.0,
        "unit": "AQI",
        "status": "WATCH",
        "reason": "The 90% interval (274-432 AQI) overlaps 401; crossing is possible but not certain.",
        "point": 353.3,
        "lower": 274.2,
        "upper": 432.5,
        "warnings": [],
        "is_official": false,
        "label": "GRAP Stage III entry (AQI >= 401)"
      },
      "... 1 more"
    ]
  },
  "weather": {
    "available": true,
    "date": "2026-12-02",
    "wind_kmh": {
      "mean": 2.3,
      "min": 0.2,
      "max": 4.6
    },
    "boundary_layer_height_m": {
      "mean": 168.0,
      "min": 10.0,
      "max": 785.0
    },
    "temperature_c": {
      "mean": 17.7,
      "min": 13.3,
      "max": 22.3
    },
    "humidity_pct": {
      "mean": 76.0
    },
    "rain_mm": 0.0,
    "pressure_hpa": 996.0,
    "cloud_cover_pct": 85.0,
    "night_before": {
      "wind_kmh": 3.5,
      "blh_m": 31.0
    },
    "air_clearing_power": {
      "value": 108,
      "unit": "m2/s",
      "band": "Poor",
      "label": "Air-Clearing Power (ventilation coefficient)",
      "note": "approximate, configurable indicator: boundary layer height (m) x wind speed (m/s)",
      "daily_mean_of_hourly": 151.0
    }
  },
  "warnings": [
    "Live forecast uses observations up to 2026-11-29 (latest available), i.e. a 3-day lead model."
  ],
  "drivers": {
    "available": true,
    "target": "aqi",
    "unit": "AQI",
    "top": [
      {
        "feature": "wx_night_blh_mean",
        "label": "Shallow night-time layer",
        "value": 31.25,
        "contribution": 43.1,
        "direction": "up"
      },
      {
        "feature": "aqi_lag0",
        "label": "Lower latest observed AQI",
        "value": 311.0,
        "contribution": -42.7,
        "direction": "down"
      },
      {
        "feature": "wxp_vent_mean",
        "label": "wxp_vent_mean",
        "value": 156.69,
        "contribution": 14.1,
        "direction": "up"
      },
      "... 3 more"
    ],
    "sentences": [
      "The forecast is pushed up mainly by: shallow night-time layer and wxp_vent_mean.",
      "Pulling it down: lower latest observed AQI and wx_evening_wind_mean.",
      "Drivers explain the model's forecast (SHAP); they are not source attribution."
    ],
    "method": "SHAP TreeExplainer",
    "note": "Contributions converted from log-change space to approximate AQI units.",
    "disclaimer": "Drivers explain the model's forecast (SHAP); they are not source attribution."
  }
}
```

## `GET /api/forecast`

Historical replay: prediction next to what actually happened.

```bash
curl -s "http://localhost:8000/api/forecast?location=delhi&issue_date=2025-12-13"
```

Response `200`:

```json
{
  "mode": "historical_replay",
  "location": "delhi",
  "issue_time": "2025-12-13T18:00:00+05:30",
  "issue_date": "2025-12-13",
  "target_date": "2025-12-14",
  "horizon_days": 1,
  "last_observation_time": "2025-12-13T16:00:00+05:30",
  "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
  "model_version": "saansplan-engine-1.0.0",
  "weather_source": "Open-Meteo Previous Runs API (day-1 lead) + Historical Forecast API (BLH)",
  "weather_eval_type": "archived_forecast",
  "aqi": {
    "point": 408.0,
    "lower": 352.2,
    "upper": 463.7,
    "confidence": "Medium",
    "unit": "AQI",
    "category": "Severe",
    "category_hi": "गंभीर",
    "color": "#C00000",
    "range": [
      401,
      500
    ],
    "exceedance_probability": {
      "201": 1.0,
      "301": 0.998,
      "401": 0.596,
      "451": 0.1
    }
  },
  "model": {
    "variant": "replay",
    "algorithm": "LightGBM (objective=l2, target=change, features=v2, blended with Random Forest w=0.5)",
    "training_cutoff": "2025-03-10"
  },
  "pm25": {
    "point": 257.2,
    "lower": 197.0,
    "upper": 317.4,
    "confidence": "Medium",
    "unit": "µg/m³",
    "category": "Severe",
    "category_hi": "गंभीर",
    "color": "#C00000",
    "range": [
      401,
      500
    ]
  },
  "interval": "90% split-conformal",
  "grap_risk": {
    "type": "predicted_risk_not_official",
    "is_official": false,
    "predicted_stage": 3,
    "predicted_stage_name": "Stage III - Severe",
    "stages_in_interval": [
      2,
      3,
      4
    ],
    "watch_stages": [
      4
    ],
    "headline": "GRAP Stage III risk, Stage IV watch.",
    "lead_time": {
      "horizon_days": 1,
      "issue_date": "2025-12-13",
      "target_date": "2025-12-14",
      "text": "tomorrow (2025-12-14), issued 2025-12-13 18:00 IST, ~1 day lead (daily resolution)"
    },
    "wording": "Predicted threshold risk only. If such levels occur, they may lead authorities to consider GRAP measures; official decisions are published by CAQM.",
    "source_url": "https://caqm.nic.in/",
    "policy_verified_by_human": false
  },
  "alert_status": {
    "primary": {
      "metric": "aqi",
      "threshold": 451,
      "unit": "AQI",
      "status": "WATCH",
      "probability": 0.1,
      "rule": "exceedance_probability",
      "reason": "Estimated probability 10% is above the watch cut-off 3% (tuned to catch severe days).",
      "label": "AQI >= 451 (GRAP Stage IV band)",
      "is_official": false
    },
    "exceedance": [
      {
        "threshold": 201,
        "stage": 1,
        "label": "AQI >= 201 (GRAP Stage I band)",
        "probability": 1.0,
        "status": "WARNING",
        "reason": "Estimated probability 100% is at least 50%.",
        "watch_cutoff": 0.2
      },
      {
        "threshold": 301,
        "stage": 2,
        "label": "AQI >= 301 (GRAP Stage II band)",
        "probability": 0.998,
        "status": "WARNING",
        "reason": "Estimated probability 100% is at least 50%.",
        "watch_cutoff": 0.44
      },
      {
        "threshold": 401,
        "stage": 3,
        "label": "AQI >= 401 (GRAP Stage III band)",
        "probability": 0.596,
        "status": "WARNING",
        "reason": "Estimated probability 60% is at least 50%.",
        "watch_cutoff": 0.18
      },
      "... 1 more"
    ],
    "interval_rule": [
      {
        "metric": "aqi",
        "threshold": 201.0,
        "unit": "AQI",
        "status": "WARNING",
        "reason": "The whole 90% interval (352-464 AQI) is at or above 201.",
        "point": 408.0,
        "lower": 352.2,
        "upper": 463.7,
        "warnings": [],
        "is_official": false,
        "label": "GRAP Stage I entry (AQI >= 201)"
      },
      {
        "metric": "aqi",
        "threshold": 301.0,
        "unit": "AQI",
        "status": "WARNING",
        "reason": "The whole 90% interval (352-464 AQI) is at or above 301.",
        "point": 408.0,
        "lower": 352.2,
        "upper": 463.7,
        "warnings": [],
        "is_official": false,
        "label": "GRAP Stage II entry (AQI >= 301)"
      },
      {
        "metric": "aqi",
        "threshold": 401.0,
        "unit": "AQI",
        "status": "WATCH",
        "reason": "The 90% interval (352-464 AQI) overlaps 401; crossing is possible but not certain.",
        "point": 408.0,
        "lower": 352.2,
        "upper": 463.7,
        "warnings": [],
        "is_official": false,
        "label": "GRAP Stage III entry (AQI >= 401)"
      },
      "... 1 more"
    ]
  },
  "weather": {
    "available": true,
    "date": "2025-12-14",
    "wind_kmh": {
      "mean": 1.6,
      "min": 0.0,
      "max": 4.2
    },
    "boundary_layer_height_m": {
      "mean": 245.0,
      "min": 15.0,
      "max": 900.0
    },
    "temperature_c": {
      "mean": 17.9,
      "min": 11.2,
      "max": 24.8
    },
    "humidity_pct": {
      "mean": 68.0
    },
    "rain_mm": 0.0,
    "pressure_hpa": 993.0,
    "cloud_cover_pct": 90.0,
    "night_before": {
      "wind_kmh": 1.9,
      "blh_m": 56.0
    },
    "air_clearing_power": {
      "value": 107,
      "unit": "m2/s",
      "band": "Poor",
      "label": "Air-Clearing Power (ventilation coefficient)",
      "note": "approximate, configurable indicator: boundary layer height (m) x wind speed (m/s)",
      "daily_mean_of_hourly": 151.0
    }
  },
  "warnings": [],
  "actual": {
    "aqi": 461.0,
    "pm25": 388.4,
    "aqi_category": "Severe",
    "abs_error_aqi": 53.0,
    "abs_error_pm25": 131.2,
    "persistence_aqi": 431.0
  },
  "drivers": {
    "available": true,
    "target": "aqi",
    "unit": "AQI",
    "top": [
      {
        "feature": "aqi_lag0",
        "label": "Lower latest observed AQI",
        "value": 431.0,
        "contribution": -47.0,
        "direction": "down"
      },
      {
        "feature": "wx_night_blh_mean",
        "label": "Shallow night-time layer",
        "value": 56.25,
        "contribution": 15.7,
        "direction": "up"
      },
      {
        "feature": "pm25_change",
        "label": "PM2.5 rising",
        "value": 59.6,
        "contribution": -10.5,
        "direction": "down"
      },
      "... 3 more"
    ],
    "sentences": [
      "The forecast is pushed up mainly by: shallow night-time layer and wxp_rain_sum.",
      "Pulling it down: lower latest observed AQI and PM2.5 rising.",
      "Drivers explain the model's forecast (SHAP); they are not source attribution."
    ],
    "method": "SHAP TreeExplainer",
    "note": "Contributions converted from log-change space to approximate AQI units.",
    "disclaimer": "Drivers explain the model's forecast (SHAP); they are not source attribution."
  }
}
```

## `GET /api/forecast`

External CAMS forecast, labelled 'external model, not SaansPlan'.

```bash
curl -s "http://localhost:8000/api/forecast?mode=external_cams"
```

Response `200`:

```json
{
  "mode": "external_cams",
  "label": "external model, not SaansPlan",
  "issue_time": "2026-12-01T02:03",
  "target_date": "2026-12-02",
  "last_observation_time": "2026-11-29",
  "data_source": "CAMS global atmospheric composition forecast via Open-Meteo Air Quality API",
  "model_version": "external:CAMS",
  "weather_source": "CAMS (internal to the external model)",
  "weather_eval_type": "live_forecast",
  "fetched_at": "2026-12-01T01:48:14",
  "pm25": {
    "point": 167.7,
    "unit": "µg/m³",
    "lower": null,
    "upper": null,
    "category": "Very Poor",
    "category_hi": "बहुत खराब",
    "color": "#FF0000",
    "range": [
      301,
      400
    ]
  },
  "aqi_proxy_from_pm25_subindex": 337,
  "notes": [
    "No uncertainty interval: CAMS is not calibrated by SaansPlan.",
    "AQI proxy uses only the PM2.5 sub-index."
  ]
}
```

## `GET /api/replay/dates`

Valid replay issue dates + highlights (worst days, GRAP stage changes).

```bash
curl -s "http://localhost:8000/api/replay/dates"
```

Response `200`:

```json
{
  "mode": "historical_replay",
  "description": "Valid issue dates (18:00 IST) in the held-out test period. Target date = issue date + 1.",
  "test_period": {
    "from": "2025-03-11",
    "to": "2026-11-28"
  },
  "count": 628,
  "dates": [
    "2025-03-11",
    "2025-03-12",
    "2025-03-13",
    "... 625 more"
  ],
  "default_issue_date": "2025-12-13",
  "highlights": {
    "worst_aqi_days": [
      {
        "issue_date": "2025-12-13",
        "target_date": "2025-12-14",
        "actual_aqi": 461,
        "predicted_aqi": 409
      },
      {
        "issue_date": "2026-01-17",
        "target_date": "2026-01-18",
        "actual_aqi": 440,
        "predicted_aqi": 385
      },
      {
        "issue_date": "2025-12-12",
        "target_date": "2025-12-13",
        "actual_aqi": 431,
        "predicted_aqi": 342
      },
      "... 7 more"
    ],
    "grap_stage_changes": [
      {
        "issue_date": "2025-03-12",
        "target_date": "2025-03-13",
        "actual_aqi": 179,
        "actual_stage": 0
      },
      {
        "issue_date": "2025-03-23",
        "target_date": "2025-03-24",
        "actual_aqi": 206,
        "actual_stage": 1
      },
      {
        "issue_date": "2025-03-28",
        "target_date": "2025-03-29",
        "actual_aqi": 153,
        "actual_stage": 0
      },
      "... 114 more"
    ]
  }
}
```

## `GET /api/history`

Daily observed AQI/PM2.5 (nulls = gaps). Stations: location=dtu|ihbas|ito|sirifort (2024-25 PM2.5/PM10).

```bash
curl -s "http://localhost:8000/api/history?location=delhi&from=2026-11-20&to=2026-11-30"
```

Response `200`:

```json
{
  "mode": "observed",
  "location": "delhi",
  "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
  "units": {
    "aqi": "AQI",
    "pm25": "µg/m³"
  },
  "count": 11,
  "series": [
    {
      "date": "2026-11-20",
      "aqi": 270,
      "pm25": 134.2
    },
    {
      "date": "2026-11-21",
      "aqi": 265,
      "pm25": 126.0
    },
    {
      "date": "2026-11-22",
      "aqi": 239,
      "pm25": 112.7
    },
    "... 8 more"
  ],
  "gaps_are_null": true
}
```

## `GET /api/weather`

Hourly live weather + Air-Clearing Power (ventilation coefficient).

```bash
curl -s "http://localhost:8000/api/weather?location=delhi&hours=48"
```

Response `200`:

```json
{
  "mode": "live_forecast",
  "location": "delhi",
  "coordinates": [
    77.209,
    28.6139
  ],
  "weather_source": "Open-Meteo Forecast API (live forecast)",
  "fetched_at": "2026-12-01T01:48:13",
  "air_clearing_power": {
    "unit": "m2/s",
    "label": "Air-Clearing Power (ventilation coefficient)",
    "note": "approximate, configurable indicator: boundary layer height (m) x wind speed (m/s)"
  },
  "hours": [
    {
      "time": "2026-12-01T02:00:00+05:30",
      "temperature_c": 15.3,
      "humidity_pct": 86,
      "dew_point_c": 13.0,
      "wind_kmh": 2.8,
      "wind_dir_deg": 310,
      "precip_mm": 0.0,
      "pressure_hpa": 994.4,
      "cloud_cover_pct": 0,
      "blh_m": 30.0,
      "air_clearing_power": 23,
      "air_clearing_band": "Poor"
    },
    {
      "time": "2026-12-01T03:00:00+05:30",
      "temperature_c": 14.8,
      "humidity_pct": 88,
      "dew_point_c": 12.8,
      "wind_kmh": 2.8,
      "wind_dir_deg": 310,
      "precip_mm": 0.0,
      "pressure_hpa": 994.2,
      "cloud_cover_pct": 0,
      "blh_m": 25.0,
      "air_clearing_power": 19,
      "air_clearing_band": "Poor"
    },
    {
      "time": "2026-12-01T04:00:00+05:30",
      "temperature_c": 14.4,
      "humidity_pct": 90,
      "dew_point_c": 12.7,
      "wind_kmh": 2.5,
      "wind_dir_deg": 291,
      "precip_mm": 0.0,
      "pressure_hpa": 994.2,
      "cloud_cover_pct": 0,
      "blh_m": 25.0,
      "air_clearing_power": 17,
      "air_clearing_band": "Poor"
    },
    "... 45 more"
  ]
}
```

## `GET /api/evaluation`

Full evaluation.json (metrics vs baselines, GRAP thresholds, coverage, weather benefit, series).

```bash
curl -s "http://localhost:8000/api/evaluation"
```

Response `200`:

```json
{
  "mode": "historical_test_evaluation",
  "generated_at": "2026-12-01T02:01:30",
  "headline_horizon_days": 1,
  "weather_eval_type": "observed_weather",
  "models": {
    "aqi": {
      "lightgbm": {
        "sample_count": 628,
        "mae": 21.782,
        "rmse": 30.124,
        "r2": 0.898,
        "mean_bias": -4.835,
        "mae_persistence_same_rows": 27.858,
        "skill_vs_persistence": 0.218
      },
      "random_forest": {
        "sample_count": 628,
        "mae": 23.42,
        "rmse": 32.001,
        "r2": 0.885,
        "mean_bias": -4.578,
        "mae_persistence_same_rows": 27.858,
        "skill_vs_persistence": 0.159
      },
      "persistence": {
        "sample_count": 628,
        "mae": 27.858,
        "rmse": 38.766,
        "r2": 0.832,
        "mean_bias": -0.078,
        "mae_persistence_same_rows": 27.858,
        "skill_vs_persistence": 0.0
      },
      "rolling_mean_7d": {
        "sample_count": 628,
        "mae": 34.818,
        "rmse": 46.497,
        "r2": 0.758,
        "mean_bias": -0.38,
        "mae_persistence_same_rows": 27.858,
        "skill_vs_persistence": -0.25
      },
      "cams_raw": {
        "sample_count": 628,
        "mae": 60.549,
        "rmse": 80.05,
        "r2": 0.282,
        "mean_bias": -17.333,
        "mae_persistence_same_rows": 27.858,
        "skill_vs_persistence": -1.173
      },
      "lightgbm_on_cams_rows": {
        "sample_count": 628,
        "mae": 21.782,
        "rmse": 30.124,
        "r2": 0.898,
        "mean_bias": -4.835,
        "mae_persistence_same_rows": 27.858,
        "skill_vs_persistence": 0.218
      },
      "lightgbm_archived_forecast_weather": {
        "sample_count": 628,
        "mae": 21.757,
        "rmse": 30.317,
        "r2": 0.897,
        "mean_bias": -4.755,
        "mae_persistence_same_rows": 27.858,
        "skill_vs_persistence": 0.219
      },
      "lightgbm_observed_weather_same_rows_as_archived": {
        "sample_count": 628,
        "mae": 21.782,
        "rmse": 30.124,
        "r2": 0.898,
        "mean_bias": -4.835,
        "mae_persistence_same_rows": 27.858,
        "skill_vs_persistence": 0.218
      },
      "_meta": {
        "unit": "AQI",
        "target_type": "change",
        "algorithm": "LightGBM (objective=l2, target=change, features=v2, blended with Random Forest w=0.5)",
        "split_ranges": {
          "train": [
            "2015-05-01",
            "2022-04-26"
          ],
          "val": [
            "2022-04-27",
            "2024-01-15"
          ],
          "cal": [
            "2024-01-16",
            "2025-03-10"
          ],
          "test": [
            "2025-03-11",
            "2026-11-28"
          ]
        },
        "n_rows": {
          "train": 2509,
          "val": 627,
          "cal": 418,
          "test": 628
        }
      }
    },
    "aqi_by_horizon": {
      "h2": {
        "lightgbm": {
          "sample_count": 626,
          "mae": 27.672,
          "rmse": 38.21,
          "r2": 0.837,
          "mean_bias": -6.708,
          "mae_persistence_same_rows": 38.024,
          "skill_vs_persistence": 0.272
        },
        "persistence": {
          "sample_count": 626,
          "mae": 38.024,
          "rmse": 51.741,
          "r2": 0.701,
          "mean_bias": -0.315,
          "mae_persistence_same_rows": 38.024,
          "skill_vs_persistence": 0.0
        }
      },
      "h3": {
        "lightgbm": {
          "sample_count": 626,
          "mae": 28.433,
          "rmse": 39.779,
          "r2": 0.823,
          "mean_bias": -8.443,
          "mae_persistence_same_rows": 41.871,
          "skill_vs_persistence": 0.321
        },
        "persistence": {
          "sample_count": 626,
          "mae": 41.871,
          "rmse": 56.002,
          "r2": 0.65,
          "mean_bias": -0.257,
          "mae_persistence_same_rows": 41.871,
          "skill_vs_persistence": 0.0
        }
      }
    },
    "pm25": {
      "lightgbm": {
        "sample_count": 652,
        "mae": 16.608,
        "rmse": 26.728,
        "r2": 0.831,
        "mean_bias": -3.032,
        "mae_persistence_same_rows": 23.7,
        "skill_vs_persistence": 0.299
      },
      "random_forest": {
        "sample_count": 652,
        "mae": 18.207,
        "rmse": 28.219,
        "r2": 0.812,
        "mean_bias": 3.098,
        "mae_persistence_same_rows": 23.7,
        "skill_vs_persistence": 0.232
      },
      "persistence": {
        "sample_count": 652,
        "mae": 23.7,
        "rmse": 37.873,
        "r2": 0.661,
        "mean_bias": -0.261,
        "mae_persistence_same_rows": 23.7,
        "skill_vs_persistence": 0.0
      },
      "rolling_mean_7d": {
        "sample_count": 652,
        "mae": 23.052,
        "rmse": 36.831,
        "r2": 0.679,
        "mean_bias": -0.229,
        "mae_persistence_same_rows": 23.7,
        "skill_vs_persistence": 0.027
      },
      "cams_raw": {
        "sample_count": 652,
        "mae": 37.416,
        "rmse": 52.463,
        "r2": 0.35,
        "mean_bias": -2.55,
        "mae_persistence_same_rows": 23.7,
        "skill_vs_persistence": -0.579
      },
      "lightgbm_on_cams_rows": {
        "sample_count": 652,
        "mae": 16.608,
        "rmse": 26.728,
        "r2": 0.831,
        "mean_bias": -3.032,
        "mae_persistence_same_rows": 23.7,
        "skill_vs_persistence": 0.299
      },
      "lightgbm_archived_forecast_weather": {
        "sample_count": 652,
        "mae": 16.814,
        "rmse": 26.734,
        "r2": 0.831,
        "mean_bias": -2.097,
        "mae_persistence_same_rows": 23.7,
        "skill_vs_persistence": 0.291
      },
      "lightgbm_observed_weather_same_rows_as_archived": {
        "sample_count": 652,
        "mae": 16.608,
        "rmse": 26.728,
        "r2": 0.831,
        "mean_bias": -3.032,
        "mae_persistence_same_rows": 23.7,
        "skill_vs_persistence": 0.299
      },
      "_meta": {
        "unit": "µg/m³",
        "target_type": "change",
        "algorithm": "LightGBM (objective=l2, target=change, features=v2, blended with Random Forest w=0.5)",
        "split_ranges": {
          "train": [
            "2015-01-02",
            "2022-02-23"
          ],
          "val": [
            "2022-02-24",
            "2023-12-06"
          ],
          "cal": [
            "2023-12-07",
            "2025-02-12"
          ],
          "test": [
            "2025-02-13",
            "2026-11-28"
          ]
        },
        "n_rows": {
          "train": 2606,
          "val": 651,
          "cal": 434,
          "test": 652
        }
      }
    },
    "pm25_by_horizon": {
      "h2": {
        "lightgbm": {
          "sample_count": 652,
          "mae": 18.774,
          "rmse": 30.768,
          "r2": 0.776,
          "mean_bias": -3.926,
          "mae_persistence_same_rows": 26.487,
          "skill_vs_persistence": 0.291
        },
        "persistence": {
          "sample_count": 652,
          "mae": 26.487,
          "rmse": 41.738,
          "r2": 0.588,
          "mean_bias": -0.216,
          "mae_persistence_same_rows": 26.487,
          "skill_vs_persistence": 0.0
        }
      },
      "h3": {
        "lightgbm": {
          "sample_count": 651,
          "mae": 18.753,
          "rmse": 30.577,
          "r2": 0.779,
          "mean_bias": 2.128,
          "mae_persistence_same_rows": 27.208,
          "skill_vs_persistence": 0.311
        },
        "persistence": {
          "sample_count": 651,
          "mae": 27.208,
          "rmse": 42.96,
          "r2": 0.564,
          "mean_bias": -0.318,
          "mae_persistence_same_rows": 27.208,
          "skill_vs_persistence": 0.0
        }
      }
    }
  },
  "thresholds": [
    {
      "threshold": "AQI > 200",
      "event_definition": "actual AQI >= 201",
      "lightgbm": {
        "events": 230,
        "precision": 0.9,
        "recall": 0.865,
        "f1": 0.882,
        "false_alarm_rate": 0.1,
        "missed_event_rate": 0.135,
        "confusion_matrix": {
          "tp": 199,
          "fp": 22,
          "fn": 31,
          "tn": 376
        }
      },
      "persistence": {
        "events": 230,
        "precision": 0.848,
        "recall": 0.848,
        "f1": 0.848,
        "false_alarm_rate": 0.152,
        "missed_event_rate": 0.152,
        "confusion_matrix": {
          "tp": 195,
          "fp": 35,
          "fn": 35,
          "tn": 363
        }
      },
      "cams_raw": {
        "events": 230,
        "precision": 0.626,
        "recall": 0.539,
        "f1": 0.579,
        "false_alarm_rate": 0.374,
        "missed_event_rate": 0.461,
        "confusion_matrix": {
          "tp": 124,
          "fp": 74,
          "fn": 106,
          "tn": 324
        }
      },
      "lightgbm_archived_forecast_weather": {
        "events": 230,
        "precision": 0.892,
        "recall": 0.861,
        "f1": 0.876,
        "false_alarm_rate": 0.108,
        "missed_event_rate": 0.139,
        "confusion_matrix": {
          "tp": 198,
          "fp": 24,
          "fn": 32,
          "tn": 374
        }
      },
      "probability_rule": {
        "watch_cutoff": 0.2,
        "hits": 206,
        "misses": 24,
        "false_alarms": 43,
        "events": 230,
        "brier": 0.0673
      },
      "alerts": {
        "WARNING": {
          "issued": 126,
          "hits": 126,
          "false_alarms": 0
        },
        "WATCH": {
          "issued": 193,
          "hits": 101,
          "false_alarms": 92
        },
        "WARNING_or_WATCH": {
          "hits": 227,
          "misses": 3,
          "false_alarms": 92
        }
      }
    },
    {
      "threshold": "AQI > 300",
      "event_definition": "actual AQI >= 301",
      "lightgbm": {
        "events": 93,
        "precision": 0.895,
        "recall": 0.731,
        "f1": 0.805,
        "false_alarm_rate": 0.105,
        "missed_event_rate": 0.269,
        "confusion_matrix": {
          "tp": 68,
          "fp": 8,
          "fn": 25,
          "tn": 527
        }
      },
      "persistence": {
        "events": 93,
        "precision": 0.804,
        "recall": 0.796,
        "f1": 0.8,
        "false_alarm_rate": 0.196,
        "missed_event_rate": 0.204,
        "confusion_matrix": {
          "tp": 74,
          "fp": 18,
          "fn": 19,
          "tn": 517
        }
      },
      "cams_raw": {
        "events": 93,
        "precision": 0.525,
        "recall": 0.452,
        "f1": 0.486,
        "false_alarm_rate": 0.475,
        "missed_event_rate": 0.548,
        "confusion_matrix": {
          "tp": 42,
          "fp": 38,
          "fn": 51,
          "tn": 497
        }
      },
      "lightgbm_archived_forecast_weather": {
        "events": 93,
        "precision": 0.895,
        "recall": 0.731,
        "f1": 0.805,
        "false_alarm_rate": 0.105,
        "missed_event_rate": 0.269,
        "confusion_matrix": {
          "tp": 68,
          "fp": 8,
          "fn": 25,
          "tn": 527
        }
      },
      "probability_rule": {
        "watch_cutoff": 0.44,
        "hits": 69,
        "misses": 24,
        "false_alarms": 10,
        "events": 93,
        "brier": 0.0372
      },
      "alerts": {
        "WARNING": {
          "issued": 30,
          "hits": 30,
          "false_alarms": 0
        },
        "WATCH": {
          "issued": 98,
          "hits": 60,
          "false_alarms": 38
        },
        "WARNING_or_WATCH": {
          "hits": 90,
          "misses": 3,
          "false_alarms": 38
        }
      }
    },
    {
      "threshold": "AQI > 400",
      "event_definition": "actual AQI >= 401",
      "lightgbm": {
        "events": 10,
        "precision": 1.0,
        "recall": 0.2,
        "f1": 0.333,
        "false_alarm_rate": 0.0,
        "missed_event_rate": 0.8,
        "confusion_matrix": {
          "tp": 2,
          "fp": 0,
          "fn": 8,
          "tn": 618
        }
      },
      "persistence": {
        "events": 10,
        "precision": 0.5,
        "recall": 0.5,
        "f1": 0.5,
        "false_alarm_rate": 0.5,
        "missed_event_rate": 0.5,
        "confusion_matrix": {
          "tp": 5,
          "fp": 5,
          "fn": 5,
          "tn": 613
        }
      },
      "cams_raw": {
        "events": 10,
        "precision": null,
        "recall": 0.0,
        "f1": null,
        "false_alarm_rate": null,
        "missed_event_rate": 1.0,
        "confusion_matrix": {
          "tp": 0,
          "fp": 0,
          "fn": 10,
          "tn": 618
        }
      },
      "lightgbm_archived_forecast_weather": {
        "events": 10,
        "precision": 1.0,
        "recall": 0.2,
        "f1": 0.333,
        "false_alarm_rate": 0.0,
        "missed_event_rate": 0.8,
        "confusion_matrix": {
          "tp": 2,
          "fp": 0,
          "fn": 8,
          "tn": 618
        }
      },
      "probability_rule": {
        "watch_cutoff": 0.18,
        "hits": 5,
        "misses": 5,
        "false_alarms": 7,
        "events": 10,
        "brier": 0.0104
      },
      "alerts": {
        "WARNING": {
          "issued": 0,
          "hits": 0,
          "false_alarms": 0
        },
        "WATCH": {
          "issued": 40,
          "hits": 9,
          "false_alarms": 31
        },
        "WARNING_or_WATCH": {
          "hits": 9,
          "misses": 1,
          "false_alarms": 31
        }
      }
    },
    "... 1 more"
  ],
  "notes": [
    "Regression results are reported as MAE/RMSE/R²/bias and skill vs persistence, never as an 'accuracy %'.",
    "Training weather = ERA5 reanalysis (observed_weather, perfect-prognosis). 'lightgbm_archived_forecast_weather' re-scores the same model with archived day-1 forecasts (Open-Meteo Previous Runs; BLH from the Historical Forecast API) - the realistic operational number.",
    "AQI persistence = today's CPCB 4 PM bulletin AQI. PM2.5 persistence = the latest complete calendar day (yesterday), because today's PM2.5 day mean is not complete at 18:00 issue time.",
    "... 3 more"
  ],
  "test_period": {
    "from": "2025-03-12",
    "to": "2026-11-29"
  },
  "sample_count": 628,
  "interval_coverage": {
    "aqi": {
      "target": 0.9,
      "empirical": 0.881,
      "winter": 0.877,
      "other": 0.882,
      "mean_width": 90.1,
      "sample_count": 628,
      "method": "split-conformal, absolute errors, season-Mondrian (winter=Oct-Feb)",
      "q": {
        "all": 49.5,
        "winter": 55.8,
        "other": 39.6
      }
    },
    "pm25": {
      "target": 0.9,
      "empirical": 0.885,
      "winter": 0.867,
      "other": 0.894,
      "mean_width": 69.6,
      "sample_count": 652,
      "method": "split-conformal, absolute errors, season-Mondrian (winter=Oct-Feb)",
      "q": {
        "all": 41.7,
        "winter": 60.2,
        "other": 21.7
      }
    }
  },
  "mae_by_month": {
    "aqi": [
      {
        "month": "2025-03",
        "mae_lightgbm": 18.5,
        "mae_persistence": 28.5,
        "n": 20
      },
      {
        "month": "2025-04",
        "mae_lightgbm": 17.8,
        "mae_persistence": 26.2,
        "n": 30
      },
      {
        "month": "2025-05",
        "mae_lightgbm": 25.8,
        "mae_persistence": 33.6,
        "n": 31
      },
      "... 18 more"
    ],
    "pm25": [
      {
        "month": "2025-02",
        "mae_lightgbm": 17.4,
        "mae_persistence": 30.8,
        "n": 15
      },
      {
        "month": "2025-03",
        "mae_lightgbm": 12.8,
        "mae_persistence": 21.0,
        "n": 31
      },
      {
        "month": "2025-04",
        "mae_lightgbm": 11.3,
        "mae_persistence": 18.5,
        "n": 30
      },
      "... 19 more"
    ]
  },
  "weather_benefit": {
    "aqi": {
      "mae_without_weather": 26.34,
      "mae_with_weather": 21.78,
      "mae_with_archived_forecast_weather": 21.757,
      "sample_count": 628,
      "evaluation_period": {
        "from": "2025-03-12",
        "to": "2026-11-29"
      },
      "note": "Same LightGBM settings and split, retrained without the weather features. 'with weather' uses ERA5 for the target day (observed_weather); the archived-forecast row uses day-1 archived forecasts (realistic)."
    },
    "pm25": {
      "mae_without_weather": 19.04,
      "mae_with_weather": 16.61,
      "mae_with_archived_forecast_weather": 16.814,
      "sample_count": 652,
      "evaluation_period": {
        "from": "2025-03-12",
        "to": "2026-11-29"
      },
      "note": "Same LightGBM settings and split, retrained without the weather features. 'with weather' uses ERA5 for the target day (observed_weather); the archived-forecast row uses day-1 archived forecasts (realistic)."
    }
  },
  "series": {
    "aqi": [
      {
        "date": "2025-03-12",
        "actual": 228.0,
        "predicted": 213.0,
        "lower": 173.4,
        "upper": 252.6,
        "persistence": 262.0,
        "cams": 155.6,
        "predicted_archived_weather": 219.4
      },
      {
        "date": "2025-03-13",
        "actual": 179.0,
        "predicted": 194.3,
        "lower": 154.7,
        "upper": 233.9,
        "persistence": 228.0,
        "cams": 121.5,
        "predicted_archived_weather": 205.4
      },
      {
        "date": "2025-03-14",
        "actual": 198.0,
        "predicted": 190.5,
        "lower": 150.9,
        "upper": 230.1,
        "persistence": 179.0,
        "cams": 111.2,
        "predicted_archived_weather": 199.4
      },
      "... 625 more"
    ],
    "pm25": [
      {
        "date": "2025-02-14",
        "actual": 57.1,
        "predicted": 73.1,
        "lower": 12.9,
        "upper": 133.3,
        "persistence": 79.5,
        "cams": 45.6,
        "predicted_archived_weather": 76.3
      },
      {
        "date": "2025-02-15",
        "actual": 96.1,
        "predicted": 75.7,
        "lower": 15.5,
        "upper": 135.9,
        "persistence": 53.5,
        "cams": 67.2,
        "predicted_archived_weather": 75.9
      },
      {
        "date": "2025-02-16",
        "actual": 150.8,
        "predicted": 76.4,
        "lower": 16.2,
        "upper": 136.6,
        "persistence": 57.1,
        "cams": 89.5,
        "predicted_archived_weather": 75.1
      },
      "... 649 more"
    ]
  },
  "feature_importance": {
    "aqi": [
      {
        "feature": "aqi_lag0",
        "gain": 364.26663963496685
      },
      {
        "feature": "wx_night_blh_mean",
        "gain": 162.8129493445158
      },
      {
        "feature": "wx_night_wind_mean",
        "gain": 89.3316006809473
      },
      "... 17 more"
    ],
    "pm25": [
      {
        "feature": "pm25_lag1",
        "gain": 1052.6410271972418
      },
      {
        "feature": "aqi_change",
        "gain": 591.9280341565609
      },
      {
        "feature": "wx_night_blh_mean",
        "gain": 483.02220726013184
      },
      "... 17 more"
    ]
  },
  "benchmark": {
    "method": "Expanding-window walk-forward: retrain before each winter (Oct 1) on all earlier data; forecast every day Oct 1 - end Feb with a 1-day lead (issue 18:00 IST). Choices made only on selection winters 2019-20..2022-23; winters 2023-24..2025-26 locked.",
    "config": "v2_rf50_widecal",
    "probability_thresholds": {
      "301": 0.44,
      "401": 0.18,
      "451": 0.03
    },
    "winters": {
      "2023-24": {
        "observed_weather": {
          "saansplan_v2": {
            "n": 152,
            "mae": 29.53,
            "rmse": 40.5,
            "bias": 9.06,
            "bias_pct": 3.0,
            "mae_persistence": 32.51,
            "coverage_90": 0.842,
            "skill_vs_persistence": 0.092,
            "point_ge_301": {
              "events": 92,
              "hits": 88,
              "misses": 4,
              "false_alarms": 6,
              "alarms": 94
            },
            "persistence_ge_301": {
              "events": 92,
              "hits": 84,
              "misses": 8,
              "false_alarms": 8,
              "alarms": 92
            },
            "prob_ge_301": {
              "events": 92,
              "hits": 88,
              "misses": 4,
              "false_alarms": 6,
              "alarms": 94
            },
            "point_ge_401": {
              "events": 15,
              "hits": 6,
              "misses": 9,
              "false_alarms": 3,
              "alarms": 9
            },
            "persistence_ge_401": {
              "events": 15,
              "hits": 7,
              "misses": 8,
              "false_alarms": 8,
              "alarms": 15
            },
            "prob_ge_401": {
              "events": 15,
              "hits": 12,
              "misses": 3,
              "false_alarms": 20,
              "alarms": 32
            },
            "point_ge_451": {
              "events": 2,
              "hits": 0,
              "misses": 2,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 2,
              "hits": 0,
              "misses": 2,
              "false_alarms": 2,
              "alarms": 2
            },
            "prob_ge_451": {
              "events": 2,
              "hits": 1,
              "misses": 1,
              "false_alarms": 20,
              "alarms": 21
            }
          },
          "saansplan_v1": {
            "n": 152,
            "mae": 36.99,
            "rmse": 50.49,
            "bias": 20.81,
            "bias_pct": 6.9,
            "mae_persistence": 32.51,
            "coverage_90": 0.901,
            "skill_vs_persistence": -0.138,
            "point_ge_301": {
              "events": 92,
              "hits": 89,
              "misses": 3,
              "false_alarms": 12,
              "alarms": 101
            },
            "persistence_ge_301": {
              "events": 92,
              "hits": 84,
              "misses": 8,
              "false_alarms": 8,
              "alarms": 92
            },
            "point_ge_401": {
              "events": 15,
              "hits": 9,
              "misses": 6,
              "false_alarms": 9,
              "alarms": 18
            },
            "persistence_ge_401": {
              "events": 15,
              "hits": 7,
              "misses": 8,
              "false_alarms": 8,
              "alarms": 15
            },
            "point_ge_451": {
              "events": 2,
              "hits": 0,
              "misses": 2,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 2,
              "hits": 0,
              "misses": 2,
              "false_alarms": 2,
              "alarms": 2
            }
          }
        },
        "archived_forecast": {
          "saansplan_v2": {
            "n": 41,
            "mae": 46.72,
            "rmse": 57.73,
            "bias": 28.51,
            "bias_pct": 10.9,
            "mae_persistence": 37.73,
            "coverage_90": 0.659,
            "skill_vs_persistence": -0.238,
            "point_ge_301": {
              "events": 16,
              "hits": 14,
              "misses": 2,
              "false_alarms": 2,
              "alarms": 16
            },
            "persistence_ge_301": {
              "events": 16,
              "hits": 15,
              "misses": 1,
              "false_alarms": 2,
              "alarms": 17
            },
            "prob_ge_301": {
              "events": 16,
              "hits": 15,
              "misses": 1,
              "false_alarms": 3,
              "alarms": 18
            },
            "point_ge_401": {
              "events": 2,
              "hits": 0,
              "misses": 2,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_401": {
              "events": 2,
              "hits": 0,
              "misses": 2,
              "false_alarms": 2,
              "alarms": 2
            },
            "prob_ge_401": {
              "events": 2,
              "hits": 0,
              "misses": 2,
              "false_alarms": 0,
              "alarms": 0
            },
            "point_ge_451": {
              "events": 0,
              "hits": 0,
              "misses": 0,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 0,
              "hits": 0,
              "misses": 0,
              "false_alarms": 0,
              "alarms": 0
            },
            "prob_ge_451": {
              "events": 0,
              "hits": 0,
              "misses": 0,
              "false_alarms": 0,
              "alarms": 0
            }
          },
          "saansplan_v1": {
            "n": 41,
            "mae": 65.33,
            "rmse": 79.52,
            "bias": 59.0,
            "bias_pct": 22.7,
            "mae_persistence": 37.73,
            "coverage_90": 0.659,
            "skill_vs_persistence": -0.732,
            "point_ge_301": {
              "events": 16,
              "hits": 16,
              "misses": 0,
              "false_alarms": 8,
              "alarms": 24
            },
            "persistence_ge_301": {
              "events": 16,
              "hits": 15,
              "misses": 1,
              "false_alarms": 2,
              "alarms": 17
            },
            "point_ge_401": {
              "events": 2,
              "hits": 0,
              "misses": 2,
              "false_alarms": 2,
              "alarms": 2
            },
            "persistence_ge_401": {
              "events": 2,
              "hits": 0,
              "misses": 2,
              "false_alarms": 2,
              "alarms": 2
            },
            "point_ge_451": {
              "events": 0,
              "hits": 0,
              "misses": 0,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 0,
              "hits": 0,
              "misses": 0,
              "false_alarms": 0,
              "alarms": 0
            }
          }
        }
      },
      "2024-25": {
        "observed_weather": {
          "saansplan_v2": {
            "n": 149,
            "mae": 31.9,
            "rmse": 40.97,
            "bias": -8.79,
            "bias_pct": -3.1,
            "mae_persistence": 37.82,
            "coverage_90": 0.819,
            "skill_vs_persistence": 0.157,
            "point_ge_301": {
              "events": 67,
              "hits": 58,
              "misses": 9,
              "false_alarms": 3,
              "alarms": 61
            },
            "persistence_ge_301": {
              "events": 67,
              "hits": 58,
              "misses": 9,
              "false_alarms": 10,
              "alarms": 68
            },
            "prob_ge_301": {
              "events": 67,
              "hits": 59,
              "misses": 8,
              "false_alarms": 5,
              "alarms": 64
            },
            "point_ge_401": {
              "events": 14,
              "hits": 4,
              "misses": 10,
              "false_alarms": 1,
              "alarms": 5
            },
            "persistence_ge_401": {
              "events": 14,
              "hits": 9,
              "misses": 5,
              "false_alarms": 5,
              "alarms": 14
            },
            "prob_ge_401": {
              "events": 14,
              "hits": 5,
              "misses": 9,
              "false_alarms": 5,
              "alarms": 10
            },
            "point_ge_451": {
              "events": 3,
              "hits": 0,
              "misses": 3,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 3,
              "hits": 1,
              "misses": 2,
              "false_alarms": 2,
              "alarms": 3
            },
            "prob_ge_451": {
              "events": 3,
              "hits": 2,
              "misses": 1,
              "false_alarms": 4,
              "alarms": 6
            }
          },
          "saansplan_v1": {
            "n": 149,
            "mae": 35.27,
            "rmse": 45.71,
            "bias": -11.92,
            "bias_pct": -4.2,
            "mae_persistence": 37.82,
            "coverage_90": 0.933,
            "skill_vs_persistence": 0.067,
            "point_ge_301": {
              "events": 67,
              "hits": 50,
              "misses": 17,
              "false_alarms": 6,
              "alarms": 56
            },
            "persistence_ge_301": {
              "events": 67,
              "hits": 58,
              "misses": 9,
              "false_alarms": 10,
              "alarms": 68
            },
            "point_ge_401": {
              "events": 14,
              "hits": 4,
              "misses": 10,
              "false_alarms": 1,
              "alarms": 5
            },
            "persistence_ge_401": {
              "events": 14,
              "hits": 9,
              "misses": 5,
              "false_alarms": 5,
              "alarms": 14
            },
            "point_ge_451": {
              "events": 3,
              "hits": 0,
              "misses": 3,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 3,
              "hits": 1,
              "misses": 2,
              "false_alarms": 2,
              "alarms": 3
            }
          }
        },
        "archived_forecast": {
          "saansplan_v2": {
            "n": 149,
            "mae": 32.35,
            "rmse": 41.97,
            "bias": -11.23,
            "bias_pct": -3.9,
            "mae_persistence": 37.82,
            "coverage_90": 0.846,
            "skill_vs_persistence": 0.145,
            "point_ge_301": {
              "events": 67,
              "hits": 56,
              "misses": 11,
              "false_alarms": 3,
              "alarms": 59
            },
            "persistence_ge_301": {
              "events": 67,
              "hits": 58,
              "misses": 9,
              "false_alarms": 10,
              "alarms": 68
            },
            "prob_ge_301": {
              "events": 67,
              "hits": 56,
              "misses": 11,
              "false_alarms": 3,
              "alarms": 59
            },
            "point_ge_401": {
              "events": 14,
              "hits": 4,
              "misses": 10,
              "false_alarms": 0,
              "alarms": 4
            },
            "persistence_ge_401": {
              "events": 14,
              "hits": 9,
              "misses": 5,
              "false_alarms": 5,
              "alarms": 14
            },
            "prob_ge_401": {
              "events": 14,
              "hits": 5,
              "misses": 9,
              "false_alarms": 3,
              "alarms": 8
            },
            "point_ge_451": {
              "events": 3,
              "hits": 0,
              "misses": 3,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 3,
              "hits": 1,
              "misses": 2,
              "false_alarms": 2,
              "alarms": 3
            },
            "prob_ge_451": {
              "events": 3,
              "hits": 2,
              "misses": 1,
              "false_alarms": 5,
              "alarms": 7
            }
          },
          "saansplan_v1": {
            "n": 149,
            "mae": 35.71,
            "rmse": 46.94,
            "bias": -14.23,
            "bias_pct": -5.0,
            "mae_persistence": 37.82,
            "coverage_90": 0.926,
            "skill_vs_persistence": 0.056,
            "point_ge_301": {
              "events": 67,
              "hits": 52,
              "misses": 15,
              "false_alarms": 3,
              "alarms": 55
            },
            "persistence_ge_301": {
              "events": 67,
              "hits": 58,
              "misses": 9,
              "false_alarms": 10,
              "alarms": 68
            },
            "point_ge_401": {
              "events": 14,
              "hits": 1,
              "misses": 13,
              "false_alarms": 0,
              "alarms": 1
            },
            "persistence_ge_401": {
              "events": 14,
              "hits": 9,
              "misses": 5,
              "false_alarms": 5,
              "alarms": 14
            },
            "point_ge_451": {
              "events": 3,
              "hits": 0,
              "misses": 3,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 3,
              "hits": 1,
              "misses": 2,
              "false_alarms": 2,
              "alarms": 3
            }
          }
        }
      },
      "2025-26": {
        "observed_weather": {
          "saansplan_v2": {
            "n": 151,
            "mae": 28.21,
            "rmse": 36.91,
            "bias": -14.02,
            "bias_pct": -4.8,
            "mae_persistence": 35.05,
            "coverage_90": 0.881,
            "skill_vs_persistence": 0.195,
            "point_ge_301": {
              "events": 80,
              "hits": 57,
              "misses": 23,
              "false_alarms": 5,
              "alarms": 62
            },
            "persistence_ge_301": {
              "events": 80,
              "hits": 64,
              "misses": 16,
              "false_alarms": 16,
              "alarms": 80
            },
            "prob_ge_301": {
              "events": 80,
              "hits": 57,
              "misses": 23,
              "false_alarms": 5,
              "alarms": 62
            },
            "point_ge_401": {
              "events": 10,
              "hits": 2,
              "misses": 8,
              "false_alarms": 0,
              "alarms": 2
            },
            "persistence_ge_401": {
              "events": 10,
              "hits": 5,
              "misses": 5,
              "false_alarms": 5,
              "alarms": 10
            },
            "prob_ge_401": {
              "events": 10,
              "hits": 7,
              "misses": 3,
              "false_alarms": 7,
              "alarms": 14
            },
            "point_ge_451": {
              "events": 1,
              "hits": 0,
              "misses": 1,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 1,
              "hits": 0,
              "misses": 1,
              "false_alarms": 1,
              "alarms": 1
            },
            "prob_ge_451": {
              "events": 1,
              "hits": 1,
              "misses": 0,
              "false_alarms": 8,
              "alarms": 9
            }
          },
          "saansplan_v1": {
            "n": 151,
            "mae": 31.89,
            "rmse": 41.1,
            "bias": -18.28,
            "bias_pct": -6.2,
            "mae_persistence": 35.05,
            "coverage_90": 0.854,
            "skill_vs_persistence": 0.09,
            "point_ge_301": {
              "events": 80,
              "hits": 53,
              "misses": 27,
              "false_alarms": 3,
              "alarms": 56
            },
            "persistence_ge_301": {
              "events": 80,
              "hits": 64,
              "misses": 16,
              "false_alarms": 16,
              "alarms": 80
            },
            "point_ge_401": {
              "events": 10,
              "hits": 2,
              "misses": 8,
              "false_alarms": 0,
              "alarms": 2
            },
            "persistence_ge_401": {
              "events": 10,
              "hits": 5,
              "misses": 5,
              "false_alarms": 5,
              "alarms": 10
            },
            "point_ge_451": {
              "events": 1,
              "hits": 0,
              "misses": 1,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 1,
              "hits": 0,
              "misses": 1,
              "false_alarms": 1,
              "alarms": 1
            }
          }
        },
        "archived_forecast": {
          "saansplan_v2": {
            "n": 151,
            "mae": 27.82,
            "rmse": 37.4,
            "bias": -13.5,
            "bias_pct": -4.6,
            "mae_persistence": 35.05,
            "coverage_90": 0.881,
            "skill_vs_persistence": 0.206,
            "point_ge_301": {
              "events": 80,
              "hits": 57,
              "misses": 23,
              "false_alarms": 5,
              "alarms": 62
            },
            "persistence_ge_301": {
              "events": 80,
              "hits": 64,
              "misses": 16,
              "false_alarms": 16,
              "alarms": 80
            },
            "prob_ge_301": {
              "events": 80,
              "hits": 59,
              "misses": 21,
              "false_alarms": 5,
              "alarms": 64
            },
            "point_ge_401": {
              "events": 10,
              "hits": 2,
              "misses": 8,
              "false_alarms": 0,
              "alarms": 2
            },
            "persistence_ge_401": {
              "events": 10,
              "hits": 5,
              "misses": 5,
              "false_alarms": 5,
              "alarms": 10
            },
            "prob_ge_401": {
              "events": 10,
              "hits": 7,
              "misses": 3,
              "false_alarms": 8,
              "alarms": 15
            },
            "point_ge_451": {
              "events": 1,
              "hits": 0,
              "misses": 1,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 1,
              "hits": 0,
              "misses": 1,
              "false_alarms": 1,
              "alarms": 1
            },
            "prob_ge_451": {
              "events": 1,
              "hits": 1,
              "misses": 0,
              "false_alarms": 8,
              "alarms": 9
            }
          },
          "saansplan_v1": {
            "n": 151,
            "mae": 30.83,
            "rmse": 40.03,
            "bias": -18.02,
            "bias_pct": -6.1,
            "mae_persistence": 35.05,
            "coverage_90": 0.861,
            "skill_vs_persistence": 0.12,
            "point_ge_301": {
              "events": 80,
              "hits": 54,
              "misses": 26,
              "false_alarms": 4,
              "alarms": 58
            },
            "persistence_ge_301": {
              "events": 80,
              "hits": 64,
              "misses": 16,
              "false_alarms": 16,
              "alarms": 80
            },
            "point_ge_401": {
              "events": 10,
              "hits": 2,
              "misses": 8,
              "false_alarms": 0,
              "alarms": 2
            },
            "persistence_ge_401": {
              "events": 10,
              "hits": 5,
              "misses": 5,
              "false_alarms": 5,
              "alarms": 10
            },
            "point_ge_451": {
              "events": 1,
              "hits": 0,
              "misses": 1,
              "false_alarms": 0,
              "alarms": 0
            },
            "persistence_ge_451": {
              "events": 1,
              "hits": 0,
              "misses": 1,
              "false_alarms": 1,
              "alarms": 1
            }
          }
        }
      }
    },
    "pm25_bias_pct": {
      "2019-20": -1.8,
      "2020-21": -1.3,
      "2021-22": 3.9,
      "2022-23": 6.2,
      "2023-24": 5.3,
      "2024-25": -8.2,
      "2025-26": -10.3
    },
    "pm25_mae": {
      "2019-20": 36.8,
      "2020-21": 38.9,
      "2021-22": 32.9,
      "2022-23": 29.4,
      "2023-24": 32.6,
      "2024-25": 33.6,
      "2025-26": 31.6
    },
    "aqews_source": "CEEW (Oct 2025), 'How well can Delhi predict air quality' - evaluation of Delhi's Air Quality Early Warning System",
    "aqews_source_url": "https://www.ceew.in/sites/default/files/ceew-how-well-can-delhi-predict-air-quality.pdf",
    "aqews_pm25_bias": "underpredicts PM2.5 by ~30-35% (as reported in press coverage of the brief)",
    "comparison": [
      {
        "winter": "2023-24",
        "event": "AQI > 300",
        "aqews": {
          "hits": 83,
          "events": 92,
          "false_alarms": "not published"
        },
        "saansplan_v2_probability_rule": {
          "events": 92,
          "hits": 88,
          "misses": 4,
          "false_alarms": 6,
          "alarms": 94
        },
        "saansplan_v2_point_forecast": {
          "events": 92,
          "hits": 88,
          "misses": 4,
          "false_alarms": 6,
          "alarms": 94
        },
        "persistence": {
          "events": 92,
          "hits": 84,
          "misses": 8,
          "false_alarms": 8,
          "alarms": 92
        },
        "saansplan_v2_probability_rule_archived_weather": {
          "events": 16,
          "hits": 15,
          "misses": 1,
          "false_alarms": 3,
          "alarms": 18
        }
      },
      {
        "winter": "2023-24",
        "event": "AQI > 400",
        "aqews": {
          "hits": 1,
          "events": 15,
          "false_alarms": "not published"
        },
        "saansplan_v2_probability_rule": {
          "events": 15,
          "hits": 12,
          "misses": 3,
          "false_alarms": 20,
          "alarms": 32
        },
        "saansplan_v2_point_forecast": {
          "events": 15,
          "hits": 6,
          "misses": 9,
          "false_alarms": 3,
          "alarms": 9
        },
        "persistence": {
          "events": 15,
          "hits": 7,
          "misses": 8,
          "false_alarms": 8,
          "alarms": 15
        },
        "saansplan_v2_probability_rule_archived_weather": {
          "events": 2,
          "hits": 0,
          "misses": 2,
          "false_alarms": 0,
          "alarms": 0
        }
      },
      {
        "winter": "2024-25",
        "event": "AQI > 300",
        "aqews": {
          "hits": 54,
          "events": 58,
          "false_alarms": "not published"
        },
        "saansplan_v2_probability_rule": {
          "events": 67,
          "hits": 59,
          "misses": 8,
          "false_alarms": 5,
          "alarms": 64
        },
        "saansplan_v2_point_forecast": {
          "events": 67,
          "hits": 58,
          "misses": 9,
          "false_alarms": 3,
          "alarms": 61
        },
        "persistence": {
          "events": 67,
          "hits": 58,
          "misses": 9,
          "false_alarms": 10,
          "alarms": 68
        },
        "saansplan_v2_probability_rule_archived_weather": {
          "events": 67,
          "hits": 56,
          "misses": 11,
          "false_alarms": 3,
          "alarms": 59
        }
      },
      "... 1 more"
    ],
    "caveats": [
      "Indicative comparison: AQEWS lead time and exact winter window are not fully documented in the public brief; our 2023-24 event counts (92 >300, 15 >400) match CEEW's exactly, 2024-25 >300 does not (ours 68 vs 58).",
      "AQEWS false alarms are not published; ours are reported in full.",
      "observed_weather rows use ERA5 for the target day; archived_forecast rows use day-1 archived forecasts (operationally realistic) and exist from 2024 only."
    ]
  }
}
```

## `GET /api/grap`

Predicted GRAP risk (never official), official status, ladder, lead time, policy text.

```bash
curl -s "http://localhost:8000/api/grap?issue_date=2025-12-13"
```

Response `200`:

```json
{
  "mode": "historical_replay",
  "issue_time": "2025-12-13T18:00:00+05:30",
  "target_date": "2025-12-14",
  "last_observation_time": "2025-12-13T16:00:00+05:30",
  "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
  "model_version": "saansplan-engine-1.0.0",
  "weather_source": "Open-Meteo Previous Runs API (day-1 lead) + Historical Forecast API (BLH)",
  "weather_eval_type": "archived_forecast",
  "predicted_risk": {
    "type": "predicted_risk_not_official",
    "is_official": false,
    "predicted_stage": 3,
    "predicted_stage_name": "Stage III - Severe",
    "stages_in_interval": [
      2,
      3,
      4
    ],
    "watch_stages": [
      4
    ],
    "headline": "GRAP Stage III risk, Stage IV watch.",
    "lead_time": {
      "horizon_days": 1,
      "issue_date": "2025-12-13",
      "target_date": "2025-12-14",
      "text": "tomorrow (2025-12-14), issued 2025-12-13 18:00 IST, ~1 day lead (daily resolution)"
    },
    "wording": "Predicted threshold risk only. If such levels occur, they may lead authorities to consider GRAP measures; official decisions are published by CAQM.",
    "source_url": "https://caqm.nic.in/",
    "policy_verified_by_human": false
  },
  "official_status": {
    "status": "not_verified",
    "stage": null,
    "order_url": null,
    "order_date": null,
    "note": "No official CAQM order has been entered. Check https://caqm.nic.in/ for the current GRAP stage."
  },
  "ladder": [
    {
      "stage": 0,
      "name": "Below Stage I",
      "aqi_min": 0,
      "aqi_max": 200,
      "summary": "No GRAP stage applies at these AQI levels; routine pollution-control measures continue."
    },
    {
      "stage": 1,
      "name": "Stage I - Poor",
      "aqi_min": 201,
      "aqi_max": 300,
      "summary": "Measures may include: dust-mitigation enforcement at construction and demolition sites, a ban on open burning of waste, strict PUC (pollution-under-control) checks on vehicles, mechanised road sweeping and water sprinkling, and curbs on coal and firewood use in eateries."
    },
    {
      "stage": 2,
      "name": "Stage II - Very Poor",
      "aqi_min": 301,
      "aqi_max": 400,
      "summary": "Stage I measures continue and may be intensified: regulated operation of diesel generator sets, higher parking fees to discourage private vehicles, more public transport services, daily water sprinkling and dust suppression at hotspots."
    },
    "... 2 more"
  ],
  "lead_time": {
    "horizon_days": 1,
    "issue_date": "2025-12-13",
    "target_date": "2025-12-14",
    "text": "tomorrow (2025-12-14), issued 2025-12-13 18:00 IST, ~1 day lead (daily resolution)"
  },
  "policy_text": {
    "stage": 3,
    "name": "Stage III - Severe",
    "aqi_min": 401,
    "aqi_max": 450,
    "summary": "Earlier measures continue; authorities may consider restricting non-essential construction and demolition, restricting older (BS-III petrol / BS-IV diesel) light vehicles, closing stone crushers and mining, and shifting primary classes to hybrid mode.",
    "summary_hi": "पिछले उपाय जारी रहते हैं; अधिकारी गैर-आवश्यक निर्माण कार्यों पर रोक, पुराने (BS-III पेट्रोल / BS-IV डीज़ल) हल्के वाहनों पर प्रतिबंध, स्टोन क्रशर व खनन बंद करने, और प्राथमिक कक्षाओं को हाइब्रिड मोड में करने पर विचार कर सकते हैं।"
  },
  "aqi_forecast": {
    "point": 408.0,
    "lower": 352.2,
    "upper": 463.7,
    "confidence": "Medium",
    "unit": "AQI",
    "category": "Severe",
    "category_hi": "गंभीर",
    "color": "#C00000",
    "range": [
      401,
      500
    ],
    "exceedance_probability": {
      "201": 1.0,
      "301": 0.998,
      "401": 0.596,
      "451": 0.1
    }
  },
  "source_url": "https://caqm.nic.in/",
  "policy_verified_by_human": false,
  "disclaimer": "SaansPlan shows PREDICTED threshold risk only. GRAP stages are invoked by the CAQM sub-committee through official orders. Predicted risk is never official activation."
}
```

## `POST /api/alerts/check`

Threshold alert: WARNING / WATCH / NO_CROSSING.

```bash
curl -s -X POST "http://localhost:8000/api/alerts/check" -H 'Content-Type: application/json' -d '{"metric": "aqi", "threshold": 301, "issue_date": "2025-12-13"}'
```

Response `200`:

```json
{
  "mode": "historical_replay",
  "issue_time": "2025-12-13T18:00:00+05:30",
  "target_date": "2025-12-14",
  "last_observation_time": "2025-12-13T16:00:00+05:30",
  "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
  "model_version": "saansplan-engine-1.0.0",
  "weather_source": "Open-Meteo Previous Runs API (day-1 lead) + Historical Forecast API (BLH)",
  "weather_eval_type": "archived_forecast",
  "metric": "aqi",
  "threshold": 301.0,
  "unit": "AQI",
  "status": "WARNING",
  "reason": "The whole 90% interval (352-464 AQI) is at or above 301.",
  "point": 408.0,
  "lower": 352.2,
  "upper": 463.7,
  "warnings": [],
  "is_official": false,
  "actual": 461.0,
  "actual_crossed": true
}
```

## `POST /api/alerts/check`

PM2.5 threshold in µg/m³ (kept separate from AQI).

```bash
curl -s -X POST "http://localhost:8000/api/alerts/check" -H 'Content-Type: application/json' -d '{"metric": "pm25", "threshold": 120}'
```

Response `200`:

```json
{
  "mode": "live_model",
  "issue_time": "2026-12-01T18:00:00+05:30",
  "target_date": "2026-12-02",
  "last_observation_time": "2026-11-29T16:00:00+05:30",
  "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
  "model_version": "saansplan-engine-1.0.0",
  "weather_source": "Open-Meteo Forecast API (live forecast)",
  "weather_eval_type": "live_forecast",
  "metric": "pm25",
  "threshold": 120.0,
  "unit": "µg/m³",
  "status": "WARNING",
  "reason": "The whole 90% interval (158-308 µg/m³) is at or above 120.",
  "point": 232.8,
  "lower": 157.5,
  "upper": 308.1,
  "warnings": [
    "Live forecast uses observations up to 2026-11-29 (latest available), i.e. a 3-day lead model."
  ],
  "is_official": false
}
```

## `GET /api/exposure`

Best / alternative 1-3 h window in the next 24 h (CAMS hourly; never 'safe').

```bash
curl -s "http://localhost:8000/api/exposure?duration=2"
```

Response `200`:

```json
{
  "mode": "external_cams",
  "location": "delhi",
  "fetched_at": "2026-12-01T01:48:14",
  "duration_hours": 2,
  "hours_considered": 24,
  "source": "CAMS hourly PM2.5 forecast via Open-Meteo Air Quality API (external model, not SaansPlan)",
  "disclaimer": "Windows are relatively lower-pollution periods, not 'safe' periods.",
  "best": {
    "start": "2026-12-01T14:00:00+05:30",
    "end": "2026-12-01T16:00:00+05:30",
    "mean_pm25": 63.2,
    "unit": "µg/m³",
    "note": "relatively lower; air still polluted"
  },
  "alternative": {
    "start": "2026-12-01T12:00:00+05:30",
    "end": "2026-12-01T14:00:00+05:30",
    "mean_pm25": 73.2,
    "unit": "µg/m³",
    "note": "relatively lower; air still polluted"
  },
  "hourly": [
    {
      "time": "2026-12-01T02:00:00+05:30",
      "pm25": 171.4
    },
    {
      "time": "2026-12-01T03:00:00+05:30",
      "pm25": 163.4
    },
    {
      "time": "2026-12-01T04:00:00+05:30",
      "pm25": 158.3
    },
    "... 21 more"
  ]
}
```

## `GET /api/explain`

SHAP drivers for AQI and PM2.5 + template sentences (not source attribution).

```bash
curl -s "http://localhost:8000/api/explain?issue_date=2025-12-13"
```

Response `200`:

```json
{
  "mode": "historical_replay",
  "issue_time": "2025-12-13T18:00:00+05:30",
  "target_date": "2025-12-14",
  "last_observation_time": "2025-12-13T16:00:00+05:30",
  "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
  "model_version": "saansplan-engine-1.0.0",
  "weather_source": "Open-Meteo Previous Runs API (day-1 lead) + Historical Forecast API (BLH)",
  "weather_eval_type": "archived_forecast",
  "aqi": {
    "available": true,
    "target": "aqi",
    "unit": "AQI",
    "top": [
      {
        "feature": "aqi_lag0",
        "label": "Lower latest observed AQI",
        "value": 431.0,
        "contribution": -47.0,
        "direction": "down"
      },
      {
        "feature": "wx_night_blh_mean",
        "label": "Shallow night-time layer",
        "value": 56.25,
        "contribution": 15.7,
        "direction": "up"
      },
      {
        "feature": "pm25_change",
        "label": "PM2.5 rising",
        "value": 59.6,
        "contribution": -10.5,
        "direction": "down"
      },
      "... 3 more"
    ],
    "sentences": [
      "The forecast is pushed up mainly by: shallow night-time layer and wxp_rain_sum.",
      "Pulling it down: lower latest observed AQI and PM2.5 rising.",
      "Drivers explain the model's forecast (SHAP); they are not source attribution."
    ],
    "method": "SHAP TreeExplainer",
    "note": "Contributions converted from log-change space to approximate AQI units.",
    "disclaimer": "Drivers explain the model's forecast (SHAP); they are not source attribution."
  },
  "pm25": {
    "available": true,
    "target": "pm25",
    "unit": "µg/m³",
    "top": [
      {
        "feature": "pm25_lag1",
        "label": "Lower PM2.5 1 day(s) ago",
        "value": 227.4,
        "contribution": -56.9,
        "direction": "down"
      },
      {
        "feature": "aqi_change",
        "label": "AQI rising today",
        "value": 82.0,
        "contribution": 36.8,
        "direction": "up"
      },
      {
        "feature": "pm25_change",
        "label": "PM2.5 rising",
        "value": 59.6,
        "contribution": -17.5,
        "direction": "down"
      },
      "... 3 more"
    ],
    "sentences": [
      "The forecast is pushed up mainly by: AQI rising today and shallow night-time layer.",
      "Pulling it down: lower PM2.5 1 day(s) ago and PM2.5 rising.",
      "Drivers explain the model's forecast (SHAP); they are not source attribution."
    ],
    "method": "SHAP TreeExplainer",
    "note": "Contributions converted from log-change space to approximate µg/m³ units.",
    "disclaimer": "Drivers explain the model's forecast (SHAP); they are not source attribution."
  }
}
```

## `POST /api/agents/briefing`

Verdict-first briefing (citizen|authority, en|hi).

```bash
curl -s -X POST "http://localhost:8000/api/agents/briefing" -H 'Content-Type: application/json' -d '{"style": "citizen", "language": "en", "issue_date": "2025-12-13"}'
```

Response `200`:

```json
{
  "agent": "briefing",
  "generated_by": "gemini",
  "style": "citizen",
  "language": "en",
  "lines": [
    "Target date 2025-12-14 (Historical Replay): Severe likely (AQI 408, range 352-464).",
    "Predicted GRAP Stage III risk, Stage IV watch; this is a predicted risk, not official (caqm.nic.in).",
    "Why: shallow night-time layer and low air clearing power.",
    "... 2 more"
  ],
  "text": "Target date 2025-12-14 (Historical Replay): Severe likely (AQI 408, range 352-464).\nPredicted GRAP Stage III risk, Stage IV watch; this is a predicted risk, not official (caqm.nic.in).\nWhy: shallow night-time layer and low air clearing power.\nActions: avoid outdoor exertion, keep windows closed duri...",
  "tools_used": [
    "get_forecast",
    "get_health_advice"
  ],
  "sources": [
    {
      "name": "SaansPlan model historical_replay",
      "detail": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)"
    },
    {
      "name": "CAQM GRAP",
      "url": "https://caqm.nic.in/"
    },
    {
      "name": "CPCB National AQI",
      "url": "https://cpcb.nic.in/national-air-quality-index/"
    },
    "... 1 more"
  ],
  "mode": "historical_replay",
  "issue_time": "2025-12-13T18:00:00+05:30",
  "target_date": "2025-12-14",
  "last_observation_time": "2025-12-13T16:00:00+05:30",
  "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
  "model_version": "saansplan-engine-1.0.0",
  "weather_source": "Open-Meteo Previous Runs API (day-1 lead) + Historical Forecast API (BLH)",
  "weather_eval_type": "archived_forecast",
  "model": "gemini-3.5-flash-lite"
}
```

## `POST /api/agents/briefing`

Hindi authority briefing (live/default).

```bash
curl -s -X POST "http://localhost:8000/api/agents/briefing" -H 'Content-Type: application/json' -d '{"style": "authority", "language": "hi"}'
```

Response `200`:

```json
{
  "agent": "briefing",
  "generated_by": "gemini",
  "style": "authority",
  "language": "hi",
  "lines": [
    "कल (2026-12-02): बहुत खराब संभावना (AQI 353, रेंज 274-433)।",
    "यह पूर्वानुमानित GRAP जोखिम है (Stage II), आधिकारिक नहीं; यह caqm.nic.in के अनुसार उपायों पर विचार करने के लिए प्रेरित कर सकता है (Stage III/IV वॉच)।",
    "कारण: उथली रात की परत (Shallow night-time layer) और अन्य मॉडल ड्राइवर।",
    "... 1 more"
  ],
  "text": "कल (2026-12-02): बहुत खराब संभावना (AQI 353, रेंज 274-433)।\nयह पूर्वानुमानित GRAP जोखिम है (Stage II), आधिकारिक नहीं; यह caqm.nic.in के अनुसार उपायों पर विचार करने के लिए प्रेरित कर सकता है (Stage III/IV वॉच)।\nकारण: उथली रात की परत (Shallow night-time layer) और अन्य मॉडल ड्राइवर।\nस्वास्थ्य सलाह: आधि...",
  "tools_used": [
    "get_forecast",
    "get_health_advice"
  ],
  "sources": [
    {
      "name": "SaansPlan model live_model",
      "detail": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)"
    },
    {
      "name": "CAQM GRAP",
      "url": "https://caqm.nic.in/"
    },
    {
      "name": "CPCB National AQI",
      "url": "https://cpcb.nic.in/national-air-quality-index/"
    },
    "... 1 more"
  ],
  "mode": "live_model",
  "issue_time": "2026-12-01T18:00:00+05:30",
  "target_date": "2026-12-02",
  "last_observation_time": "2026-11-29T16:00:00+05:30",
  "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
  "model_version": "saansplan-engine-1.0.0",
  "weather_source": "Open-Meteo Forecast API (live forecast)",
  "weather_eval_type": "live_forecast",
  "model": "gemini-3.5-flash-lite"
}
```

## `POST /api/agents/policy`

GRAP Q&A from grap_policy.json only, with source link.

```bash
curl -s -X POST "http://localhost:8000/api/agents/policy" -H 'Content-Type: application/json' -d '{"question": "What measures apply at GRAP Stage III?", "language": "en"}'
```

Response `200`:

```json
{
  "agent": "policy",
  "generated_by": "gemini",
  "mode": "policy_text",
  "question": "What measures apply at GRAP Stage III?",
  "language": "en",
  "stages_referenced": [
    3
  ],
  "source_url": "https://caqm.nic.in/",
  "policy_verified_by_human": false,
  "sources": [
    {
      "name": "CAQM GRAP",
      "url": "https://caqm.nic.in/"
    }
  ],
  "answer": "At GRAP Stage III (Severe, AQI 401–450), earlier measures continue, and authorities may consider restricting non-essential construction and demolition, restricting older (BS-III petrol / BS-IV diesel) light vehicles, closing stone crushers and mining, and shifting primary classes to hybrid mode. \n\nS...",
  "tools_used": [
    "get_grap_policy"
  ],
  "model": "gemini-3.5-flash-lite"
}
```

## `POST /api/agents/advisor`

Health & routine advisor.

```bash
curl -s -X POST "http://localhost:8000/api/agents/advisor" -H 'Content-Type: application/json' -d '{"persona": "student", "language": "en", "issue_date": "2025-12-13", "routine": [{"label": "Morning assembly", "time": "08:00"}, {"label": "Evening cricket", "time": "17:30"}]}'
```

Response `200`:

```json
{
  "agent": "advisor",
  "generated_by": "gemini",
  "persona": "student",
  "language": "en",
  "verdict": "2025-12-14: Severe expected (AQI 408, range 352–464).",
  "day_plan": [
    {
      "time": "08:00",
      "label": "Morning assembly",
      "advice": "Move assembly and sports indoors. CAMS PM2.5 around this hour ≈ 252 µg/m³ (higher than the day's median; external model)."
    },
    {
      "time": "17:30",
      "label": "Evening cricket",
      "advice": "Move assembly and sports indoors. CAMS PM2.5 around this hour ≈ 216 µg/m³ (relatively lower than the day's median; external model). Relatively lower; air still polluted."
    }
  ],
  "health_notes": [
    "May cause respiratory effects even on healthy people, and serious health impacts on people with lung or heart disease. Health impacts may be experienced even during light physical activity.",
    "Move assembly and sports indoors.",
    "Keep classroom windows closed during peak hours.",
    "... 1 more"
  ],
  "see_doctor_if": "See a doctor or call 112 if you have breathlessness, chest pain or dizziness.",
  "hourly_source": "CAMS hourly PM2.5 via Open-Meteo (external model, not SaansPlan)",
  "sources": [
    {
      "name": "SaansPlan forecast",
      "detail": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)"
    },
    {
      "name": "CPCB AQI health statements",
      "url": "https://cpcb.nic.in/national-air-quality-index/"
    },
    {
      "name": "CAMS via Open-Meteo",
      "url": "https://open-meteo.com/en/docs/air-quality-api"
    }
  ],
  "tools_used": [
    "get_forecast",
    "get_health_advice",
    "cams_hourly_for_routine"
  ],
  "mode": "historical_replay",
  "issue_time": "2025-12-13T18:00:00+05:30",
  "target_date": "2025-12-14",
  "last_observation_time": "2025-12-13T16:00:00+05:30",
  "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
  "model_version": "saansplan-engine-1.0.0",
  "weather_source": "Open-Meteo Previous Runs API (day-1 lead) + Historical Forecast API (BLH)",
  "weather_eval_type": "archived_forecast",
  "model": "gemini-3.5-flash-lite"
}
```

## `POST /api/agents/chat`

Chat orchestrator (Gemini tool-calling; rule-based fallback).

```bash
curl -s -X POST "http://localhost:8000/api/agents/chat" -H 'Content-Type: application/json' -d '{"message": "Why is tomorrow so bad and could Stage III come?", "language": "en", "history": [], "issue_date": "2025-12-13"}'
```

Response `200`:

```json
{
  "agent": "chat",
  "generated_by": "gemini",
  "answer": "For the target date 2025-12-14, the model's forecast is pushed up mainly by a shallow night-time layer and wxp_rain_sum, alongside poor air-clearing power. The predicted GRAP risk indicates Stage III - Severe, which may lead authorities to consider GRAP measures; please check official decisions at h...",
  "language": "en",
  "tools_used": [
    "get_forecast",
    "get_drivers",
    "get_grap_risk",
    "... 1 more"
  ],
  "sources": [
    {
      "name": "SaansPlan model historical_replay",
      "detail": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)"
    },
    {
      "name": "CAQM GRAP",
      "url": "https://caqm.nic.in/"
    },
    {
      "name": "CPCB National AQI",
      "url": "https://cpcb.nic.in/national-air-quality-index/"
    },
    "... 1 more"
  ],
  "mode": "historical_replay",
  "issue_time": "2025-12-13T18:00:00+05:30",
  "target_date": "2025-12-14",
  "last_observation_time": "2025-12-13T16:00:00+05:30",
  "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
  "model_version": "saansplan-engine-1.0.0",
  "weather_source": "Open-Meteo Previous Runs API (day-1 lead) + Historical Forecast API (BLH)",
  "weather_eval_type": "archived_forecast",
  "model": "gemini-3.5-flash-lite"
}
```

## `GET /api/news`

News agent (Google News RSS, 30-min cache).

```bash
curl -s "http://localhost:8000/api/news?language=en"
```

Response `200`:

```json
{
  "mode": "external_news",
  "language": "en",
  "items": [
    {
      "title": "Delhi AQI remains 'poor' at 286 as winter chill intensifies, temp dips to 12 deg C",
      "summary": [
        "Delhi AQI remains 'poor' at 286 as winter chill intensifies, temp dips to 12 deg C",
        "Source: NewsDrum"
      ],
      "source": "NewsDrum",
      "published": "Mon, 30 Nov 2026 06:57:20 GMT",
      "link": "https://news.google.com/rss/articles/CBMivgFBVV95cUxNS21UaWswZ3hMc0lkbVp3ZWxZN3cxUm1hRTllZURfaHJaaUpwRlRZcDBOdnlFc1BBVE1JcEJHaGZXZGU2SU9yYmJGbF90a1piazVLeDlvY2lQUXJBaVlPV2JiRDFWYnhPWTRiekhIMnB1M3JPZHBaYWJDRklGRUJLcDEwV2tZT3Fvb0FQeXVuRmlTUHN4Sm9ZY0tIVzc1QjRsMzR4c1haU0NfSlVOWGRIZVdlSkhNd0tDOExxUzdn0gG...",
      "query": "GRAP Delhi CAQM"
    },
    {
      "title": "Delhi AQI at 286 as weak winds keep pollutants trapped over the capital",
      "summary": [
        "Delhi AQI at 286 as weak winds keep pollutants trapped over the capital",
        "Source: Business Standard"
      ],
      "source": "Business Standard",
      "published": "Mon, 30 Nov 2026 02:35:06 GMT",
      "link": "https://news.google.com/rss/articles/CBMi0gFBVV95cUxORVpWclZfZ2RYWXpSUGI5Y3pIVVRHd2dxUUx5ZXFuckMxazdQVUpmalVXSnc1V2hWSUs0Z09Oc1ZPeUs3ai1kOGxsVTF1eGppSlowR3FOcG9fVVV4R1hsUkxqRXRhR0ZMOE1kUXNnaVl3bE1Kd1JFTEhUcElMWG5mbFZuWFBFREQtMzVsVXFmX0o3Rlg4NU5jbGViT3R4eUppSGNVcXJBbGstNFpub0xYY3Z5M2VOYkZQeDFaWnA2bXI...",
      "query": "Delhi AQI"
    },
    {
      "title": "Delhi’s air quality deteriorates to ‘very poor’ as AQI rises to 311",
      "summary": [
        "Delhi’s air quality deteriorates to ‘very poor’ as AQI rises to 311",
        "Source: The Hindu"
      ],
      "source": "The Hindu",
      "published": "Sun, 29 Nov 2026 15:06:50 GMT",
      "link": "https://news.google.com/rss/articles/CBMixgFBVV95cUxNSmt4YmlVOVozaGUxSy0xLXhRTklTem53OTZPXzRieVRpN25LYXJtQ0EyczFBSlBSRnJ6eTBUQl9YQWRUcUcxSExkdzhTcUk4Z3hnZlI4VU5kMVNVcTJiaWhrVmFIejhvNDlrdmJQaTNKR3g2ekhiUXcyN3ZfdGVUMUtVMENuVXlBOHEzRUVaN0RGbldfOHpKTFRXWHRMT1NHOWVEc01XbTNzMXd1TnZGbjhlQ2ViMmItMFVIcTVKOFV...",
      "query": "Delhi AQI"
    },
    "... 5 more"
  ],
  "generated_by": "fallback",
  "method": "Summaries built from RSS title and description only.",
  "source": "Google News RSS",
  "fetched_at": "2026-12-01T02:03:45"
}
```

## `GET /api/nearest`

Nearest supported location + distance.

```bash
curl -s "http://localhost:8000/api/nearest?lat=28.63&lon=77.24"
```

Response `200`:

```json
{
  "mode": "static",
  "query": {
    "lat": 28.63,
    "lon": 77.24
  },
  "nearest": {
    "id": "ito",
    "name": "ITO, Delhi - CPCB",
    "type": "station",
    "has_model": false,
    "distance_km": 0.18
  },
  "nearest_with_model": {
    "id": "delhi",
    "name": "Delhi (city)",
    "type": "city",
    "has_model": true,
    "distance_km": 3.52
  },
  "all": [
    {
      "id": "ito",
      "name": "ITO, Delhi - CPCB",
      "type": "station",
      "has_model": false,
      "distance_km": 0.18
    },
    {
      "id": "delhi",
      "name": "Delhi (city)",
      "type": "city",
      "has_model": true,
      "distance_km": 3.52
    },
    {
      "id": "ihbas",
      "name": "IHBAS, Dilshad Garden, Delhi - CPCB",
      "type": "station",
      "has_model": false,
      "distance_km": 8.34
    },
    "... 2 more"
  ]
}
```

## `GET /api/forecast`

Error example: {error, detail} with HTTP 422.

```bash
curl -s "http://localhost:8000/api/forecast?issue_date=2019-01-01"
```

Response `422`:

```json
{
  "error": "forecast_error",
  "detail": "issue_date 2019-01-01 is not a valid replay date (test period 2025-03-11 to 2026-11-28; see /api/replay/dates). Training-period dates are excluded because they would be in-sample."
}
```
