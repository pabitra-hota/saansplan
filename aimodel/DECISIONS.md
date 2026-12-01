# DECISIONS — SaansPlan AI Engine

Decisions taken without asking, with the reason for each. Dates are absolute; the build happened on 2026-12-01.

## Data
1. **Raw files are in the project root, not `raw/`.** The user placed the 10 CSVs flat in the root. `config/settings.RAW_DIRS` searches `raw/` first, then the root. Raw files are read only: their MD5s are in `outputs/data_quality_report.json` and match after the full pipeline run.
2. **`ipo2017-2023.csv` = duplicate of IHBAS, not ITO.** It is byte-identical to `ihbas2017-2023.csv` (same MD5 `cc9628a8…`). It has no station-name column, and it cannot be correlated with ITO 2024–25 because the periods don't overlap. It is excluded and recorded as `duplicate_of_ihbas`. **ITO has no 2017–23 history.**
3. **The 2017–23 station matrices are hourly AQI, not PM2.5 µg/m³.** They carry no pollutant label. Values are capped at exactly 500 (DTU: 1,879 cells = 500). Their daily means correlate 0.90–0.93 with city AQI, at ≈1.0× the city AQI level and ≈2× city PM2.5 (`outputs/legacy_unit_check.json`). They are stored as `stations_hourly_aqi_2017_23.csv` with column `aqi_hourly_unverified` and are **not merged** with the 2024–25 µg/m³ data, because the units differ.
4. **Matrix parsing.** Each file has one data row with no day number, following a complete row (e.g. DTU Nov-2017). Its date is ambiguous, so it is **dropped**, not guessed. September 2017 is empty in all three files.
5. **City AQI file** has an unnamed fifth field (stations reporting, e.g. `59/59`) that the header doesn't name; it is parsed with explicit column names. 1 blank AQI value and 28 missing dates remain explicit gaps (never interpolated).
6. **City PM2.5**: days with `hours_measured < 16` are set to NaN, the source's own rule (4 days, including the partial 2026-11-30).
7. **Station 2024–25 timestamps are UTC (`+0000`)** and are converted to Asia/Kolkata. 15-min → hourly requires ≥3 of 4 slots (75%); daily needs ≥18 valid hours.
8. **Station coordinates** are not in the files. Approximate public CPCB CAAQMS coordinates are used, marked `TODO: verify` in `config/locations.json`.

## Information timing (leakage)
9. **Issue time = 18:00 IST.** City AQI for day D comes from the CPCB 4 PM bulletin, so it is available at D 16:00 and AQI lags start at the anchor day. The city PM2.5 value is a calendar-day mean, complete only at midnight, so **PM2.5 lags start at D-1**. The PM2.5 persistence baseline is therefore yesterday's value. `features/build.py` asserts that every observation input's availability timestamp is ≤ issue time, and a test perturbs future values to prove they don't change the features.
10. **Direct multi-horizon models (h = 1, 2, 3 days).** Today (2026-12-01) the latest AQI is 2026-11-29, so forecasting tomorrow needs a 3-day lead from the last observation. Instead of chaining predictions, separate direct models are trained for h=1..3, each with its own conformal calibration. Replay uses h=1 (the problem statement's next-day setup). Live uses whatever h the data gap requires, and the response says so in `warnings` and `horizon_days`.

## Weather
11. **Training weather = ERA5** (Open-Meteo archive, 2015→). Archived forecasts don't go back far enough (Previous Runs from 2024-01; BLH in the Historical Forecast API only from ~2024-10). This is a "perfect-prognosis" setup and is labelled `observed_weather`.
12. **Realistic evaluation = archived day-1 forecasts.** The same trained model is re-scored on the whole test period with Open-Meteo **Previous Runs `*_previous_day1`** met variables. BLH comes from the **Historical Forecast API**, because Previous Runs has no BLH. This combined source is labelled `archived_forecast`. Replay mode uses it. Result: AQI MAE 23.6 → 23.8 and PM2.5 17.3 → 17.6, so the operational penalty is small.
13. **CAMS** (Open-Meteo Air Quality, from 2022-08-05) is used as an **external baseline only**, not as a model feature: it covers only the last ~25% of history, and its archive is short-lead, which would leak relative to 18:00 issue. For AQI comparisons CAMS PM2.5 is converted with the CPCB PM2.5 sub-index, a proxy that ignores other pollutants.
14. **Air-Clearing Power** = BLH (m) × wind (km/h ÷ 3.6), bands from `config/ventilation.json`. It is labelled an approximate, configurable indicator and is `null` if an input is missing.

## Modelling
15. **Split 60/15/10/15, chronological** by anchor date: train 2015-05-01→2022-04-26, val →2024-01-15, cal →2025-03-10, test 2025-03-11→2026-11-28. The test slice contains the full 2025–26 winter (Oct–Feb).
16. **Target type and objective chosen on validation MAE only.** Candidates: {raw, `log1p(y)−log1p(base)` change} × {L1, L2}. Chosen: AQI h1 = change+L2, AQI h2 = change+L1, AQI h3 = change+L2, PM2.5 h1–h3 = raw+L1. Disclosure: on the **test** set, AQI h1 with change+L1 scored MAE 22.6 vs 23.6 for the validation-selected change+L2. We kept the validation choice, because switching after seeing test results would leak the test set.
17. **Random Forest** uses median imputation, since its NaN handling differs from LightGBM's. All models are compared on identical rows.
18. **Intervals:** split-conformal with the finite-sample quantile `ceil((n+1)(1−α))/n` of absolute calibration errors, **season-Mondrian** (separate q for Oct–Feb targets vs the rest; pooled q if a season has < 30 points). Test coverage is 96.3% (AQI) and 98.0% (PM2.5) against a 90% target. The intervals are conservative because the calibration window (2024-01→2025-03) had larger errors than the test period. This is reported as-is, not tuned on test.
19. **Confidence label** = interval width / point: < 0.25 High, 0.25–0.5 Medium, > 0.5 Low.
20. **No station-level model** (Priority 3 skipped). Station data covers only 2024–25 (~600–680 valid days per station), and there are no recent station observations for live use. `/api/forecast?location=ito` returns a 422 explaining this; stations still serve history and map positions.

## Decision layer
21. **Alert event definition: value ≥ threshold.** "AQI > 200" is evaluated as actual ≥ 201 (GRAP Stage I entry). WARNING means lower ≥ threshold, WATCH means lower < threshold ≤ upper, NO_CROSSING means upper < threshold. AQI thresholds must be 101–500; PM2.5 thresholds (µg/m³) are a separate metric.
22. **GRAP**: predicted risk carries `is_official: false` and `type: predicted_risk_not_official`. Official status comes only from a manually entered CAQM order in `config/grap_policy.json` and is otherwise `not_verified`. The policy text is marked `verified_by_human: false` with a TODO.
23. **Replay is limited to the test period**, because training-period replays would be in-sample. The default replay date is the worst test-period day (issue 2025-12-13 → target 2025-12-14, actual AQI 461).
24. **Exposure window** uses the CAMS hourly forecast (labelled external), because there is no validated hourly model. It never uses the word "safe", and adds "relatively lower; air still polluted" above 60 µg/m³.

## Agents
25. **Gemini is optional at runtime.** Without `GEMINI_API_KEY`, every agent returns `generated_by: "fallback"` built from the same deterministic tool outputs. `demo_agents.json` stores these fallbacks.
26. **Grounding**: every number in an LLM reply (including Devanagari digits) must match a number in that request's tool outputs within ±0.5 or 1%. Otherwise the agent regenerates once with feedback, then falls back. 95 (N95) and 112 (emergency number) are allowed as safety vocabulary.
27. **Health text** comes only from `config/health_advice.json`: CPCB impact statements in en/hi plus general actions per persona, with no medicines or doses, and a TODO for a human to verify the wording.
28. **News summaries** use only the RSS title and description (2 lines), keep the link, and are cached for 30 minutes.

30. **Gemini model chain.** `gemini-2.5-flash` is retired for new keys (404). Agents try the configured model (`gemini-3.8-flash` in `.env`), then the newest Flash, then the newest Flash-Lite, then the next Flash. Overloaded models (503/504/429) are skipped for 5 minutes. Every Gemini response names the `model` that answered. During testing all full Flash models were overloaded, so answers came from `gemini-3.5-flash-lite`.
31. **News summaries stay deterministic** (title + description). No LLM summarisation, so there is no risk of invented details in news items.

## Environment
29. **Python 3.12** (Homebrew). 3.11 isn't installed; 3.14 was avoided because of wheel availability. `brew install libomp` was run (with the user's OK) so LightGBM can load.

