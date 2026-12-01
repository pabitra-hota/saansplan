"""Deterministic tools used by all agents (and exposed to Gemini function calling)."""
from __future__ import annotations

import json
from datetime import date, datetime
from functools import lru_cache

from config.settings import OUTPUTS_DIR, load_json
from saansplan.decision import alerts as al
from saansplan.decision.aqi import aqi_category
from saansplan.decision.grap_engine import ladder
from saansplan.decision.grap_status import official_status

PERSONA_ALIASES = {
    "citizen": "citizen", "student": "student", "school": "student", "student/school": "student",
    "elderly": "elderly", "sensitive": "elderly", "elderly/sensitive": "elderly", "athlete": "athlete",
    "outdoor_worker": "outdoor_worker", "outdoor worker": "outdoor_worker", "worker": "outdoor_worker",
    "construction": "construction_business", "construction_business": "construction_business",
    "construction business": "construction_business", "authority": "authority",
}


def norm_persona(p: str | None) -> str:
    return PERSONA_ALIASES.get((p or "citizen").strip().lower(), "citizen")


@lru_cache(maxsize=64)
def _forecast_cached(issue_date: str | None, day_key: str) -> dict:
    from saansplan.forecast.predict import forecast, strip_internal
    return strip_internal(forecast("delhi", issue_date))


def full_forecast(issue_date: str | None = None) -> dict:
    return _forecast_cached(issue_date, date.today().isoformat() + str(datetime.now().hour))


def get_forecast(location: str = "delhi", issue_date: str | None = None) -> dict:
    """Next-day AQI and PM2.5 forecast for Delhi with 90% interval, category, confidence and mode."""
    f = full_forecast(issue_date)
    keep = ("mode", "issue_date", "target_date", "horizon_days", "last_observation_time", "weather_eval_type", "warnings")
    out = {k: f[k] for k in keep}
    out["aqi"] = {k: f["aqi"].get(k) for k in ("point", "lower", "upper", "category", "confidence", "exceedance_probability")}
    out["pm25"] = {k: f["pm25"][k] for k in ("point", "lower", "upper", "category", "unit")}
    if "actual" in f:
        out["actual"] = f["actual"]
    return out


def get_grap_risk(issue_date: str | None = None) -> dict:
    """Predicted GRAP threshold risk (NOT official) plus the official status if entered."""
    f = full_forecast(issue_date)
    r = f["grap_risk"]
    return {"predicted": {k: r[k] for k in ("predicted_stage", "predicted_stage_name", "stages_in_interval",
                                            "watch_stages", "headline", "lead_time", "wording", "is_official")},
            "official": official_status(), "source_url": r["source_url"],
            "exceedance_probability": f["aqi"].get("exceedance_probability"),
            "alert": {k: f["alert_status"]["primary"].get(k) for k in ("status", "threshold", "probability", "label")}}


def check_alert(metric: str = "aqi", threshold: float = 301, issue_date: str | None = None) -> dict:
    """Check whether the forecast crosses a threshold. metric 'aqi' (101-500) or 'pm25' (µg/m³)."""
    f = full_forecast(issue_date)
    fc = f["aqi"] if metric == "aqi" else f["pm25"]
    return al.check(metric, float(threshold), fc["point"], fc["lower"], fc["upper"], fc["unit"])


def get_drivers(issue_date: str | None = None) -> dict:
    """Top SHAP drivers of the AQI forecast (explains the model, not pollution sources)."""
    return full_forecast(issue_date).get("drivers", {"available": False})


def get_weather(issue_date: str | None = None) -> dict:
    """Weather for the target day incl. Air-Clearing Power (ventilation coefficient)."""
    f = full_forecast(issue_date)
    return {"weather": f["weather"], "weather_source": f["weather_source"], "weather_eval_type": f["weather_eval_type"]}


@lru_cache(maxsize=1)
def _evaluation() -> dict:
    p = OUTPUTS_DIR / "evaluation.json"
    return json.loads(p.read_text()) if p.exists() else {}


