"""Split-conformal intervals from absolute calibration errors.

Method: q = the ceil((n+1)(1-alpha))/n empirical quantile of |y - y_hat| on the calibration slice
(chronologically after validation, before test). Season-Mondrian: separate q for winter targets
(Oct-Feb) and the rest, because Delhi errors are much larger in winter; falls back to the pooled q
if a season has fewer than 30 calibration points.

Confidence label = interval width / point forecast: < 0.25 High, 0.25-0.5 Medium, > 0.5 Low.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from config.settings import CONFIDENCE_RULE, CONFORMAL_ALPHA

WINTER_MONTHS = {10, 11, 12, 1, 2}
MIN_SEASON_N = 30


def season_of(d) -> str:
    return "winter" if pd.Timestamp(d).month in WINTER_MONTHS else "other"


def conformal_quantile(abs_errors, alpha: float = CONFORMAL_ALPHA) -> float:
    e = np.sort(np.asarray(abs_errors, dtype=float)[~np.isnan(abs_errors)])
    n = len(e)
    if n == 0:
        raise ValueError("no calibration residuals")
    k = math.ceil((n + 1) * (1 - alpha))
    if k > n:
        return float("inf")
    return float(e[k - 1])


def fit_conformal(y, pred, target_dates, alpha: float = CONFORMAL_ALPHA) -> dict:
    y, pred = np.asarray(y, float), np.asarray(pred, float)
    err = np.abs(y - pred)
    seasons = np.array([season_of(d) for d in target_dates])
    q = {"all": conformal_quantile(err, alpha)}
    n = {"all": int(len(err))}
    for s in ("winter", "other"):
        m = seasons == s
        n[s] = int(m.sum())
        q[s] = conformal_quantile(err[m], alpha) if m.sum() >= MIN_SEASON_N else q["all"]
    return {"method": "split-conformal, absolute errors, season-Mondrian (winter=Oct-Feb)",
            "alpha": alpha, "coverage_target": 1 - alpha, "q": q, "n": n,
            "residuals_abs": [round(float(v), 3) for v in err]}


def interval(point: float, target_date, calib: dict, clip=(0, None)) -> tuple[float, float]:
    q = calib["q"].get(season_of(target_date), calib["q"]["all"])
    lo, hi = point - q, point + q
    lo = max(lo, clip[0]) if clip[0] is not None else lo
    hi = min(hi, clip[1]) if clip[1] is not None else hi
    return float(lo), float(hi)


def confidence_label(point: float, lower: float, upper: float) -> str:
    if point is None or point <= 0:
        return "Low"
    r = (upper - lower) / point
    if r < CONFIDENCE_RULE["high_below"]:
        return "High"
    if r <= CONFIDENCE_RULE["medium_upto"]:
        return "Medium"
    return "Low"
