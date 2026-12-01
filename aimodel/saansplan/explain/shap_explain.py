"""SHAP TreeExplainer drivers for a single forecast. SHAP explains the MODEL's reasoning;
it does NOT identify pollution sources."""
from __future__ import annotations

from functools import lru_cache

import numpy as np
import pandas as pd
import shap

DISCLAIMER = "Drivers explain the model's forecast (SHAP); they are not source attribution."

LABELS = {  # feature -> (label if it pushes UP, label if it pushes DOWN)
    "wx_wind_mean": ("Low wind tomorrow", "Stronger wind tomorrow"),
    "wx_wind_min": ("Calm spells tomorrow", "No calm spells tomorrow"),
    "wx_wind_max": ("Weak peak winds tomorrow", "Gusty winds tomorrow"),
    "wx_blh_mean": ("Shallow mixing layer tomorrow", "Deep mixing layer tomorrow"),
    "wx_blh_min": ("Very shallow night-time mixing layer", "Less shallow night-time mixing layer"),
    "wx_blh_max": ("Low daytime mixing height", "High daytime mixing height"),
    "wx_vent_mean": ("Poor air-clearing power", "Good air-clearing power"),
    "wx_night_wind_mean": ("Calm night ahead", "Breezy night ahead"),
    "wx_night_blh_mean": ("Shallow night-time layer", "Deeper night-time layer"),
    "wx_temp_mean": ("Temperature pattern favours build-up", "Temperature pattern favours dispersion"),
    "wx_temp_min": ("Cold night (inversion-prone)", "Mild night"),
    "wx_temp_max": ("Cool day", "Warm day"),
    "wx_rh_mean": ("Humidity pattern favours build-up", "Humidity pattern favours lower levels"),
    "wx_rh_min": ("Humid afternoon", "Dry afternoon"),
    "wx_rh_max": ("Humid night/fog-prone", "Less humid night"),
    "wx_dew_mean": ("Dew point pattern favours build-up", "Dew point pattern favours lower levels"),
    "wx_rain_sum": ("No rain to wash out pollution", "Rain expected (washout)"),
    "wx_pressure_mean": ("High pressure (stagnant air)", "Lower pressure"),
    "wx_cloud_mean": ("Cloud pattern favours build-up", "Cloud pattern favours lower levels"),
    "wx_wd_sin": ("Wind direction brings polluted air", "Wind direction brings cleaner air"),
    "wx_wd_cos": ("Wind direction brings polluted air", "Wind direction brings cleaner air"),
    "diwali_window": ("Diwali period", "Outside Diwali period"),
}


def _label(feat: str, up: bool, value) -> str:
    if feat in LABELS:
        return LABELS[feat][0 if up else 1]
    hi_lo = "High" if up else "Lower"
    if feat.startswith("aqi_lag0"):
        return f"{hi_lo} latest observed AQI"
    if feat.startswith("aqi_lag"):
        return f"{hi_lo} AQI {feat[7:]} day(s) before today"
    if feat.startswith("pm25_lag"):
        return f"{hi_lo} PM2.5 {feat[8:]} day(s) ago"
    if feat.startswith("aqi_roll") and feat.endswith("_mean"):
        return f"{hi_lo} AQI over the last {feat[8:].split('_')[0]} days"
    if feat.startswith("pm25_roll") and feat.endswith("_mean"):
        return f"{hi_lo} PM2.5 over the last {feat[9:].split('_')[0]} days"
    if feat.endswith("_std"):
        return "Volatile recent pollution" if up else "Stable recent pollution"
    if feat == "aqi_change":
        return "AQI rising today" if (value or 0) > 0 else "AQI falling today"
    if feat == "pm25_change":
        return "PM2.5 rising" if (value or 0) > 0 else "PM2.5 falling"
    if feat.startswith("cal_"):
        return "Season/time of year favours higher levels" if up else "Season/time of year favours lower levels"
    return feat


@lru_cache(maxsize=16)
def _explainer(model_id: int, model):
    return shap.TreeExplainer(model)


def explain_row(bundle: dict, X: pd.DataFrame, top: int = 6) -> dict:
    model = bundle["model"]
    feats = bundle["features"]
    ex = _explainer(id(model), model)
    sv = ex.shap_values(X[feats])
    sv = np.asarray(sv)[0]
    unit = bundle["units"]
    if bundle["target_type"] == "change":
        # contributions are in log1p-ratio space; scale to target units around the forecast (approximate)
        from saansplan.models.registry import predict_with_bundle
        point = float(predict_with_bundle(bundle, X)[0])
        scale = point + 1.0
        note = f"Contributions converted from log-change space to approximate {unit} units."
    else:
        scale, note = 1.0, None
    rows = []
    order = np.argsort(-np.abs(sv))[:top]
    for i in order:
        f = feats[i]
        val = X[f].iloc[0]
        c = float(sv[i] * scale)
        rows.append({"feature": f, "label": _label(f, c > 0, None if pd.isna(val) else float(val)),
                     "value": None if pd.isna(val) else round(float(val), 2),
                     "contribution": round(c, 1), "direction": "up" if c > 0 else "down"})
    lc = lambda t: t[0].lower() + t[1:] if not t[:3].isupper() else t
    ups = [lc(r["label"]) for r in rows if r["direction"] == "up"][:2]
    downs = [lc(r["label"]) for r in rows if r["direction"] == "down"][:2]
    sentences = []
    if ups:
        sentences.append(f"The forecast is pushed up mainly by: {' and '.join(ups)}.")
    if downs:
        sentences.append(f"Pulling it down: {' and '.join(downs)}.")
    sentences.append(DISCLAIMER)
    return {"available": True, "target": bundle["target"], "unit": unit, "top": rows,
            "sentences": sentences, "method": "SHAP TreeExplainer", "note": note, "disclaimer": DISCLAIMER}
