"""Indian National AQI helpers: categories, colours, PM2.5 sub-index."""
from __future__ import annotations

import math

from saansplan.data.validator import ValidationError

CATEGORIES = [  # (name, lo, hi, hex colour - CPCB convention)
    ("Good", 0, 50, "#00B050"),
    ("Satisfactory", 51, 100, "#92D050"),
    ("Moderate", 101, 200, "#FFFF00"),
    ("Poor", 201, 300, "#FF9900"),
    ("Very Poor", 301, 400, "#FF0000"),
    ("Severe", 401, 500, "#C00000"),
]
CATEGORY_HI = {"Good": "अच्छा", "Satisfactory": "संतोषजनक", "Moderate": "मध्यम", "Poor": "खराब",
               "Very Poor": "बहुत खराब", "Severe": "गंभीर"}

# PM2.5 (24-h, µg/m³) breakpoints -> AQI sub-index (CPCB)
PM25_BREAKPOINTS = [
    (0, 30, 0, 50), (31, 60, 51, 100), (61, 90, 101, 200),
    (91, 120, 201, 300), (121, 250, 301, 400), (251, 380, 401, 500),
]


def aqi_category(aqi: float) -> dict:
    if aqi is None or (isinstance(aqi, float) and math.isnan(aqi)):
        raise ValidationError("AQI is missing")
    if aqi < 0 or aqi > 500:
        raise ValidationError(f"AQI {aqi} outside 0-500")
    a = round(aqi)
    for name, lo, hi, colour in CATEGORIES:
        if a <= hi:
            return {"category": name, "category_hi": CATEGORY_HI[name], "color": colour, "range": [lo, hi]}
    raise AssertionError


def pm25_subindex(pm: float) -> float:
    """Linear interpolation within CPCB PM2.5 breakpoints. Values are rounded to the
    nearest µg/m³ first (breakpoints are integers). Above 380 the sub-index is capped at 500."""
    if pm is None or pm < 0:
        raise ValidationError("PM2.5 must be >= 0")
    c = round(pm)
    for clo, chi, ilo, ihi in PM25_BREAKPOINTS:
        if c <= chi:
            return ilo + (ihi - ilo) * (c - clo) / (chi - clo)
    return 500.0


def pm25_category(pm: float) -> dict:
    return aqi_category(pm25_subindex(pm))
