# SaansPlan — Know your air. Plan your day.

**Predict. Verify. Explain. Protect.**

SaansPlan is the Next.js 16 + React 19 + TypeScript + Tailwind CSS 4 + MapLibre GL + Recharts frontend for Delhi NCR air-pollution and weather forecasting (NEXTGEN AI Hackathon 2026 — MoES problem statement).

## Pages & Features

1. **Overview (`/`)**: Verdict-first summary (tomorrow `p50` + `p90` "possible" category, `p10–p90` range bar, confidence level, "Why?" link), "Your day" routine cards, Today vs Tomorrow comparison, 4 weather chips, Air-Clearing Power tonight chip, data-freshness pill, "Was this right?" local feedback, and latest news.
2. **Intelligence Map (`/map`)**: Preserves the existing MapLibre GL pollution zones, raster surface, station markers, and offline SVG fallback, extended with **Wind** (arrows rotated `direction + 180°`, sized by speed), **Temperature** (°C blue→red scale), **Rainfall** (mm), and **Air-Clearing Power** layers + hour slider without remounting MapLibre.
3. **Weather & Air (`/weather`)**: 8 weather metric cards, 24h/48h synchronized Recharts timeline (IST), **Air-Clearing Power** gauge + hourly strip + educational ventilation calculator, cautious driver cards, and two-panel PM2.5 vs Wind & Rain chart.
4. **Forecast & Why (`/forecast`)**: Forecast range comparison (today, CAMS, persistence), AI Explainer (`/api/explain`), up/down driver bars, and "How the forecast works" explainer.
5. **My Routine (`/routine`)**: Persona selector, editable daily schedule, Advisor agent (`/api/advice`), "See a doctor if…" with `112` emergency number, and fixed CPCB public-health disclaimer.
6. **Alerts (`/alerts`)**: PM2.5 µg/m³ or PM2.5 AQI sub-index threshold (`>=`) check via `/api/threshold` (or local fallback), crossing-time chart, browser Notification permission, 15-minute in-app check, and evening reminder while tab is open.
7. **Trust & Performance (`/trust`)**: Model scorecard (SaansPlan vs Persistence vs Raw CAMS vs 7-day average), Severe-day catcher (121 / 251 µg/m³), Actual vs Predicted + **Residual Error bar chart**, MAE by month, range coverage, "Does weather help?" ablation card, and top 10 feature importance when a model evaluation is available.
8. **News (`/news`)** displays English or Hindi RSS headlines with publishers, publication times and article links.
9. **Ask SaansPlan**: Floating chat drawer on every page (`/api/chat`, last 10 messages in memory, tools-used chips, and honest offline fallback).

## Running Locally

```bash
npm install
npm run dev
```

Build & test:

```bash
npm run build
npm test
```

## Environment Variables

`npm run dev` and `npm start` start the Python model service on a private loopback port alongside Next.js. The launcher uses `aimodel/.venv`. On a fresh checkout, create that environment with Python 3.12 and install `aimodel/requirements.txt`. The trained bundles and processed inputs must be present. On macOS LightGBM requires libomp.

For a separately hosted FastAPI engine, set the server-side variable `SAANSPLAN_ENGINE_URL` to its base URL. Set `SAANSPLAN_PYTHON` to select a different Python interpreter. The forecast page displays city-level AQI and PM2.5, target date, 90% conformal intervals and the engine’s mode. Historical replays are dated and excluded from current threshold alerts. The Trust page uses the engine’s held-out evaluation. Locality conditions and news continue to use their independent public feeds.

The public feeds work without credentials. The optional `NEXT_PUBLIC_API_URL` remains available for the legacy locality API contract. An optional `NEXT_PUBLIC_FORECAST_URL` overrides the forecast JSON endpoint.

## Current data

The Next.js runtime serves weather and regional PM2.5 estimates through `/api/conditions` for Delhi city and the four CPCB station sites in `aimodel/config/locations.json`. The shared IST calendar selects the reporting hour. The processed CPCB station archive supplies historical hourly observations for 2024–25. Open-Meteo supplies live hourly weather and CAMS supplies gridded air estimates. The engine supplies dated citywide daily predictions. The 24-hour PM2.5 mean requires 24 available values. SaansPlan predictions and scores appear when the configured model supplies them.

The active tab checks conditions every ten minutes and Google News RSS every five minutes. The interface displays dates and times in Asia/Kolkata. A feed outage leaves the affected values unavailable and other feeds continue independently. Bundled sample data is used by tests.

## Air-Clearing Power Method & Thresholds

Ventilation coefficient = `boundary_layer_height_m * (wind_speed_kmh / 3.6)` (m²/s).
Thresholds are configured in `config/ventilation.json`:
- **Poor**: `< 2000` m²/s
- **Fair**: `2000–6000` m²/s
- **Good**: `> 6000` m²/s

*Approximate, configurable indicator, not an official health category.*

## Alert Semantics & Limitations

- Thresholds use `>=` comparison: **Likely** (`p50 >= threshold`), **Possible** (`p90 >= threshold`), **Unlikely**, **Unavailable**.
- Local threshold alerts are not official GRAP activations.
- Browser notifications require the tab to remain open (no push server).
- Location discovery uses browser geolocation only on user tap, with city-level IP fallback (`https://ipapi.co/json/`) and manual searchable locality picker.

## AI Tools Used

- **Antigravity IDE** with **Gemini** (for frontend architecture, TypeScript/Zod schemas, Recharts visualizations, MapLibre weather layers, i18n, and unit tests).
