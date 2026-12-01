"""Walk-forward (expanding-window) backtest over Delhi winters.

For each winter W (Oct 1 -> end of Feb): retrain on every row whose TARGET date is before Oct 1 of W,
using an inner chronological split train 75% | early-stop 15% | calibration 10% (most recent),
then forecast each day of W with h=1. Model choices are made ONLY on SELECTION_WINTERS; LOCKED_WINTERS
are reported once, at the end, for the comparison with Delhi's official AQEWS (CEEW, Oct 2025).
"""
from __future__ import annotations

import warnings
from dataclasses import dataclass, field

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error
from sklearn.pipeline import make_pipeline

from saansplan.features import build as fb
from saansplan.forecast.uncertainty import fit_conformal, interval, season_of

warnings.filterwarnings("ignore", message=".*eval_set.*")
warnings.filterwarnings("ignore", category=UserWarning)

SELECTION_WINTERS = [2019, 2020, 2021, 2022]     # winter 2019-20 ... 2022-23
LOCKED_WINTERS = [2023, 2024, 2025]              # 2023-24, 2024-25 (AQEWS published), 2025-26
THRESHOLDS = [301, 401, 451]                     # GRAP Stage II / III / IV entry (AQI >= value)
INNER = (0.75, 0.15, 0.10)
SEED = 42

BASE_PARAMS = dict(n_estimators=2500, learning_rate=0.03, num_leaves=15, min_child_samples=20,
                   subsample=0.8, subsample_freq=1, colsample_bytree=0.8, reg_lambda=1.0, verbose=-1,
                   random_state=SEED)

# AQEWS published results (CEEW issue brief "How well can Delhi predict air quality", 1 Oct 2025)
AQEWS = {
    "source": "CEEW (Oct 2025), 'How well can Delhi predict air quality' - evaluation of Delhi's Air Quality Early Warning System",
    "source_url": "https://www.ceew.in/sites/default/files/ceew-how-well-can-delhi-predict-air-quality.pdf",
    "winters": {
        "2023-24": {"aqi_gt_300": {"hits": 83, "events": 92}, "aqi_gt_400": {"hits": 1, "events": 15}},
        "2024-25": {"aqi_gt_300": {"hits": 54, "events": 58}, "aqi_gt_400": {"hits": 5, "events": 14}},
    },
    "pm25_bias": "underpredicts PM2.5 by ~30-35% (as reported in press coverage of the brief)",
    "false_alarms": "not published",
}


@dataclass
class Config:
    name: str
    features: str = "v2"                  # "v1" | "v2"
    tail_weights: bool = False
    rf_weight: float = 0.0                # 0 = LightGBM only; else blend weight of RF
    params: dict = field(default_factory=dict)
    target_types: tuple = ("raw", "change")
    objectives: tuple = ("l1", "l2")
    classifiers: bool = True
    quantiles: bool = False
    cal_window: str = "cal"               # "cal" (last 10%) | "es+cal" (last 25%) for conformal + residuals


CONFIGS = [
    Config("v1_baseline", features="v1", classifiers=False),
    Config("v2_features"),
    Config("v2_tail", tail_weights=True),
    Config("v2_rf30", rf_weight=0.3, classifiers=False),
    Config("v2_rf50", rf_weight=0.5, classifiers=False),
    Config("v2_leaves31", params={"num_leaves": 31, "min_child_samples": 10}, classifiers=False),
    Config("v2_quantile", quantiles=True, classifiers=False),
    Config("v2_rf50_widecal", rf_weight=0.5, classifiers=False, cal_window="es+cal"),
]
CONFIG_BY_NAME = {c.name: c for c in CONFIGS}


def winter_mask(dates: pd.Series, year: int) -> pd.Series:
    d = pd.to_datetime(dates)
    return (d >= pd.Timestamp(year, 10, 1)) & (d < pd.Timestamp(year + 1, 3, 1))


def winter_label(year: int) -> str:
    return f"{year}-{str(year + 1)[2:]}"


def inner_split(n: int) -> np.ndarray:
    b = np.cumsum([int(round(f * n)) for f in INNER])
    lab = np.empty(n, dtype=object)
    lab[:b[0]] = "train"; lab[b[0]:b[1]] = "es"; lab[b[1]:] = "cal"
    return lab


def _to_t(y, base, tt):
    return y if tt == "raw" else np.log1p(y) - np.log1p(base)


def _from_t(p, base, tt, clip):
    return np.clip(p if tt == "raw" else np.expm1(np.log1p(base) + p), clip[0], clip[1])


def tail_weights(y: np.ndarray) -> np.ndarray:
    """Up-weight rare high-AQI targets (GRAP bands)."""
    w = np.ones_like(y, dtype=float)
    w[y >= 301] = 2.0
    w[y >= 401] = 4.0
    return w


def residual_cdf_prob(point: np.ndarray, residuals: np.ndarray, thr: float) -> np.ndarray:
    """P(Y >= thr) from the empirical distribution of signed calibration residuals (y - y_hat)."""
    r = np.asarray(residuals, float)
    return np.array([(p + r >= thr).mean() for p in point])


