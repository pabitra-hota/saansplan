# PROMPT_LOG — SaansPlan AI Engine build (2026-12-01)

Honest log of each phase: what was built, commands run, real results, problems fixed.

## Phase 0: environment
- The project folder was empty at first; the user then copied the 10 CSVs into the root (no `raw/`).
- Created a `.venv` with Homebrew Python 3.12 and ran `pip install -r requirements.txt`.
- **Problem:** LightGBM failed to import (`libomp.dylib` missing). Preloading scikit-learn's bundled libomp did not work (LightGBM's rpath has no `@loader_path`). **Fix:** `brew install libomp`, run with the user's approval.

## Phase 1: inspect (`scripts/inspect_data.py`)
- Report → `outputs/data_quality_report.json`.
- **Problem:** the city AQI rows have 5 fields but a 4-name header, so pandas used the date as the index and every date parsed as NaT. **Fix:** explicit column names plus `stations_reporting`.
- **Problem:** the first parser version treated rows starting with `,` as continuations. Checking showed the previous row was complete (25 fields), so these are unlabelled days. **Fix:** drop them and count them (1 per file).
- Results: city AQI 4,203 rows with 28 missing dates and 1 blank; PM2.5 4,352 rows with 4 days under 16 h; stations 2024–25 are 15-min UTC data; legacy matrices correlate 0.90–0.93 with city AQI; **`ipo2017-2023` is MD5-identical to `ihbas2017-2023`, giving `duplicate_of_ihbas`**.

## Phase 2: clean/build (`scripts/build_datasets.py`)
- City daily 4,352 days (2015-01-01 → 2026-11-30), with explicit gaps.
- Station hourly: DTU 16,122 / IHBAS 15,497 / ITO 16,362 / Sirifort 14,421 valid PM2.5 hours. Valid days: 671 / 636 / 677 / 604.
- Legacy level check: mean ≈ 1.04 / 0.90 / 1.03 × city AQI and ≈ 2× city PM2.5, confirming hourly AQI, so the legacy data is not merged.

## Phase 3: weather (`scripts/fetch_weather.py`)
- Probed the APIs. ERA5 has BLH back to 2015. The Historical Forecast API has BLH only from ~2024-10. Previous Runs has day-1 met from 2024-01 but no BLH. CAMS starts 2022-08-04/05.
- **Problem:** the ERA5 `end_date` was out of range (it allows up to yesterday). **Fix:** cap ERA5 at today − 1.
- Cached: ERA5 104,496 h; archived forecasts 25,584 h (BLH 19,008); CAMS 37,920 h; live forecast 2026-11-29 → 2026-12-03.

## Phase 4–5: features + training (`scripts/train.py`)
- One shared feature module with a leakage assertion. Direct horizons h=1..3 (because live data is 2 days old).
- First run (L1 only): AQI h1 test MAE LightGBM 22.6 vs persistence 27.9. **Observation:** the point forecast never reaches 401 on test.
- Added the objective (L1/L2) to the **validation-only** selection. Validation picked change+L2 for AQI h1 (val 24.54 vs 24.72). On test it scored 23.6, worse than L1's 22.6. Kept anyway to avoid test leakage (see DECISIONS #16).
- Final test MAE (h1): AQI 23.6 (persistence 27.9); PM2.5 17.3 (persistence 23.7). Training time ≈ 85 s; reruns give identical numbers.

## Phase 6: evaluation (`scripts/evaluate.py`)
- **Problem:** `itertuples` row indexed with a string. **Fix:** `getattr`.
- Results are in the README scorecard. Coverage 96.3% / 98.0% (conservative). Weather benefit for AQI: 26.3 → 23.6. Archived-forecast weather costs only +0.2 MAE.

## Phase 7–9: prediction, modes, decisions, SHAP
- Live forecast works today: issue 2026-12-01 18:00, target 2026-12-02, h=3, AQI 344 [221–467], Very Poor, "GRAP Stage II risk, Stage IV watch".
- Replay default 2025-12-13 → 2025-12-14: predicted 384 [306–462], actual 461 (Severe).
- **Problem:** the driver label "lower AQI today" was wrong in live mode, where lag0 is the latest observation, not today. **Fix:** "latest observed AQI".

## Phase 10: agents
- Briefing, policy, advisor, chat and news were all exercised in fallback mode (no Gemini key in this environment, so **the Gemini path has not been exercised live**; it is covered by code paths and the grounding unit tests only).
- **Problem found by a test:** the number regex extracted "5" from "N95". **Fix:** the lookbehind now excludes digits and dots.

## Phase 11–12: API + exports
- Every endpoint was checked with TestClient, then against a real `uvicorn` server. `API.md` was generated from those real responses (`scripts/make_api_docs.py`).
- Exports: `forecast.json` (live_model), `forecast_replay_default.json`, `evaluation.json`, `replay_index.json` (628 dates), `demo_agents.json`, `data_quality_report.json`.
- `python scripts/run_all.py --force`: all 6 steps OK in 91 s. A second run without `--force` skips all 6.

