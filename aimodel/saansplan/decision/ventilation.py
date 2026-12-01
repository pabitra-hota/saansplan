"""Air-Clearing Power (ventilation coefficient) = BLH (m) x wind speed (m/s).
Approximate, configurable indicator; bands from config/ventilation.json."""
from __future__ import annotations

import math

from config.settings import load_json


def kmh_to_ms(kmh: float) -> float:
    return kmh / 3.6


def ventilation_coefficient(blh_m: float | None, wind_kmh: float | None) -> float | None:
    if blh_m is None or wind_kmh is None:
        return None
    try:
        if math.isnan(blh_m) or math.isnan(wind_kmh):
            return None
    except TypeError:
        return None
    return float(blh_m) * kmh_to_ms(float(wind_kmh))


def ventilation_band(vc: float | None) -> str | None:
    if vc is None:
        return None
    cfg = load_json("ventilation.json")
    if vc < cfg["poor_below"]:
        return "Poor"
    if vc <= cfg["fair_upper"]:
        return "Fair"
    return "Good"


def describe(blh_m, wind_kmh) -> dict:
    vc = ventilation_coefficient(blh_m, wind_kmh)
    cfg = load_json("ventilation.json")
    return {"value": None if vc is None else round(vc), "unit": cfg["unit"], "band": ventilation_band(vc),
            "label": cfg["label"], "note": cfg["note"]}