def get_metrics() -> dict:
    """Model test-set performance vs baselines (MAE, skill vs persistence, GRAP recall, interval coverage)."""
    ev = _evaluation()
    if not ev:
        return {"available": False}
    m = ev["models"]
    out = {"test_period": ev["test_period"], "sample_count": ev["sample_count"]}
    for t in ("aqi", "pm25"):
        out[t] = {k: {"mae": m[t][k].get("mae"), "skill_vs_persistence": m[t][k].get("skill_vs_persistence")}
                  for k in ("lightgbm", "persistence", "random_forest", "cams_raw", "lightgbm_archived_forecast_weather")}
        out[t]["interval_coverage"] = ev["interval_coverage"][t]["empirical"]
    out["grap_recall"] = {r["threshold"]: {"lightgbm": r["lightgbm"]["recall"], "persistence": r["persistence"]["recall"]}
                          for r in ev["thresholds"]}
    bm = ev.get("benchmark")
    if bm:
        out["walk_forward_vs_aqews"] = bm.get("comparison")
    return out


def _level(category: str) -> str:
    lv = load_json("health_advice.json")["levels"]
    return next((k for k, cats in lv.items() if category in cats), "high")


def get_health_advice(category: str, persona: str = "citizen", language: str = "en") -> dict:
    """General, non-medical health guidance from config (CPCB wording) for an AQI category and persona."""
    h = load_json("health_advice.json")
    lang = "hi" if language == "hi" else "en"
    p = norm_persona(persona)
    lvl = _level(category)
    return {"category": category, "persona": p, "level": lvl,
            "health_impact": h["categories"].get(category, {}).get(lang),
            "actions": h["personas"][p][lvl][lang], "see_doctor_if": h["see_doctor_if"][lang],
            "source": h["source"], "source_url": h["source_url"], "verified_by_human": False}


def get_grap_policy(stage: int | None = None) -> dict:
    """GRAP stage text from config/grap_policy.json (stage 0-4, or all stages)."""
    pol = load_json("grap_policy.json")
    stages = pol["stages"] if stage is None else [s for s in pol["stages"] if s["stage"] == int(stage)]
    return {"stages": stages, "source_url": pol["source_url"], "policy_revision": pol["policy_revision"],
            "verified_by_human": pol["verified_by_human"], "disclaimer": pol["disclaimer"]}


def get_best_window(duration_hours: int = 2) -> dict:
    """Relatively lower-PM2.5 window in the next 24 h from the CAMS hourly forecast (external model)."""
    from saansplan.decision.exposure_window import exposure_from_cams
    from saansplan.weather import openmeteo as om
    loc = next(l for l in load_json("locations.json")["locations"] if l["id"] == "delhi")
    res = exposure_from_cams(om.live_cams_hourly(loc["lat"], loc["lon"]), int(duration_hours))
    res.pop("hourly", None)
    return res


def get_news(language: str = "en") -> dict:
    """Recent Delhi AQI / GRAP / IMD news headlines (Google News RSS) with links."""
    from saansplan.agents.news import fetch_news
    return fetch_news(language)


GEMINI_TOOLS = [get_forecast, get_grap_risk, check_alert, get_drivers, get_weather, get_metrics,
                get_health_advice, get_grap_policy, get_best_window, get_news]


class ToolRecorder:
    """Wraps tools so every output in a request is recorded (for grounding + tools_used)."""

    def __init__(self, issue_date: str | None = None):
        self.calls: list[dict] = []
        self.issue_date = issue_date

    def wrap(self, fn):
        rec = self

        def wrapper(*args, **kwargs):
            if "issue_date" in fn.__code__.co_varnames and kwargs.get("issue_date") in (None, "") and rec.issue_date:
                kwargs["issue_date"] = rec.issue_date
            try:
                out = fn(*args, **kwargs)
            except Exception as e:
                out = {"error": str(e)}
            rec.calls.append({"tool": fn.__name__, "args": kwargs, "output": out})
            return out
        wrapper.__name__ = fn.__name__
        wrapper.__doc__ = fn.__doc__
        wrapper.__annotations__ = fn.__annotations__
        wrapper.__wrapped__ = fn
        import inspect
        wrapper.__signature__ = inspect.signature(fn)
        return wrapper

    def call(self, fn, **kwargs):
        return self.wrap(fn)(**kwargs)

    def outputs(self):
        return [c["output"] for c in self.calls]

    def names(self):
        return list(dict.fromkeys(c["tool"] for c in self.calls))
