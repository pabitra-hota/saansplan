"""Evaluation on the chronological test slice -> outputs/evaluation.json + data/processed/test_predictions.csv."""
from __future__ import annotations

import json
from datetime import datetime

import numpy as np
import pandas as pd
from sklearn.metrics import confusion_matrix

from config.settings import GRAP_THRESHOLDS, OUTPUTS_DIR, PROCESSED_DIR, TEST_PRED_CSV
from saansplan.decision.alerts import alert_status
from saansplan.forecast.uncertainty import interval
from saansplan.models import registry

MODEL_COLS = {"lightgbm": "pred_lgbm", "random_forest": "pred_rf", "persistence": "pred_persistence",
              "rolling_mean_7d": "pred_roll7", "cams_raw": "pred_cams"}
Y = {"aqi": "y_aqi", "pm25": "y_pm25"}


def regression_metrics(y, p, persistence=None) -> dict:
    y, p = np.asarray(y, float), np.asarray(p, float)
    m = ~np.isnan(y) & ~np.isnan(p)
    if persistence is not None:
        m &= ~np.isnan(np.asarray(persistence, float))
    y, p = y[m], p[m]
    if len(y) == 0:
        return {"sample_count": 0}
    err = p - y
    out = {"sample_count": int(len(y)), "mae": float(np.mean(np.abs(err))), "rmse": float(np.sqrt(np.mean(err ** 2))),
           "r2": float(1 - np.sum(err ** 2) / np.sum((y - y.mean()) ** 2)), "mean_bias": float(np.mean(err))}
    if persistence is not None:
        pe = np.asarray(persistence, float)[m]
        out["mae_persistence_same_rows"] = float(np.mean(np.abs(pe - y)))
        out["skill_vs_persistence"] = float(1 - out["mae"] / out["mae_persistence_same_rows"])
    return {k: (round(v, 3) if isinstance(v, float) else v) for k, v in out.items()}


def threshold_metrics(y, p, thr_entry: int) -> dict:
    """Event = value >= thr_entry (e.g. 201 for 'AQI above 200')."""
    y, p = np.asarray(y, float), np.asarray(p, float)
    m = ~np.isnan(y) & ~np.isnan(p)
    yt, pt = y[m] >= thr_entry, p[m] >= thr_entry
    tn, fp, fn, tp = confusion_matrix(yt, pt, labels=[False, True]).ravel()
    prec = tp / (tp + fp) if tp + fp else None
    rec = tp / (tp + fn) if tp + fn else None
    f1 = 2 * prec * rec / (prec + rec) if prec and rec else (0.0 if prec is not None and rec is not None else None)
    r = lambda v: None if v is None else round(float(v), 3)
    return {"events": int(tp + fn), "precision": r(prec), "recall": r(rec), "f1": r(f1),
            "false_alarm_rate": r(fp / (fp + tp)) if fp + tp else None,   # false alarm ratio among alarms
            "missed_event_rate": r(fn / (tp + fn)) if tp + fn else None,
            "confusion_matrix": {"tp": int(tp), "fp": int(fp), "fn": int(fn), "tn": int(tn)}}


def _bundle(target: str, h: int = 1) -> dict:
    try:
        return registry.load_bundle(target, h, "replay")
    except FileNotFoundError:
        return registry.load_bundle(target, h)


