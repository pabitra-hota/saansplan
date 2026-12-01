"""Predicted GRAP threshold risk from a forecast AQI and its interval. NEVER official activation."""
from __future__ import annotations

from config.settings import load_json
from saansplan.data.validator import validate_aqi

PREDICTED_LABEL = "predicted_risk_not_official"


def stage_for_aqi(aqi: float) -> int:
    """Delhi GRAP bands: <=200 -> 0, 201-300 -> I, 301-400 -> II, 401-450 -> III, >450 -> IV."""
    a = round(validate_aqi(aqi))
    for s in load_json("grap_policy.json")["stages"]:
        if s["aqi_min"] <= a <= s["aqi_max"]:
            return s["stage"]
    raise AssertionError(a)


def stage_name(stage: int) -> str:
    return next(s["name"] for s in load_json("grap_policy.json")["stages"] if s["stage"] == stage)


def stage_entry_aqi(stage: int) -> int | None:
    if stage == 0:
        return None
    return next(s["aqi_min"] for s in load_json("grap_policy.json")["stages"] if s["stage"] == stage)


def lead_time_text(issue_date: str, target_date: str, horizon_days: int) -> str:
    """Wording is relative to the issue date; horizon_days counts from the last observation."""
    from datetime import date
    gap = (date.fromisoformat(target_date) - date.fromisoformat(issue_date)).days
    when = "tomorrow" if gap == 1 else f"in {gap} days"
    obs = "" if horizon_days == gap else f"; {horizon_days} days after the latest observation"
    return f"{when} ({target_date}), issued {issue_date} 18:00 IST, ~{gap} day lead (daily resolution{obs})"


def grap_risk(point: float, lower: float, upper: float, issue_date: str, target_date: str, horizon_days: int,
              prob_watch_stages: list[int] | None = None) -> dict:
    """prob_watch_stages: stages flagged by the exceedance-probability rule (v2). When given, they define the
    watch stages so the headline and the alerts always agree; the interval-touch stages are kept for reference."""
    ps, ls, us = stage_for_aqi(point), stage_for_aqi(lower), stage_for_aqi(upper)
    touched = list(range(ls, us + 1))
    watch = [s for s in touched if s > ps] if prob_watch_stages is None else sorted(s for s in prob_watch_stages if s > ps)
    pol = load_json("grap_policy.json")
    if ps == 0 and not watch:
        headline = "Below GRAP Stage I thresholds likely."
    else:
        headline = (f"GRAP {stage_name(ps).split(' - ')[0]} risk" if ps > 0 else "Below Stage I likely")
        if watch:
            headline += f", {stage_name(max(watch)).split(' - ')[0]} watch"
        headline += "."
    return {
        "type": PREDICTED_LABEL, "is_official": False,
        "predicted_stage": ps, "predicted_stage_name": stage_name(ps),
        "stages_in_interval": touched, "watch_stages": watch,
        "headline": headline,
        "lead_time": {"horizon_days": horizon_days, "issue_date": issue_date, "target_date": target_date,
                      "text": lead_time_text(issue_date, target_date, horizon_days)},
        "wording": ("Predicted threshold risk only. If such levels occur, they may lead authorities to consider "
                    "GRAP measures; official decisions are published by CAQM."),
        "source_url": pol["source_url"], "policy_verified_by_human": pol["verified_by_human"],
    }


def ladder() -> list[dict]:
    return [{"stage": s["stage"], "name": s["name"], "aqi_min": s["aqi_min"], "aqi_max": s["aqi_max"],
             "summary": s["summary"]} for s in load_json("grap_policy.json")["stages"]]
