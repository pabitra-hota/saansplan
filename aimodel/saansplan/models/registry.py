"""Model bundle save/load. A bundle is a dict persisted with joblib."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from config.settings import MODELS_DIR

REQUIRED_KEYS = ["model", "algorithm", "features", "target", "target_type", "horizon_days", "training_cutoff",
                 "calibration", "metrics", "locations", "units", "version"]


def bundle_path(target: str, horizon: int, variant: str = "main") -> Path:
    suffix = "" if variant == "main" else f"_{variant}"
    return MODELS_DIR / f"{target}_h{horizon}{suffix}.pkl"


def save_bundle(bundle: dict, target: str, horizon: int, variant: str = "main") -> Path:
    missing = [k for k in REQUIRED_KEYS if k not in bundle]
    if missing:
        raise ValueError(f"bundle missing {missing}")
    if bundle["model"] is None:
        raise ValueError("refusing to save a placeholder model")
    p = bundle_path(target, horizon, variant)
    joblib.dump(bundle, p)
    load_bundle.cache_clear()
    return p


@lru_cache(maxsize=32)
def load_bundle(target: str, horizon: int, variant: str = "main") -> dict:
    p = bundle_path(target, horizon, variant)
    if not p.exists():
        raise FileNotFoundError(f"model bundle not found: {p.name}. Run scripts/train.py")
    return joblib.load(p)


def available_horizons(target: str = "aqi") -> list[int]:
    return sorted(int(p.stem.split("_h")[1]) for p in MODELS_DIR.glob(f"{target}_h*.pkl") if p.stem.split("_h")[1].isdigit())


def predict_with_bundle(bundle: dict, X: pd.DataFrame) -> np.ndarray:
    """Point prediction in the target's natural units, applying the target transform."""
    if "fold_model" in bundle:                      # v2 bundles: ensemble/selection handled by FoldModel
        return bundle["fold_model"].predict_point(X)
    Xo = X[bundle["features"]]
    raw = bundle["model"].predict(Xo)
    if bundle["target_type"] == "change":
        base = X[bundle["base_column"]].to_numpy(dtype=float)
        out = np.expm1(np.log1p(base) + raw)
    else:
        out = raw
    lo, hi = bundle.get("clip", (0, None))
    return np.clip(out, lo, hi)


def write_metadata(meta: dict) -> None:
    (MODELS_DIR / "model_metadata.json").write_text(json.dumps(meta, indent=2, default=str))


def exceedance_probability(bundle: dict, X: pd.DataFrame, point: float, target_date, threshold: float) -> float | None:
    """P(value >= threshold) for one row. 'classifier' uses the LightGBM exceedance classifier when one exists
    for that threshold; otherwise (and for 'residual_cdf') the empirical distribution of signed calibration
    residuals (season-specific) around the point forecast."""
    fm = bundle.get("fold_model")
    if fm is None:
        return None
    from saansplan.forecast.uncertainty import season_of
    method = bundle.get("exceedance", {}).get("method", "residual_cdf")
    if method == "classifier" and int(threshold) in getattr(fm, "cls", {}):
        return float(fm.cls[int(threshold)].predict_proba(X[fm.feats])[:, 1][0])
    r = fm.cal_resid.get(season_of(target_date), fm.cal_resid["all"])
    return float(np.mean(point + np.asarray(r) >= threshold))
