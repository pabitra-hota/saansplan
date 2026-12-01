# SaansPlan AI Engine

**Know your air. Plan your day.** Predict. Verify. Explain. Protect.
*Existing tools forecast a number. SaansPlan forecasts the decision.*

This is the standalone Python backend for SaansPlan (NEXTGEN AI Hackathon 2026, "Air Pollution and Weather Forecasting, Delhi NCR (MoES)"). It covers data cleaning, weather integration, next-day AQI and PM2.5 forecasting with calibrated intervals, honest evaluation against baselines, GRAP decision intelligence, threshold alerts, SHAP explanations, and Gemini agents with rule-based fallbacks. It is served over a JSON HTTP API and also writes offline JSON exports. There is no UI; FastAPI's `/docs` page is the test console.

## Run it

### Windows PowerShell
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
copy .env.example .env        # add GEMINI_API_KEY
python scripts/run_all.py     # inspect -> build -> weather -> train -> evaluate -> export
uvicorn saansplan.api.main:app --reload --port 8000   # docs at http://localhost:8000/docs
pytest -q
```

### macOS / Linux
```bash
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt     # macOS: LightGBM needs `brew install libomp`
cp .env.example .env                 # add GEMINI_API_KEY
python scripts/run_all.py
uvicorn saansplan.api.main:app --reload --port 8000
pytest -q
```

`run_all.py` is resumable: it skips steps whose outputs exist. Use `--force` to redo everything, or `--from-step train` to redo from one step. A full forced run takes about 90 s, plus first-time weather downloads.

Optional live-data drop-in: put `data/incoming/latest.csv` (`date,aqi,pm25`) in place, and newer rows override/extend the city series for `live_model`.

## What it does

| Layer | Module | Notes |
|---|---|---|
| Data | `saansplan/data/` | Format sniffing, CPCB 15-min → hourly (≥75%) → daily (≥18 h), city daily with explicit gaps, 2017–23 matrix parser |
| Weather | `saansplan/weather/openmeteo.py` | ERA5 (training), Previous Runs day-1 + Historical Forecast BLH (archived forecasts), live Forecast API, CAMS; CSV cache, timeout and one retry |
| Features | `saansplan/features/build.py` | One module for training and inference. AQI lags 0/1/2/6/13, PM2.5 lags 1/2/3/7/14, rolling 3/7/14, calendar sin/cos, Diwali window, target-day weather, night-before wind/BLH, Air-Clearing Power. Leakage assertion |
| Models | `saansplan/models/` | LightGBM (main) vs persistence, 7-day mean, Random Forest, raw CAMS; horizons 1–3; joblib bundles |
| Uncertainty | `saansplan/forecast/uncertainty.py` | 90% split-conformal (season-Mondrian) + High/Medium/Low confidence |
| Modes | `saansplan/forecast/predict.py`, `modes.py` | `live_model`, `historical_replay` (default demo), `external_cams`, always labelled |
| Decisions | `saansplan/decision/` | AQI categories + colours, PM2.5 sub-index, GRAP predicted risk (never official), official status (manual), WARNING/WATCH/NO_CROSSING alerts, exposure windows, ventilation |
| Explain | `saansplan/explain/shap_explain.py` | SHAP top-6 drivers with plain labels (not source attribution) |
| Agents | `saansplan/agents/` | Briefing, policy, health & routine advisor, chat orchestrator, news; Gemini function calling + number grounding + fallbacks; English and Hindi |
| API | `saansplan/api/` | FastAPI + Pydantic; see [API.md](API.md) |

## Data used
- **City (target series)**: `delhi-daily-aqi.csv` (CPCB bulletin AQI, 2015-05-01 → 2026-11-29) and `delhi-PM2.5-daily.csv` (2015-01-01 → 2026-11-30).
- **Stations 2024–25** (15-min, UTC → IST): DTU (site_118), IHBAS (site_114), ITO (site_117), Sirifort (site_119). Used for history and the map.
- **Stations 2017–23**: DTU, IHBAS, Sirifort hourly matrices. These are hourly AQI (unit unverified), stored separately and not merged.
- **`ipo2017-2023.csv` is byte-identical to `ihbas2017-2023.csv`**, so it is excluded (not ITO). See [DECISIONS.md](DECISIONS.md).

## Scorecard v2 (real numbers from `outputs/benchmark.json` and `outputs/evaluation.json`)

### Against Delhi's official forecast system (AQEWS, IITM/MoES), on the same winters
Walk-forward: retrained before each winter (Oct 1 → end Feb), 1-day lead, issued 18:00 IST. Every model choice was made on winters 2019-20 → 2022-23; the winters below were **locked** and scored once. AQEWS numbers come from CEEW's evaluation ([Oct 2025 brief](https://www.ceew.in/sites/default/files/ceew-how-well-can-delhi-predict-air-quality.pdf)). This comparison is indicative: AQEWS's exact lead time is not documented, and its false alarms are not published.

| Winter | Event | AQEWS caught | SaansPlan v2 caught | SaansPlan v2 false alarms |
|---|---|---|---|---|
| 2023-24 | AQI > 300 | 83 / 92 | **88 / 92** | 6 |
| 2023-24 | AQI > 400 (severe) | 1 / 15 | **12 / 15** | 20 |
| 2024-25 | AQI > 300 | 54 / 58 (93%) | 59 / 67 (88%)* | 5 |
| 2024-25 | AQI > 400 (severe) | 5 / 14 | 5 / 14 (tie) | 5 |
| 2025-26 | AQI > 400 (severe) | not evaluated | 7 / 10 | 7 |

\*Our 2024-25 count of AQI>300 days is 67 vs CEEW's 58, so their window that winter was shorter. Our 2023-24 counts match theirs exactly (92 and 15).

PM2.5 bias over winters: **−10% to +6%**, against AQEWS's reported ~−30–35% underprediction.

### Daily error (MAE, AQI) on the locked winters

| Winter | Persistence | SaansPlan v1 | **SaansPlan v2** | v2 with archived day-1 forecast weather |
|---|---|---|---|---|
| 2023-24 | 32.5 | 37.0 | **29.5** | (only 16 days of archive) |
| 2024-25 | 37.8 | 35.3 | **31.9** | 32.4 |
| 2025-26 | 35.1 | 31.9 | **28.2** | 27.8 |

### Static held-out test (issue dates 2025-03-11 → 2026-11-28, all seasons, next day)

| Model | AQI MAE | AQI RMSE | Skill vs persistence | PM2.5 MAE | 90% interval coverage / width (AQI) |
|---|---|---|---|---|---|
| **SaansPlan v2** | **21.8** | 30.1 | **0.218** | **16.6** | 88.1% / 90 |
| SaansPlan v1 | 23.6 | 32.4 | 0.152 | 17.3 | 96.3% / 135 |
| Persistence | 27.9 | 38.8 | 0 | 23.7 | – |
| Raw CAMS | 60.5 | 80.1 | −1.17 | 37.4 | – |

### What changed in v2
- **More Delhi data:** shortwave radiation, wind gusts, vapour-pressure deficit, plus 18 stagnation/fog/inversion features (calm hours, morning max humidity, minimum mixing height, evening wind, NW-wind share, the previous day's weather).
- **Model:** LightGBM + Random Forest 50/50 blend; conformal calibration on the most recent 25% of history.
- **Severe-day probabilities:** P(AQI ≥ 201/301/401/451) for each GRAP band. WATCH cut-offs (0.44 / 0.18 / 0.03) were tuned to catch severe days, as chosen.
- **Two models:** replay uses a model trained before the test period (honest replays); live uses a model retrained on all data to date.

### Honest limitations
- The severe-day target (≥ 75% caught) was met in 2023-24 (80%) but **not** in 2024-25 (36%) or 2025-26 (70%).
- Catching severe days costs false alarms: about 5–20 per winter for AQI>400.
- Winter interval coverage is 82–88%, below the 90% target.
- Delhi-only data: no stubble-fire counts (excluded by request), which limits Oct–Nov skill.

## Connecting a frontend
- **Base URL**: `http://localhost:8000` (set the frontend env, e.g. `NEXT_PUBLIC_API_BASE=http://localhost:8000`).
- **CORS**: `http://localhost:3000` is always allowed. Add another origin with `FRONTEND_ORIGIN=https://your-app.example` in `.env`.
- **Key endpoints**: `GET /api/forecast`, `GET /api/forecast?issue_date=YYYY-MM-DD`, `GET /api/replay/dates`, `GET /api/evaluation`, `GET /api/grap`, `POST /api/alerts/check`, `GET /api/history`, `GET /api/weather`, `POST /api/agents/briefing`, `POST /api/agents/chat`. Full examples are in [API.md](API.md).
- **Offline mode**: copy `outputs/forecast.json` (live/default), `outputs/forecast_replay_default.json`, `outputs/evaluation.json`, `outputs/replay_index.json` and `outputs/demo_agents.json`. `forecast.json` keeps `locations[].today/tomorrow` (PM2.5 or `null`) and `coordinates: [lon, lat]` for map compatibility.

## Gemini
Set `GEMINI_API_KEY` in `.env`. `GEMINI_MODEL` defaults to `gemini-3.8-flash` there. If that model is retired or overloaded, the agents fall through Flash → Flash-Lite automatically, and each response's `model` field says which one answered. Without a key, every agent returns a rule-based answer (`generated_by: "fallback"`).

## Rules the engine enforces
No fabricated data, metrics or policy status. Chronological evaluation with a leakage assertion. Every response carries `mode` and source fields. Predicted GRAP risk is never official, and closures or bans are never announced. No medical prescriptions. SHAP is described as explaining the model, not the sources. LLM numbers must be grounded in tool outputs, with a fallback.

## Human TODOs
- Verify `config/grap_policy.json` against the latest CAQM GRAP order, then set `verified_by_human`.
- Verify the CPCB health-statement wording in `config/health_advice.json`.
- Verify the station coordinates in `config/locations.json`.
- To show the official GRAP stage, enter the CAQM order (stage, URL, date) in `grap_policy.json → official_status`.

Other docs: [API.md](API.md) · [DECISIONS.md](DECISIONS.md) · [PROMPT_LOG.md](PROMPT_LOG.md)
