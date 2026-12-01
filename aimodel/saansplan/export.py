"""JSON exports for a frontend / offline demo backup (outputs/*.json)."""
from __future__ import annotations

import json
from datetime import datetime

import pandas as pd

from config.settings import OUTPUTS_DIR, STATION_DAILY_CSV, load_json
from saansplan.agents import advisor, briefing, chat, llm, policy
from saansplan.forecast import predict as P
from saansplan.forecast.modes import build_replay_index


def _clean(o):
    import math
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_clean(v) for v in o]
    if isinstance(o, float) and (math.isnan(o) or math.isinf(o)):
        return None
    return o


def _weather_hourly(f: dict) -> list[dict]:
    try:
        wx = P.live_weather_hourly() if f["mode"] == "live_model" else None
    except Exception:
        wx = None
    if wx is None:
        return []
    from saansplan.decision.ventilation import ventilation_coefficient
    wx = wx.copy()
    wx["time"] = wx["time"].dt.tz_localize(None)
    d = pd.Timestamp(f["target_date"])
    sel = wx[(wx.time >= d - pd.Timedelta(hours=6)) & (wx.time < d + pd.Timedelta(days=1))]
    return [{"time": r.time.isoformat(), "temperature_c": r.temperature_2m, "wind_kmh": r.wind_speed_10m,
             "blh_m": r.boundary_layer_height, "humidity_pct": r.relative_humidity_2m, "precip_mm": r.precipitation,
             "air_clearing_power": None if (v := ventilation_coefficient(r.boundary_layer_height, r.wind_speed_10m)) is None else round(v)}
            for r in sel.itertuples()]


def forecast_export(issue_date: str | None = None) -> dict:
    f = P.strip_internal(P.forecast("delhi", issue_date))
    city = P.load_city()
    anchor = pd.Timestamp(f["issue_date"]) if f["mode"] == "historical_replay" else pd.Timestamp(f["last_observation_time"][:10])
    today_pm = city.loc[city.date == anchor, "pm25"]
    st = pd.read_csv(STATION_DAILY_CSV, parse_dates=["date"])
    locs = []
    for l in load_json("locations.json")["locations"]:
        entry = {"id": l["id"], "name": l["name"], "type": l["type"], "coordinates": [l["lon"], l["lat"]]}
        if l["id"] == "delhi":
            entry.update({
                "today": None if today_pm.empty or pd.isna(today_pm.iloc[0]) else round(float(today_pm.iloc[0]), 1),
                "tomorrow": f["pm25"]["point"],
                "forecast": {"aqi": {k: f["aqi"][k] for k in ("point", "lower", "upper", "category", "confidence", "color")},
                             "pm25": {k: f["pm25"][k] for k in ("point", "lower", "upper", "category", "confidence")},
                             "grap_risk": f["grap_risk"], "alert_status": f["alert_status"]["primary"]},
                "weather": f["weather"], "weather_hourly": _weather_hourly(f),
                "drivers": f.get("drivers", {}).get("top", []),
                "data_freshness": {"last_observation_time": f["last_observation_time"], "mode": f["mode"],
                                   "warnings": f["warnings"]},
            })
            if "actual" in f:
                entry["actual"] = f["actual"]
        else:
            s = st[(st.station_id == l["id"]) & (st.date == anchor)]
            today = None if s.empty or pd.isna(s.pm25.iloc[0]) else round(float(s.pm25.iloc[0]), 1)
            last = st[(st.station_id == l["id"]) & st.pm25.notna()].date.max()
            entry.update({"today": today, "tomorrow": None, "forecast": None,
                          "data_freshness": {"last_observation_date": str(last.date()) if pd.notna(last) else None,
                                             "note": "Station data covers 2024-2025 only; no station-level model (tomorrow=null)."}})
        locs.append(entry)
    return _clean({"generated_at": datetime.now().isoformat(timespec="seconds"), "mode": f["mode"],
                   "issue_date": f["issue_date"], "target_date": f["target_date"], "model_version": f["model_version"],
                   "provenance": {k: f[k] for k in ("issue_time", "last_observation_time", "data_source", "weather_source", "weather_eval_type")},
                   "locations": locs})


def demo_agents(issue_date: str) -> dict:
    prev = llm.FORCE_FALLBACK
    llm.FORCE_FALLBACK = True
    try:
        routine = [{"label": "Morning walk", "time": "07:00"}, {"label": "School commute", "time": "08:00"},
                   {"label": "Evening cricket", "time": "17:30"}]
        out = {"issue_date": issue_date, "note": "Rule-based fallback outputs (generated_by=fallback) for offline demos.",
               "briefing_citizen_en": briefing.run("citizen", "en", issue_date),
               "briefing_authority_en": briefing.run("authority", "en", issue_date),
               "briefing_citizen_hi": briefing.run("citizen", "hi", issue_date),
               "policy_en": policy.run("What measures apply at GRAP Stage III?", "en"),
               "policy_hi": policy.run("चरण IV में क्या होता है?", "hi"),
               "advisor_student_en": advisor.run("student", "en", routine, issue_date),
               "advisor_elderly_hi": advisor.run("elderly", "hi", routine, issue_date),
               "chat_en": chat.run("Why is tomorrow so bad, and could GRAP Stage III come in?", "en", [], issue_date),
               "chat_hi": chat.run("कल हवा कैसी रहेगी?", "hi", [], issue_date)}
    finally:
        llm.FORCE_FALLBACK = prev
    return _clean(out)


def run() -> None:
    idx = build_replay_index()
    live = forecast_export(None)
    (OUTPUTS_DIR / "forecast.json").write_text(json.dumps(live, indent=2, ensure_ascii=False))
    rep = forecast_export(idx["default_issue_date"])
    (OUTPUTS_DIR / "forecast_replay_default.json").write_text(json.dumps(rep, indent=2, ensure_ascii=False))
    (OUTPUTS_DIR / "demo_agents.json").write_text(json.dumps(demo_agents(idx["default_issue_date"]), indent=2, ensure_ascii=False, default=str))
    print(f"exports: forecast.json (mode={live['mode']}, target {live['target_date']}), forecast_replay_default.json "
          f"(issue {rep['issue_date']}), replay_index.json ({idx['count']} dates), demo_agents.json")
