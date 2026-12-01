"""Walk-forward benchmark.

  python scripts/backtest.py select   # compare configs on SELECTION winters (2019-20 .. 2022-23) -> outputs/backtest_selection.json
  python scripts/backtest.py final    # run the chosen config on LOCKED winters (2023-24 .. 2025-26) -> outputs/benchmark.json
"""
from __future__ import annotations

import json
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import numpy as np
import pandas as pd

from config.settings import OUTPUTS_DIR, PROCESSED_DIR
from saansplan.features import build as fb
from saansplan.models import backtest as B
from saansplan.models import train as T

CONFIGS = B.CONFIGS
RECALL_TARGETS = {301: 0.85, 401: 0.75, 451: 0.75}   # user's choice: catch severe days
SEL_FILE = OUTPUTS_DIR / "backtest_selection.json"


def tables():
    city = T.load_city()
    tab = fb.build_table(city, T.weather_daily("era5", city), 1)
    try:
        arch = fb.build_table(city, T.weather_daily("archived", city), 1)
    except Exception:
        arch = None
    return city, tab, arch


def pooled_metrics(df):
    e = df.pred - df.actual
    return {"n": int(len(df)), "mae": round(float(e.abs().mean()), 2), "rmse": round(float(np.sqrt((e ** 2).mean())), 2),
            "bias": round(float(e.mean()), 2), "coverage_90": round(float(((df.actual >= df.lower) & (df.actual <= df.upper)).mean()), 3),
            "mae_persistence": round(float((df.persistence - df.actual).abs().mean()), 2),
            **{f"point_ge_{t}": B.event_counts(df.actual, df.pred >= t, t) for t in B.THRESHOLDS}}


def select():
    _, tab, _ = tables()
    preds = B.run(CONFIGS, B.SELECTION_WINTERS, tab)
    preds.to_csv(PROCESSED_DIR / "backtest_selection_preds.csv", index=False)
    res = {"generated_at": datetime.now().isoformat(timespec="seconds"), "winters": [B.winter_label(w) for w in B.SELECTION_WINTERS],
           "configs": {}}
    for name, g in preds.groupby("config", sort=False):
        res["configs"][name] = {"pooled": pooled_metrics(g), "per_winter": B.summarize(g)}
        if "q05" in g and g["q05"].notna().any():
            res["configs"][name]["quantile_interval"] = {
                "coverage_90": round(float(((g.actual >= g.q05) & (g.actual <= g.q95)).mean()), 3),
                "mean_width": round(float((g.q95 - g.q05).mean()), 1),
                "conformal_mean_width": round(float((g.upper - g.lower).mean()), 1)}
    # best regression config by pooled MAE
    ranking = sorted(((v["pooled"]["mae"], k) for k, v in res["configs"].items()))
    res["mae_ranking"] = [{"config": k, "mae": m} for m, k in ranking]
    # alert probabilities: residual-CDF vs classifier, on the v2_features run (has both)
    g = preds[preds.config == "v2_features"]
    res["alert_probability"] = {}
    for t in B.THRESHOLDS:
        r = {"brier_residual_cdf": B.brier(g, t, f"pr_{t}"), "brier_classifier": B.brier(g, t, f"pc_{t}"),
             "residual_cdf": B.tune_prob_threshold(g, t, f"pr_{t}", RECALL_TARGETS[t]),
             "classifier": B.tune_prob_threshold(g, t, f"pc_{t}", RECALL_TARGETS[t]), "recall_target": RECALL_TARGETS[t]}
        res["alert_probability"][str(t)] = r
    SEL_FILE.write_text(json.dumps(res, indent=2, default=str))
    print("\n=== selection winters, pooled ===")
    for k, v in res["configs"].items():
        p = v["pooled"]
        print(f"{k:14s} MAE={p['mae']:6.2f} RMSE={p['rmse']:6.2f} bias={p['bias']:6.2f} cov={p['coverage_90']} "
              f">300 {p['point_ge_301']['hits']}/{p['point_ge_301']['events']} FA{p['point_ge_301']['false_alarms']} "
              f">400 {p['point_ge_401']['hits']}/{p['point_ge_401']['events']} FA{p['point_ge_401']['false_alarms']}")
    print("persistence MAE:", res["configs"]["v1_baseline"]["pooled"]["mae_persistence"])
    for t, r in res["alert_probability"].items():
        print(f"AQI>={t}: brier resid={r['brier_residual_cdf']} cls={r['brier_classifier']} | resid p*={r['residual_cdf']['p']} "
              f"hits {r['residual_cdf']['hits']}/{r['residual_cdf']['events']} FA {r['residual_cdf']['false_alarms']} | "
              f"cls p*={r['classifier']['p']} hits {r['classifier']['hits']}/{r['classifier']['events']} FA {r['classifier']['false_alarms']}")