class FoldModel:
    """Everything fitted for one training cutoff (regression + optional RF/classifiers/quantiles + conformal)."""

    def __init__(self, cfg: Config, target: str = "aqi"):
        self.cfg, self.target = cfg, target
        self.ycol = "y_aqi" if target == "aqi" else "y_pm25"
        self.base = "base_aqi" if target == "aqi" else "base_pm25"
        self.clip = (0, 500) if target == "aqi" else (0, None)
        self.feats = fb.feature_columns(True, cfg.features)

    def fit(self, tab: pd.DataFrame) -> "FoldModel":
        cfg = self.cfg
        tab = tab.reset_index(drop=True)
        lab = inner_split(len(tab))
        tr, es, cal = lab == "train", lab == "es", lab == "cal"
        X = tab[self.feats]
        y, base = tab[self.ycol].to_numpy(float), tab[self.base].to_numpy(float)
        w = tail_weights(y) if cfg.tail_weights else np.ones(len(y))
        params = {**BASE_PARAMS, **cfg.params}
        best, self.selection = None, {}
        for tt in cfg.target_types:
            for obj in cfg.objectives:
                yt = _to_t(y, base, tt)
                m = lgb.LGBMRegressor(**{**params, "objective": obj})
                m.fit(X[tr], yt[tr], sample_weight=w[tr], eval_set=[(X[es], yt[es])], eval_metric="l1",
                      callbacks=[lgb.early_stopping(150, verbose=False)])
                mae = mean_absolute_error(y[es], _from_t(m.predict(X[es]), base[es], tt, self.clip))
                self.selection[f"{tt}|{obj}"] = round(float(mae), 3)
                if best is None or mae < best[0]:
                    best = (mae, tt, obj, m)
        _, self.tt, self.obj, self.lgbm = best
        if cfg.rf_weight > 0:
            yt = _to_t(y, base, self.tt)
            self.rf = make_pipeline(SimpleImputer(strategy="median"),
                                    RandomForestRegressor(n_estimators=300, min_samples_leaf=3, max_features=0.5,
                                                          n_jobs=-1, random_state=SEED))
            self.rf.fit(X[tr | es], yt[tr | es], randomforestregressor__sample_weight=w[tr | es])
        # conformal + residuals on the most recent (calibration) slice
        cw = (es | cal) if cfg.cal_window == "es+cal" else cal
        pc = self.predict_point(tab[cw])
        dates = tab.loc[cw, "target_date"]
        self.calib = fit_conformal(y[cw], pc, pd.DatetimeIndex(dates))
        self.cal_resid = {"all": y[cw] - pc}
        seasons = np.array([season_of(d) for d in dates])
        for s in ("winter", "other"):
            self.cal_resid[s] = self.cal_resid["all"][seasons == s] if (seasons == s).sum() >= 30 else self.cal_resid["all"]
        # exceedance classifiers (AQI only)
        self.cls = {}
        if cfg.classifiers and self.target == "aqi":
            for t in THRESHOLDS:
                yb = (y >= t).astype(int)
                if yb[tr].sum() < 10 or yb[es].sum() < 2:
                    continue
                c = lgb.LGBMClassifier(**{**params, "objective": "binary", "is_unbalance": True})
                c.fit(X[tr], yb[tr], eval_set=[(X[es], yb[es])], eval_metric="binary_logloss",
                      callbacks=[lgb.early_stopping(150, verbose=False)])
                self.cls[t] = c
        self.q = {}
        if cfg.quantiles:
            for a in (0.05, 0.95):
                qm = lgb.LGBMRegressor(**{**params, "objective": "quantile", "alpha": a})
                qm.fit(X[tr], y[tr], eval_set=[(X[es], y[es])], callbacks=[lgb.early_stopping(150, verbose=False)])
                self.q[a] = qm
        return self

    def predict_point(self, tab: pd.DataFrame) -> np.ndarray:
        X, base = tab[self.feats], tab[self.base].to_numpy(float)
        p = _from_t(self.lgbm.predict(X), base, self.tt, self.clip)
        if self.cfg.rf_weight > 0:
            prf = _from_t(self.rf.predict(X), base, self.tt, self.clip)
            p = (1 - self.cfg.rf_weight) * p + self.cfg.rf_weight * prf
        return p

    def predict(self, tab: pd.DataFrame) -> pd.DataFrame:
        p = self.predict_point(tab)
        out = pd.DataFrame({"anchor": tab["anchor"].values, "target_date": tab["target_date"].values,
                            "actual": tab[self.ycol].values, "persistence": tab[self.base].values, "pred": p})
        lohi = [interval(v, d, self.calib, self.clip) for v, d in zip(p, out["target_date"])]
        out["lower"], out["upper"] = [a for a, _ in lohi], [b for _, b in lohi]
        if self.target == "aqi":
            for t in THRESHOLDS:
                res = [self.cal_resid[season_of(d)] for d in out["target_date"]]
                out[f"pr_{t}"] = [float((pv + r >= t).mean()) for pv, r in zip(p, res)]
                out[f"pc_{t}"] = self.cls[t].predict_proba(tab[self.feats])[:, 1] if t in self.cls else np.nan
        for a, m in self.q.items():
            out[f"q{int(a * 100):02d}"] = m.predict(tab[self.feats])
        return out