## v2: more accurate Delhi model (2026-12-01)
32. **Scope: Delhi only** (user's instruction). No Punjab/Haryana stubble-fire data (NASA FIRMS); all added data is Delhi-coordinate weather.
33. **Extra Delhi weather (ERA5)**: shortwave radiation, wind gusts, vapour-pressure deficit, plus derived stagnation/fog/inversion proxies (diurnal range, dew-point depression, morning max RH, morning min BLH, evening wind/BLH, calm hours, NW-wind share) and the previous day's weather. Upper-air (850/925 hPa) data was rejected: Open-Meteo's ERA5 archive has none, and archived upper-air forecasts start in 2021, which is too short for training.
34. **Walk-forward benchmark**: retrain before each winter (Oct 1). Choices were made only on the selection winters 2019-20→2022-23. Winters 2023-24→2025-26 were **locked** and scored once. Our 2023-24 event counts (92 days >300, 15 days >400) match CEEW's evaluation of AQEWS exactly.
35. **Chosen config `v2_rf50_widecal`** (lowest selection MAE, 31.65): v2 features + LightGBM blended 50/50 with Random Forest; conformal intervals and residuals from the last 25% of training data (early-stop + calibration slices). This cut AQI>400 false alarms from 56 to 39 at the same hit rate. Rejected on the selection winters: tail weighting (MAE 32.58), quantile LightGBM intervals (coverage 0.73), num_leaves=31 (no gain). Exceedance classifiers: similar Brier score to the residual method, but worse at AQI>450 (3/11 vs 8–9/11), so the **residual-CDF probability** was kept. It also works for any custom threshold.
36. **Probability alert rule** (user chose "catch severe days"): WATCH when P(AQI ≥ entry) ≥ cut-off, WARNING when P ≥ max(0.5, cut-off). Cut-offs were tuned on the selection winters to reach ≥ 85% recall for >300 and ≥ 75% for >400/>450 with the fewest false alarms: **0.44 / 0.18 / 0.03**. The interval-touch rule remains as `interval_rule`.
37. **Two bundles per model**: `*_replay.pkl` is trained only on data before the static test slice (used by replay and the static evaluation, so replays stay out-of-sample). `*.pkl` (main) is trained on all data to date and used for live forecasts. Rerun `scripts/train.py` monthly to keep it current.
38. **Residual correction feature (yesterday's model error)** was planned but **not implemented**: it needs out-of-fold predictions for every training row (nested walk-forward), which was too costly for this iteration.
39. **Known shortfall**: walk-forward winter interval coverage is 0.82–0.88, below the 90% target, because winter errors are larger than the calibration mix. Reported as-is.
