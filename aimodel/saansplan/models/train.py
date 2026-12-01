"""Train next-day (and h=2,3 direct) AQI and PM2.5 models with baselines.

Split (chronological by anchor date, never shuffled): 60% train / 15% validation / 10% calibration / 15% test.
"""
from __future__ import annotations

import json
import warnings
from dataclasses import dataclass

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error
from sklearn.pipeline import make_pipeline

from config.settings import CITY_DAILY_CSV, MODEL_VERSION, PROCESSED_DIR, load_json
from saansplan.decision.aqi import pm25_subindex
from saansplan.features import build as fb
from saansplan.forecast.uncertainty import fit_conformal
from saansplan.models import registry
from saansplan.weather import openmeteo as om

SPLITS = (0.60, 0.15, 0.10, 0.15)
HORIZONS = (1, 2, 3)
TARGETS = {"aqi": {"y": "y_aqi", "base": "base_aqi", "clip": (0, 500), "unit": "AQI"},
           "pm25": {"y": "y_pm25", "base": "base_pm25", "clip": (0, None), "unit": "µg/m³"}}
LGB_PARAMS = dict(n_estimators=3000, learning_rate=0.02, num_leaves=15, min_child_samples=20,
                  subsample=0.8, subsample_freq=1, colsample_bytree=0.8, reg_lambda=1.0,
                  objective="l1", verbose=-1, random_state=42)
SEED = 42
OBJECTIVES = ("l1", "l2")
warnings.filterwarnings("ignore", message=".*eval_set.*")
warnings.filterwarnings("ignore", category=UserWarning, module="sklearn")


def load_city() -> pd.DataFrame:
    return pd.read_csv(CITY_DAILY_CSV, parse_dates=["date"])


def delhi_latlon() -> tuple[float, float]:
    loc = next(l for l in load_json("locations.json")["locations"] if l["id"] == "delhi")
    return loc["lat"], loc["lon"]


def weather_daily(kind: str, city: pd.DataFrame) -> pd.DataFrame:
    lat, lon = delhi_latlon()
    start = (city["date"].min() - pd.Timedelta(days=2)).date()
    end = (pd.Timestamp.today().normalize()).date()
    if kind == "era5":
        wx = om.era5_hourly(lat, lon, start, end)
    elif kind == "archived":
        wx = om.archived_forecast_hourly(lat, lon, om.PREV_RUNS_START, end)
    else:
        raise ValueError(kind)
    return fb.daily_weather(wx)


def cams_daily() -> pd.Series:
    lat, lon = delhi_latlon()
    c = om.cams_hourly(lat, lon, om.CAMS_START, pd.Timestamp.today().date())
    c["time"] = c["time"].dt.tz_localize(None)
    d = c.set_index("time")["pm2_5"].resample("D")
    s = d.mean().where(d.count() >= 18)
    s.index.name = "date"
    return s


def assign_split(n: int) -> np.ndarray:
    b = np.cumsum([int(round(f * n)) for f in SPLITS])
    lab = np.empty(n, dtype=object)
    lab[:b[0]] = "train"; lab[b[0]:b[1]] = "val"; lab[b[1]:b[2]] = "cal"; lab[b[2]:] = "test"
    return lab


def _fit_lgb(Xtr, ytr, Xva, yva, objective="l1"):
    m = lgb.LGBMRegressor(**{**LGB_PARAMS, "objective": objective})
    m.fit(Xtr, ytr, eval_set=[(Xva, yva)], eval_metric="l1",
          callbacks=[lgb.early_stopping(150, verbose=False)])
    return m


def _fit_rf(Xtr, ytr):
    m = make_pipeline(SimpleImputer(strategy="median"),
                      RandomForestRegressor(n_estimators=400, min_samples_leaf=3, max_features=0.5,
                                            n_jobs=-1, random_state=SEED))
    m.fit(Xtr, ytr)
    return m


def _to_target(y, base, ttype):
    return y if ttype == "raw" else np.log1p(y) - np.log1p(base)


def _from_target(p, base, ttype, clip):
    out = p if ttype == "raw" else np.expm1(np.log1p(base) + p)
    return np.clip(out, clip[0], clip[1])


