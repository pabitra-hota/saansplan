"""Confidence-gated threshold alerts. AQI and PM2.5 thresholds are separate and never mixed.

Event definition: value >= threshold.
- WARNING     : whole interval at/above threshold (lower >= threshold)
- WATCH       : interval overlaps threshold (lower < threshold <= upper)
- NO_CROSSING : upper bound below threshold
"""
from __future__ import annotations

from datetime import date

from saansplan.data.validator import ValidationError

AQI_RANGE = (101, 500)
PM25_RANGE = (1, 1000)


def validate_threshold(metric: str, threshold: float) -> float:
    if metric == "aqi":
        if not (AQI_RANGE[0] <= threshold <= AQI_RANGE[1]):
            raise ValidationError(f"AQI threshold must be within {AQI_RANGE[0]}-{AQI_RANGE[1]}")
    elif metric == "pm25":
        if not (PM25_RANGE[0] <= threshold <= PM25_RANGE[1]):
            raise ValidationError(f"PM2.5 threshold (µg/m³) must be within {PM25_RANGE[0]}-{PM25_RANGE[1]}")
    else:
        raise ValidationError("metric must be 'aqi' or 'pm25'")
    return float(threshold)


def alert_status(lower: float, upper: float, threshold: float) -> str:
    if lower >= threshold:
        return "WARNING"
    if upper >= threshold:
        return "WATCH"
    return "NO_CROSSING"


def data_warnings(last_observation: date | None, issue_date: date, max_age_days: int = 2) -> list[str]:
    w = []
    if last_observation is None:
        w.append("MISSING_DATA: no recent observation available")
        return w
    age = (issue_date - last_observation).days
    if age > max_age_days:
        w.append(f"STALE_DATA: latest observation is {age} days old (limit {max_age_days})")
    return w


def check(metric: str, threshold: float, point: float, lower: float, upper: float,
          unit: str, last_observation: date | None = None, issue_date: date | None = None) -> dict:
    threshold = validate_threshold(metric, threshold)
    status = alert_status(lower, upper, threshold)
    rng = f"{lower:.0f}-{upper:.0f} {unit}".strip()
    reason = {
        "WARNING": f"The whole 90% interval ({rng}) is at or above {threshold:.0f}.",
        "WATCH": f"The 90% interval ({rng}) overlaps {threshold:.0f}; crossing is possible but not certain.",
        "NO_CROSSING": f"The upper bound ({upper:.0f}) is below {threshold:.0f}.",
    }[status]
    warn = data_warnings(last_observation, issue_date) if issue_date else []
    return {"metric": metric, "threshold": threshold, "unit": unit, "status": status, "reason": reason,
            "point": round(point, 1), "lower": round(lower, 1), "upper": round(upper, 1), "warnings": warn,
            "is_official": False}


DEFAULT_WATCH_P = 0.2      # for thresholds without a tuned cut-off
WARNING_P = 0.5            # "more likely than not"


def prob_alert(p: float | None, watch_p: float | None = None) -> dict:
    """Probability rule. WATCH cut-offs were tuned on the selection winters (2019-20..2022-23) to catch
    >= 85% of AQI>300 and >= 75% of AQI>400/450 days with the fewest false alarms."""
    if p is None:
        return {"status": "NO_CROSSING", "reason": "no probability available", "watch_cutoff": None}
    w = DEFAULT_WATCH_P if watch_p is None else watch_p
    warn = max(WARNING_P, w)
    if p >= warn:
        st, why = "WARNING", f"Estimated probability {p:.0%} is at least {warn:.0%}."
    elif p >= w:
        st, why = "WATCH", f"Estimated probability {p:.0%} is above the watch cut-off {w:.0%} (tuned to catch severe days)."
    else:
        st, why = "NO_CROSSING", f"Estimated probability {p:.0%} is below the watch cut-off {w:.0%}."
    return {"status": st, "reason": why, "watch_cutoff": round(w, 2)}