def final(config_name: str, prob_method: str):
    sel = json.loads(SEL_FILE.read_text())
    cfg = next(c for c in CONFIGS if c.name == config_name)
    cfg = B.Config(**{**cfg.__dict__, "classifiers": prob_method == "classifier", "name": config_name})
    col = "pc" if prob_method == "classifier" else "pr"
    city, tab, arch = tables()
    # probability cut-offs are tuned on THIS config's selection-winter predictions (never on locked winters)
    sp = B.run([cfg], B.SELECTION_WINTERS, tab, log=lambda *_: None)
    tuned = {t: B.tune_prob_threshold(sp, t, f"{col}_{t}", RECALL_TARGETS[t]) for t in B.THRESHOLDS}
    thr = {t: v["p"] for t, v in tuned.items()}
    base_cfg = next(c for c in CONFIGS if c.name == "v1_baseline")
    lp = B.run([cfg, base_cfg], B.LOCKED_WINTERS, tab, table_archived=arch)
    lp.to_csv(PROCESSED_DIR / "backtest_locked_preds.csv", index=False)
    pm = B.run([B.Config(**{**cfg.__dict__, "classifiers": False})], B.LOCKED_WINTERS + B.SELECTION_WINTERS, tab, target="pm25")
    out = {"generated_at": datetime.now().isoformat(timespec="seconds"), "mode": "walk_forward_benchmark",
           "method": ("Expanding-window walk-forward: retrain before each winter (Oct 1) on all earlier data; forecast every day "
                      "Oct 1 - end Feb with a 1-day lead (issue 18:00 IST). Choices made only on selection winters 2019-20..2022-23; "
                      "winters 2023-24..2025-26 locked."),
           "config": config_name, "probability_method": prob_method, "probability_thresholds": thr,
           "selection_winter_alert_results": tuned, "selection_winter_regression": pooled_metrics(sp),
           "recall_targets": RECALL_TARGETS, "aqews_published": B.AQEWS, "winters": {}}
    for weather in ("observed_weather", "archived_forecast"):
        for name in (config_name, "v1_baseline"):
            g = lp[(lp.config == name) & (lp.weather == weather)]
            if g.empty:
                continue
            s = B.summarize(g, thr if name == config_name else None, col)
            for w, d in s.items():
                out["winters"].setdefault(w, {}).setdefault(weather, {})[("saansplan_v2" if name == config_name else "saansplan_v1")] = d
    pmd = pm[pm.weather == "observed_weather"]
    out["pm25_bias_pct"] = {w: round(float(100 * (g.pred - g.actual).sum() / g.actual.sum()), 1) for w, g in pmd.groupby("winter")}
    out["pm25_mae"] = {w: round(float((g.pred - g.actual).abs().mean()), 1) for w, g in pmd.groupby("winter")}
    (OUTPUTS_DIR / "benchmark.json").write_text(json.dumps(out, indent=2, default=str))
    from config.settings import MODELS_DIR
    (MODELS_DIR / "v2_config.json").write_text(json.dumps({"config": config_name, "prob_method": prob_method,
                                                           "thresholds": {str(k): v for k, v in thr.items()}}, indent=2))
    print(json.dumps({"thresholds": thr, "pm25_bias_pct": out["pm25_bias_pct"]}, indent=1))
    for w, d in out["winters"].items():
        for wt, models in d.items():
            for m, v in models.items():
                pr = {t: (v.get(f"prob_ge_{t}") or {}) for t in B.THRESHOLDS}
                print(f"{w} {wt:17s} {m}: MAE={v['mae']} persist={v['mae_persistence']} bias%={v['bias_pct']} cov={v['coverage_90']} | "
                      + " | ".join(f">={t} point {v[f'point_ge_{t}']['hits']}/{v[f'point_ge_{t}']['events']} FA{v[f'point_ge_{t}']['false_alarms']}"
                                   + (f" prob {pr[t].get('hits')}/{pr[t].get('events')} FA{pr[t].get('false_alarms')}" if pr[t] else "")
                                   for t in B.THRESHOLDS))


if __name__ == "__main__":
    if sys.argv[1] == "select":
        select()
    else:
        final(sys.argv[2], sys.argv[3])