@dataclass
class TrainResult:
    target: str
    horizon: int
    table: pd.DataFrame       # rows with split labels and all predictions
    bundle: dict
    selection: dict


def train_one(target: str, horizon: int, city: pd.DataFrame, wx_era5: pd.DataFrame,
              wx_arch: pd.DataFrame | None, cams: pd.Series | None, v2: dict | None = None) -> TrainResult:
    spec = TARGETS[target]
    tab = fb.build_table(city, wx_era5, horizon)
    tab = tab[tab[spec["y"]].notna() & tab[spec["base"]].notna()].reset_index(drop=True)
    tab["split"] = assign_split(len(tab))
    feats = fb.feature_columns(True)
    feats_nowx = fb.feature_columns(False)
    tr, va = tab["split"] == "train", tab["split"] == "val"
    y, base = tab[spec["y"]].to_numpy(float), tab[spec["base"]].to_numpy(float)

    # --- target selection on validation (LightGBM) ---
    sel = {}
    fitted = {}
    for ttype in ("raw", "change"):
        for obj in OBJECTIVES:
            yt = _to_target(y, base, ttype)
            m = _fit_lgb(tab.loc[tr, feats], yt[tr], tab.loc[va, feats], yt[va], obj)
            pv = _from_target(m.predict(tab.loc[va, feats]), base[va], ttype, spec["clip"])
            key = f"{ttype}|{obj}"
            sel[key] = round(float(mean_absolute_error(y[va], pv)), 3)
            fitted[key] = m
    best = min(sel, key=sel.get)
    ttype, objective = best.split("|")
    model = fitted[best]
    yt = _to_target(y, base, ttype)

    # --- other models on identical rows ---
    rf = _fit_rf(tab.loc[tr, feats], yt[tr])
    nowx = _fit_lgb(tab.loc[tr, feats_nowx], yt[tr], tab.loc[va, feats_nowx], yt[va], objective)

    tab["pred_lgbm"] = _from_target(model.predict(tab[feats]), base, ttype, spec["clip"])
    tab["pred_rf"] = _from_target(rf.predict(tab[feats]), base, ttype, spec["clip"])
    tab["pred_lgbm_noweather"] = _from_target(nowx.predict(tab[feats_nowx]), base, ttype, spec["clip"])
    tab["pred_persistence"] = base
    tab["pred_roll7"] = tab["aqi_roll7_mean"] if target == "aqi" else tab["pm25_roll7_mean"]
    if cams is not None:
        c = cams.reindex(pd.DatetimeIndex(tab["target_date"])).to_numpy(float)
        tab["pred_cams"] = np.array([pm25_subindex(v) if not np.isnan(v) else np.nan for v in c]) if target == "aqi" else c
    else:
        tab["pred_cams"] = np.nan

    # realistic evaluation: same model, archived day-1 forecast weather for the target day
    tab["pred_lgbm_archived_wx"] = np.nan
    if wx_arch is not None:
        tab_a = fb.build_table(city, wx_arch, horizon, anchors=list(tab["anchor"]))
        ok = tab_a[["wx_temp_mean", "wx_wind_mean"]].notna().all(axis=1).to_numpy()
        p = _from_target(model.predict(tab_a[feats]), base, ttype, spec["clip"])
        tab.loc[ok, "pred_lgbm_archived_wx"] = p[ok]
        tab["archived_wx_has_blh"] = tab_a["wx_blh_mean"].notna().to_numpy()

    # --- conformal calibration (season-Mondrian, absolute errors) ---
    cal = tab["split"] == "cal"
    calib = fit_conformal(y[cal], tab.loc[cal, "pred_lgbm"].to_numpy(), pd.DatetimeIndex(tab.loc[cal, "target_date"]))

    if v2 is not None:
        return _train_v2(target, horizon, tab, city, wx_arch, v2, spec)

    importance = sorted(zip(feats, model.booster_.feature_importance("gain")), key=lambda t: -t[1])
    rng = lambda s: [str(tab.loc[tab.split == s, "anchor"].min().date()), str(tab.loc[tab.split == s, "anchor"].max().date())]
    bundle = {
        "model": model, "algorithm": f"LightGBM (LGBMRegressor, objective={objective}, early stopping on validation)", "objective": objective,
        "features": feats, "target": target, "target_type": ttype, "base_column": spec["base"],
        "horizon_days": horizon, "training_cutoff": rng("train")[1], "split_ranges": {s: rng(s) for s in ("train", "val", "cal", "test")},
        "calibration": calib, "metrics": {"validation_mae_by_target_type": sel},
        "locations": ["delhi"], "units": spec["unit"], "clip": spec["clip"], "version": MODEL_VERSION,
        "weather_training_source": "ERA5 archive (observed_weather, perfect-prognosis training)",
        "best_iteration": int(model.best_iteration_ or LGB_PARAMS["n_estimators"]),
        "feature_importance": [{"feature": f, "gain": float(g)} for f, g in importance],
        "n_rows": {s: int((tab.split == s).sum()) for s in ("train", "val", "cal", "test")},
    }
    # also persist no-weather model bundle for the weather-benefit experiment / transparency
    return TrainResult(target, horizon, tab, bundle, {"validation_mae": sel, "chosen": best})