def run() -> dict:
    preds = pd.read_csv(PROCESSED_DIR / "all_predictions.csv", parse_dates=["anchor", "target_date"])
    ev: dict = {"mode": "historical_test_evaluation", "generated_at": datetime.now().isoformat(timespec="seconds"), "headline_horizon_days": 1,
                "weather_eval_type": "observed_weather", "models": {}, "thresholds": [], "notes": []}
    series = {}
    test_rows = []
    for target in ("aqi", "pm25"):
        b = _bundle(target, 1)
        t = preds[(preds.target == target) & (preds.horizon == 1) & (preds.split == "test")].copy()
        y = t[Y[target]]
        # intervals
        lo_hi = [interval(p, d, b["calibration"], b["clip"]) for p, d in zip(t.pred_lgbm, t.target_date)]
        t["lower"] = [x[0] for x in lo_hi]; t["upper"] = [x[1] for x in lo_hi]
        if target == "aqi":
            ev["test_period"] = {"from": str(t.target_date.min().date()), "to": str(t.target_date.max().date())}
            ev["sample_count"] = int(len(t))
        res = {}
        for name, col in MODEL_COLS.items():
            res[name] = regression_metrics(y, t[col], t["pred_persistence"])
        cams_rows = t["pred_cams"].notna()
        res["lightgbm_on_cams_rows"] = regression_metrics(y[cams_rows], t.loc[cams_rows, "pred_lgbm"], t.loc[cams_rows, "pred_persistence"])
        res["lightgbm_archived_forecast_weather"] = regression_metrics(y, t["pred_lgbm_archived_wx"], t["pred_persistence"])
        res["lightgbm_observed_weather_same_rows_as_archived"] = regression_metrics(
            y[t.pred_lgbm_archived_wx.notna()], t.loc[t.pred_lgbm_archived_wx.notna(), "pred_lgbm"],
            t.loc[t.pred_lgbm_archived_wx.notna(), "pred_persistence"])
        res["_meta"] = {"unit": b["units"], "target_type": b["target_type"], "algorithm": b["algorithm"],
                        "split_ranges": b["split_ranges"], "n_rows": b["n_rows"]}
        ev["models"][target] = res

        # horizons 2-3 summary
        for h in (2, 3):
            th = preds[(preds.target == target) & (preds.horizon == h) & (preds.split == "test")]
            ev["models"].setdefault(f"{target}_by_horizon", {})[f"h{h}"] = {
                "lightgbm": regression_metrics(th[Y[target]], th.pred_lgbm, th.pred_persistence),
                "persistence": regression_metrics(th[Y[target]], th.pred_persistence, th.pred_persistence)}

        # coverage
        inside = (y >= t.lower) & (y <= t.upper)
        winter = t.target_date.dt.month.isin([10, 11, 12, 1, 2])
        ev.setdefault("interval_coverage", {})[target] = {
            "target": 0.9, "empirical": round(float(inside.mean()), 3),
            "winter": round(float(inside[winter].mean()), 3), "other": round(float(inside[~winter].mean()), 3),
            "mean_width": round(float((t.upper - t.lower).mean()), 1), "sample_count": int(len(t)),
            "method": b["calibration"]["method"], "q": {k: round(v, 1) for k, v in b["calibration"]["q"].items()}}

        # MAE by month
        t["month"] = t.target_date.dt.to_period("M").astype(str)
        mm = t.groupby("month").apply(lambda g: pd.Series({
            "mae_lightgbm": float(np.mean(np.abs(g.pred_lgbm - g[Y[target]]))),
            "mae_persistence": float(np.mean(np.abs(g.pred_persistence - g[Y[target]]))), "n": len(g)}), include_groups=False)
        ev.setdefault("mae_by_month", {})[target] = [{"month": m, **{k: (round(v, 1) if k != "n" else int(v)) for k, v in r.items()}}
                                                     for m, r in mm.iterrows()]
        # weather benefit
        both = t.pred_lgbm_noweather.notna()
        ev.setdefault("weather_benefit", {})[target] = {
            "mae_without_weather": round(float(np.mean(np.abs(t.pred_lgbm_noweather[both] - y[both]))), 2),
            "mae_with_weather": round(float(np.mean(np.abs(t.pred_lgbm[both] - y[both]))), 2),
            "mae_with_archived_forecast_weather": res["lightgbm_archived_forecast_weather"].get("mae"),
            "sample_count": int(both.sum()), "evaluation_period": ev.get("test_period"),
            "note": "Same LightGBM settings and split, retrained without the weather features. 'with weather' uses ERA5 for the target day (observed_weather); the archived-forecast row uses day-1 archived forecasts (realistic)."}

        series[target] = [{"date": str(r.target_date.date()), "actual": _r(getattr(r, Y[target])), "predicted": _r(r.pred_lgbm),
                           "lower": _r(r.lower), "upper": _r(r.upper), "persistence": _r(r.pred_persistence),
                           "cams": _r(r.pred_cams), "predicted_archived_weather": _r(r.pred_lgbm_archived_wx)}
                          for r in t.itertuples()]
        tr = t[["anchor", "target_date", Y[target], "pred_lgbm", "lower", "upper", "pred_persistence", "pred_rf",
                "pred_roll7", "pred_cams", "pred_lgbm_archived_wx", "pred_lgbm_noweather"]].copy()
        tr.insert(0, "target", target)
        tr = tr.rename(columns={Y[target]: "actual"})
        test_rows.append(tr)

        if target == "aqi":
            for thr in GRAP_THRESHOLDS:
                entry = thr + 1
                row = {"threshold": f"AQI > {thr}", "event_definition": f"actual AQI >= {entry}"}
                for name, col in (("lightgbm", "pred_lgbm"), ("persistence", "pred_persistence"), ("cams_raw", "pred_cams"),
                                  ("lightgbm_archived_forecast_weather", "pred_lgbm_archived_wx")):
                    row[name] = threshold_metrics(y, t[col], entry)
                # probability rule (v2): WATCH/WARNING when P(AQI >= entry) >= tuned cut-off
                pcol = f"prob_{entry}"
                exc = (b.get("exceedance") or {}).get("thresholds") or {}
                if pcol in t and t[pcol].notna().any():
                    from saansplan.decision.alerts import DEFAULT_WATCH_P
                    cut = float(exc.get(str(entry), exc.get(entry, DEFAULT_WATCH_P)))
                    fe = (t[pcol] >= cut).to_numpy()
                    ev_ = (y >= entry).to_numpy()
                    row["probability_rule"] = {"watch_cutoff": cut, "hits": int((fe & ev_).sum()), "misses": int((~fe & ev_).sum()),
                                               "false_alarms": int((fe & ~ev_).sum()), "events": int(ev_.sum()),
                                               "brier": round(float(((t[pcol] - ev_) ** 2).mean()), 4)}
                # confidence-gated alerts
                st = np.array([alert_status(lo, hi, entry) for lo, hi in zip(t.lower, t.upper)])
                ev_ = (y >= entry).to_numpy()
                row["alerts"] = {
                    "WARNING": {"issued": int((st == "WARNING").sum()), "hits": int(((st == "WARNING") & ev_).sum()),
                                "false_alarms": int(((st == "WARNING") & ~ev_).sum())},
                    "WATCH": {"issued": int((st == "WATCH").sum()), "hits": int(((st == "WATCH") & ev_).sum()),
                              "false_alarms": int(((st == "WATCH") & ~ev_).sum())},
                    "WARNING_or_WATCH": {"hits": int(((st != "NO_CROSSING") & ev_).sum()),
                                         "misses": int(((st == "NO_CROSSING") & ev_).sum()),
                                         "false_alarms": int(((st != "NO_CROSSING") & ~ev_).sum())}}
                ev["thresholds"].append(row)

    ev["series"] = series
    ev["feature_importance"] = {t: _bundle(t, 1)["feature_importance"][:20] for t in ("aqi", "pm25")}
    a = ev["models"]["aqi"]
    ev["notes"] = [
        "Regression results are reported as MAE/RMSE/R²/bias and skill vs persistence, never as an 'accuracy %'.",
        "Training weather = ERA5 reanalysis (observed_weather, perfect-prognosis). 'lightgbm_archived_forecast_weather' re-scores the same model with archived day-1 forecasts (Open-Meteo Previous Runs; BLH from the Historical Forecast API) - the realistic operational number.",
        "AQI persistence = today's CPCB 4 PM bulletin AQI. PM2.5 persistence = the latest complete calendar day (yesterday), because today's PM2.5 day mean is not complete at 18:00 issue time.",
        "CAMS raw = Open-Meteo CAMS PM2.5 daily mean for the target day (history from 2022-08); for AQI it is converted with the CPCB PM2.5 sub-index (a proxy that ignores the other pollutants). Its history is short-lead, so it is an optimistic external baseline.",
        f"LightGBM AQI test MAE {a['lightgbm']['mae']} vs persistence {a['persistence']['mae']} (skill {a['lightgbm']['skill_vs_persistence']}).",
        "false_alarm_rate here = false-alarm ratio: false alarms / all predicted events.",
    ]
    bp = OUTPUTS_DIR / "benchmark.json"
    if bp.exists():
        ev["benchmark"] = benchmark_section(json.loads(bp.read_text()))
    pd.concat(test_rows).to_csv(TEST_PRED_CSV, index=False)
    (OUTPUTS_DIR / "evaluation.json").write_text(json.dumps(ev, indent=2, default=str, allow_nan=False), encoding="utf-8")
    return ev