def run(configs: list[Config], winters: list[int], table: pd.DataFrame, target: str = "aqi",
        table_archived: pd.DataFrame | None = None, log=print) -> pd.DataFrame:
    """Walk-forward predictions for every (config, winter)."""
    ycol, bcol = ("y_aqi", "base_aqi") if target == "aqi" else ("y_pm25", "base_pm25")
    tab = table[table[ycol].notna() & table[bcol].notna()].sort_values("anchor").reset_index(drop=True)
    rows = []
    for cfg in configs:
        for wy in winters:
            cutoff = pd.Timestamp(wy, 10, 1)
            train = tab[tab["target_date"] < cutoff]
            test = tab[winter_mask(tab["target_date"], wy)]
            fm = FoldModel(cfg, target).fit(train)
            pr = fm.predict(test)
            pr["config"], pr["winter"], pr["target_type"] = cfg.name, winter_label(wy), f"{fm.tt}|{fm.obj}"
            pr["weather"] = "observed_weather"
            rows.append(pr)
            if table_archived is not None:
                ta = table_archived.set_index("anchor").reindex(test["anchor"]).reset_index()
                ok = ta[["wx_temp_mean", "wx_wind_mean"]].notna().all(axis=1).to_numpy()
                if ok.sum() > 0:
                    pa = fm.predict(ta[ok].assign(**{ycol: test[ycol].values[ok], bcol: test[bcol].values[ok]}))
                    pa["config"], pa["winter"], pa["target_type"] = cfg.name, winter_label(wy), f"{fm.tt}|{fm.obj}"
                    pa["weather"] = "archived_forecast"
                    rows.append(pa)
            mae = np.mean(np.abs(pr.pred - pr.actual))
            log(f"  [{cfg.name}] {winter_label(wy)}: n={len(pr)} MAE={mae:.1f} ({fm.tt}|{fm.obj})")
    return pd.concat(rows, ignore_index=True)


# ---------------- metrics ----------------

def event_counts(actual, forecast_event, thr) -> dict:
    a = np.asarray(actual, float) >= thr
    f = np.asarray(forecast_event, bool)
    return {"events": int(a.sum()), "hits": int((a & f).sum()), "misses": int((a & ~f).sum()),
            "false_alarms": int((~a & f).sum()), "alarms": int(f.sum())}


def summarize(df: pd.DataFrame, prob_thresholds: dict | None = None, prob_col: str = "pr") -> dict:
    """Per-winter metrics for one config/weather slice."""
    out = {}
    for w, g in df.groupby("winter", sort=True):
        e = g.pred - g.actual
        d = {"n": int(len(g)), "mae": round(float(e.abs().mean()), 2), "rmse": round(float(np.sqrt((e ** 2).mean())), 2),
             "bias": round(float(e.mean()), 2), "bias_pct": round(float(100 * e.sum() / g.actual.sum()), 1),
             "mae_persistence": round(float((g.persistence - g.actual).abs().mean()), 2),
             "coverage_90": round(float(((g.actual >= g.lower) & (g.actual <= g.upper)).mean()), 3)}
        d["skill_vs_persistence"] = round(1 - d["mae"] / d["mae_persistence"], 3)
        for t in THRESHOLDS:
            d[f"point_ge_{t}"] = event_counts(g.actual, g.pred >= t, t)
            d[f"persistence_ge_{t}"] = event_counts(g.actual, g.persistence >= t, t)
            if prob_thresholds and t in prob_thresholds and f"{prob_col}_{t}" in g:
                d[f"prob_ge_{t}"] = event_counts(g.actual, g[f"{prob_col}_{t}"] >= prob_thresholds[t], t)
        out[w] = d
    return out


def pooled(df: pd.DataFrame, t: int, col: str, p: float) -> dict:
    return event_counts(df.actual, df[col] >= p, t)


def tune_prob_threshold(df: pd.DataFrame, t: int, col: str, recall_target: float) -> dict:
    """Largest probability cut-off whose pooled recall >= target (fewest false alarms at that recall)."""
    best = None
    for p in np.round(np.arange(0.02, 0.96, 0.01), 2):
        c = pooled(df, t, col, p)
        if c["events"] == 0:
            continue
        rec = c["hits"] / c["events"]
        if rec >= recall_target:
            best = {"p": float(p), **c, "recall": round(rec, 3)}
    return best or {"p": 0.02, **pooled(df, t, col, 0.02)}


def brier(df: pd.DataFrame, t: int, col: str) -> float:
    m = df[col].notna()
    return round(float(((df.loc[m, col] - (df.loc[m, "actual"] >= t)) ** 2).mean()), 4)