def _v2_bundle(fm, target, horizon, spec, v2, rows: pd.DataFrame, purpose: str) -> dict:
    importance = sorted(zip(fm.feats, fm.lgbm.booster_.feature_importance("gain")), key=lambda t: -t[1])
    cfg = fm.cfg
    algo = f"LightGBM (objective={fm.obj}, target={fm.tt}, features={cfg.features}" + \
           (f", tail weights" if cfg.tail_weights else "") + (f", blended with Random Forest w={cfg.rf_weight}" if cfg.rf_weight else "") + ")"
    return {
        "model": fm.lgbm, "fold_model": fm, "algorithm": algo, "objective": fm.obj, "config": cfg.name,
        "features": fm.feats, "target": target, "target_type": fm.tt, "base_column": spec["base"],
        "horizon_days": horizon, "purpose": purpose,
        "training_cutoff": str(pd.Timestamp(rows["anchor"].max()).date()),
        "training_rows": int(len(rows)), "inner_split": "train 75% | early-stop 15% | calibration 10% (most recent)",
        "calibration": fm.calib, "metrics": {"selection_mae_by_target_type": fm.selection},
        "exceedance": {"method": v2["prob_method"], "thresholds": v2["thresholds"]} if target == "aqi" else None,
        "locations": ["delhi"], "units": spec["unit"], "clip": spec["clip"], "version": MODEL_VERSION,
        "weather_training_source": "ERA5 archive (observed_weather, perfect-prognosis training)",
        "feature_importance": [{"feature": f, "gain": float(g)} for f, g in importance],
    }