## Tests
- `pytest -q` → **86 passed** (data, features/leakage, decision boundaries, conformal, alerts, windows, ventilation, grounding, agent fallbacks, API smoke tests for every endpoint). Tests run offline from the caches.

## Phase 13: Gemini live test (key added to `.env`)
- `gemini-2.5-flash` (the spec default) returns **404 "no longer available to new users"**, as do 2.5-flash-lite and 2.5-pro. The model list offers gemini-3.5 to 3.8 Flash and Flash-Lite.
- **Problem:** gemini-3.8/3.7/3.6/3.5-flash all returned **503 UNAVAILABLE (high demand)** or 504 during testing. The old single-switch logic jumped to 3.8-flash and timed out, so every agent fell back. **Fix:** `llm.py` now tries a chain (configured model → newest Flash → newest Flash-Lite → next Flash). A 404 marks a model retired for 24 h, and a 503/504/429 skips it for 5 min (circuit breaker). Responses report the `model` that actually answered. `.env` now uses `GEMINI_MODEL=gemini-3.8-flash`.
- Result: briefing (en/hi), policy, advisor and chat (en/hi) all returned `generated_by: "gemini"` via **gemini-3.5-flash-lite**, in 0.6–5.5 s. Every number passed the grounding check, chat chose 2–4 tools on its own, and no official-activation or medical claims appeared.
- **Problem:** in replay mode, chat called the replay target day "tomorrow". **Fix:** system rule 6 says replay answers must name the target date.
- Checked the Hindi briefing's "Air-Clearing Power 108 m²/s": real. The live forecast for 2026-12-02 has wind 2.3 km/h and BLH ≈ 168 m, against a December ERA5 median of ≈ 546 m²/s.
- API.md was regenerated from a live server with Gemini on. The news agent still shows `fallback`, because it builds its summaries from RSS text by design.
- `pytest -q` → 86 passed (tests force the no-key path).

## Phase 14: live run review
- Running the server and viewing live responses showed that a Gemini briefing quoted "range 301-400", which is the Very Poor **category band**, not the 90% interval (221-467). The number-grounding check passed because both numbers were in the tool data. **Fix:** the briefing now gives Gemini only `interval_90_lower/upper` (no category band), the prompt pins what "range" means, and a new `range_matches` check falls back if any quoted range differs from the interval by more than 1. New test added; `pytest -q` → 87 passed. API.md regenerated.
- Lead-time wording fixed: live forecasts said 'in 3 days' for tomorrow; now relative to the issue date, noting the gap to the latest observation. Exports + API.md regenerated.

## Phase 15: v2 — research, more Delhi data, walk-forward benchmark
- **Research:** Delhi's official AQEWS (IITM/MoES, WRF-Chem) per CEEW (Oct 2025): AQI>300 caught 83/92 (2023-24) and 54/58 (2024-25); AQI>400 caught 1/15 and 5/14; PM2.5 underpredicted ~30–35%; false alarms unpublished. The Cambridge JBS/IIT Delhi statistical forecast publishes no error metrics. Most academic ML papers use leaky or in-sample splits.
- **Data:** ERA5 refetched with shortwave, gusts and VPD (cache v2); 18 new Delhi weather features. Fire data skipped (Delhi-only scope).
- **Selection winters 2019-20→2022-23 (pooled, 607 days, persistence MAE 42.0):** v1 32.77 · v2 features 31.90 · +tail weights 32.58 · +RF30 31.66 · **+RF50 31.65** · leaves31 31.66 · quantile intervals coverage 0.73 (rejected). Longer calibration window: coverage 0.80→0.82 and AQI>400 false alarms 56→39 at 49/65 hits. Chosen: `v2_rf50_widecal`, residual-CDF probabilities, cut-offs 0.44/0.18/0.03.
- **Problem:** the first selection run used too short a calibration slice (winter coverage ~0.80). Fixed with `cal_window="es+cal"`, chosen on selection winters only.
- **Locked winters (scored once, observed weather):**
  - 2023-24: MAE 29.5 (v1 37.0, persistence 32.5); >300 88/92 (FA 6); >400 12/15 by probability rule (FA 20), 6/15 by point (FA 3).
  - 2024-25: MAE 31.9 (v1 35.3, persistence 37.8); >300 59/67 (FA 5); >400 5/14 (FA 5).
  - 2025-26: MAE 28.2 (v1 31.9, persistence 35.1); >300 57/80 (FA 5); >400 7/10 (FA 7).
  - With archived day-1 forecast weather, 2024-25 and 2025-26 give nearly identical results (MAE 32.4 / 27.8).
- PM2.5 bias over the winters: −10.3% to +6.2% (AQEWS: ~−30 to −35%).
- **Targets missed:** the ≥75% severe-day recall target was missed in 2024-25 (5/14) and 2025-26 (7/10). Interval coverage 0.82–0.88 (< 0.90).