def _r(v):
    return None if v is None or (isinstance(v, float) and np.isnan(v)) else round(float(v), 1)


def benchmark_section(bm: dict) -> dict:
    """Walk-forward winters + side-by-side with AQEWS's published hit counts (indicative comparison)."""
    comp = []
    for w, ref in bm["aqews_published"]["winters"].items():
        ours = bm["winters"].get(w, {}).get("observed_weather", {}).get("saansplan_v2")
        arch = bm["winters"].get(w, {}).get("archived_forecast", {}).get("saansplan_v2")
        if not ours:
            continue
        for key, t in (("aqi_gt_300", 301), ("aqi_gt_400", 401)):
            row = {"winter": w, "event": key.replace("aqi_gt_", "AQI > "),
                   "aqews": {**ref[key], "false_alarms": "not published"},
                   "saansplan_v2_probability_rule": ours.get(f"prob_ge_{t}"),
                   "saansplan_v2_point_forecast": ours.get(f"point_ge_{t}"),
                   "persistence": ours.get(f"persistence_ge_{t}")}
            if arch and arch.get(f"prob_ge_{t}"):
                row["saansplan_v2_probability_rule_archived_weather"] = arch.get(f"prob_ge_{t}")
            comp.append(row)
    return {"method": bm["method"], "config": bm["config"], "probability_thresholds": bm["probability_thresholds"],
            "winters": bm["winters"], "pm25_bias_pct": bm.get("pm25_bias_pct"), "pm25_mae": bm.get("pm25_mae"),
            "aqews_source": bm["aqews_published"]["source"], "aqews_source_url": bm["aqews_published"]["source_url"],
            "aqews_pm25_bias": bm["aqews_published"]["pm25_bias"], "comparison": comp,
            "caveats": ["Indicative comparison: AQEWS lead time and exact winter window are not fully documented in the public brief; "
                        "our 2023-24 event counts (92 >300, 15 >400) match CEEW's exactly, 2024-25 >300 does not (ours 68 vs 58).",
                        "AQEWS false alarms are not published; ours are reported in full.",
                        "observed_weather rows use ERA5 for the target day; archived_forecast rows use day-1 archived forecasts (operationally realistic) and exist from 2024 only."]}