def _train_v2(target, horizon, tab, city, wx_arch, v2, spec) -> TrainResult:
    from saansplan.models.backtest import CONFIG_BY_NAME, FoldModel
    cfg = CONFIG_BY_NAME[v2["config"]]
    if target != "aqi":
        cfg = type(cfg)(**{**cfg.__dict__, "classifiers": False})
    elif v2["prob_method"] == "classifier":
        cfg = type(cfg)(**{**cfg.__dict__, "classifiers": True})
    y = tab[spec["y"]].to_numpy(float)
    tab["pred_v1"] = tab["pred_lgbm"]
    # replay/evaluation model: trained only on rows before the static test slice
    pre = tab[tab["split"] != "test"]
    fm_s = FoldModel(cfg, target).fit(pre)
    tab["pred_lgbm"] = fm_s.predict_point(tab)
    tab["pred_lgbm_archived_wx"] = np.nan
    if wx_arch is not None:
        tab_a = fb.build_table(city, wx_arch, horizon, anchors=list(tab["anchor"]))
        ok = tab_a[["wx_temp_mean", "wx_wind_mean"]].notna().all(axis=1).to_numpy()
        tab_a[spec["base"]] = tab[spec["base"]].to_numpy()
        p = fm_s.predict_point(tab_a)
        tab.loc[ok, "pred_lgbm_archived_wx"] = p[ok]
    if target == "aqi":
        from saansplan.forecast.uncertainty import season_of
        pts = tab["pred_lgbm"].to_numpy()
        for t in (201, 301, 401, 451):
            if v2["prob_method"] == "classifier" and t in fm_s.cls:
                tab[f"prob_{t}"] = fm_s.cls[t].predict_proba(tab[fm_s.feats])[:, 1]
            else:
                res = [fm_s.cal_resid.get(season_of(d), fm_s.cal_resid["all"]) for d in tab["target_date"]]
                tab[f"prob_{t}"] = [float((pv + r >= t).mean()) for pv, r in zip(pts, res)]
    replay = _v2_bundle(fm_s, target, horizon, spec, v2, pre, "historical_replay + static test evaluation")
    replay["split_ranges"] = {s: [str(tab.loc[tab.split == s, "anchor"].min().date()), str(tab.loc[tab.split == s, "anchor"].max().date())]
                              for s in ("train", "val", "cal", "test")}
    replay["n_rows"] = {s: int((tab.split == s).sum()) for s in ("train", "val", "cal", "test")}
    # production model: all rows to date (monthly retraining keeps it current)
    fm_p = FoldModel(cfg, target).fit(tab)
    prod = _v2_bundle(fm_p, target, horizon, spec, v2, tab, "live_model (production)")
    prod["split_ranges"], prod["n_rows"] = replay["split_ranges"], replay["n_rows"]
    registry.save_bundle(replay, target, horizon, "replay")
    te = tab.split == "test"
    sel = {"v2_static_test_mae": round(float(np.mean(np.abs(tab.loc[te, "pred_lgbm"] - y[te]))), 2),
           "v1_static_test_mae": round(float(np.mean(np.abs(tab.loc[te, "pred_v1"] - y[te]))), 2),
           "chosen": f"{fm_s.tt}|{fm_s.obj}", "validation_mae": fm_s.selection}
    return TrainResult(target, horizon, tab, prod, sel)


def load_v2_config() -> dict | None:
    import json
    from config.settings import MODELS_DIR
    p = MODELS_DIR / "v2_config.json"
    return json.loads(p.read_text()) if p.exists() else None


def run() -> dict:
    city = load_city()
    wx_era5 = weather_daily("era5", city)
    try:
        wx_arch = weather_daily("archived", city)
    except om.WeatherUnavailable:
        wx_arch = None
    try:
        cams = cams_daily()
    except om.WeatherUnavailable:
        cams = None
    v2 = load_v2_config()
    meta = {"version": MODEL_VERSION, "v2_config": v2, "models": []}
    all_tabs = []
    for target in TARGETS:
        for h in HORIZONS:
            r = train_one(target, h, city, wx_era5, wx_arch, cams, v2)
            registry.save_bundle(r.bundle, target, h)
            t = r.table.copy(); t["target"] = target; t["horizon"] = h
            all_tabs.append(t)
            te = t[t.split == "test"]
            mae = lambda c: float(np.nanmean(np.abs(te[c] - te[TARGETS[target]["y"]])))
            v1_part = f"v1={mae('pred_v1'):.1f} " if "pred_v1" in te else ""
            print(f"{target} h={h}: chosen={r.selection['chosen']} | static test MAE main={mae('pred_lgbm'):.1f} "
                  f"{v1_part}persistence={mae('pred_persistence'):.1f} rf={mae('pred_rf'):.1f}")
            meta["models"].append({k: r.bundle.get(k) for k in ("target", "horizon_days", "target_type", "algorithm",
                                                                 "training_cutoff", "split_ranges", "n_rows", "purpose",
                                                                 "units", "version", "weather_training_source")}
                                  | {"selection": r.selection, "file": registry.bundle_path(target, h).name})
    preds = pd.concat(all_tabs, ignore_index=True)
    keep = ["target", "horizon", "anchor", "target_date", "split", "y_aqi", "y_pm25", "pred_lgbm", "pred_v1", "pred_rf",
            "pred_lgbm_noweather", "pred_persistence", "pred_roll7", "pred_cams", "pred_lgbm_archived_wx",
            "archived_wx_has_blh", "prob_201", "prob_301", "prob_401", "prob_451"]
    preds[[c for c in keep if c in preds.columns]].to_csv(PROCESSED_DIR / "all_predictions.csv", index=False)
    registry.write_metadata(meta)
    return meta
