"""Health & Routine advisor: {persona, language, routine:[{label,time}]} ->
{verdict, day_plan:[{time,label,advice}], health_notes, see_doctor_if, sources}.
No medicines, doses or diagnoses: advice text comes from config/health_advice.json."""
from __future__ import annotations

import re

import pandas as pd

from config.settings import load_json
from saansplan.agents import llm
from saansplan.agents.common import CAT_HI, SAFETY_SYSTEM, envelope, lang_instruction
from saansplan.agents.tools import ToolRecorder, full_forecast, get_health_advice, norm_persona
from saansplan.weather import openmeteo as om

OUTDOOR_HINTS = ("walk", "run", "jog", "play", "cycle", "outdoor", "sport", "commute", "school", "assembly", "market",
                 "gym", "cricket", "football", "work", "site", "सैर", "दौड़", "खेल", "बाहर")


def _parse_time(t: str) -> int | None:
    m = re.match(r"^\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*$", str(t).lower())
    if not m:
        return None
    h = int(m.group(1)) % 24
    if m.group(3) == "pm" and h < 12:
        h += 12
    if m.group(3) == "am" and h == 12:
        h = 0
    return h


def _cams_for_day(target_date: str, mode: str) -> pd.Series | None:
    loc = next(l for l in load_json("locations.json")["locations"] if l["id"] == "delhi")
    try:
        if mode == "live_model":
            c = om.live_cams_hourly(loc["lat"], loc["lon"])
        else:
            d = pd.Timestamp(target_date).date()
            c = om.cams_hourly(loc["lat"], loc["lon"], d, d)
    except Exception:
        return None
    c = c.copy()
    c["time"] = pd.to_datetime(c["time"]).dt.tz_localize(None)
    c = c[c["time"].dt.date == pd.Timestamp(target_date).date()]
    return c.set_index(c["time"].dt.hour)["pm2_5"] if len(c) else None


def run(persona: str = "citizen", language: str = "en", routine: list[dict] | None = None,
        issue_date: str | None = None) -> dict:
    language = "hi" if language == "hi" else "en"
    persona = norm_persona(persona)
    routine = routine or []
    rec = ToolRecorder(issue_date)
    f = rec.call(full_forecast, issue_date=issue_date)
    rec.calls[-1]["tool"] = "get_forecast"
    cat = f["aqi"]["category"]
    adv = rec.call(get_health_advice, category=cat, persona=persona, language=language)
    hourly = _cams_for_day(f["target_date"], f["mode"])
    hourly_rec = None
    if hourly is not None:
        hourly_rec = {int(h): round(float(v), 1) for h, v in hourly.items() if pd.notna(v)}
        rec.calls.append({"tool": "cams_hourly_for_routine", "args": {"date": f["target_date"]}, "output": hourly_rec})
    med = float(pd.Series(hourly_rec).median()) if hourly_rec else None

    plan = []
    for item in routine:
        label, t = str(item.get("label", "")), str(item.get("time", ""))
        h = _parse_time(t)
        outdoor = any(k in label.lower() for k in OUTDOOR_HINTS)
        pm_h = hourly_rec.get(h) if (hourly_rec and h is not None) else None
        tips = []
        if outdoor and adv["level"] in ("high", "very_high"):
            tips.append(adv["actions"][0])
        if pm_h is not None and med is not None:
            if language == "hi":
                tips.append(f"इस समय CAMS PM2.5 लगभग {pm_h:.0f} µg/m³ ({'दिन के औसत से कम' if pm_h < med else 'दिन के औसत से अधिक'}; बाहरी मॉडल)।")
            else:
                rel = "relatively lower than the day's median" if pm_h < med else "higher than the day's median"
                tips.append(f"CAMS PM2.5 around this hour ≈ {pm_h:.0f} µg/m³ ({rel}; external model).")
            if pm_h > 60 and pm_h < med:
                tips.append("अपेक्षाकृत कम; हवा फिर भी प्रदूषित।" if language == "hi" else "Relatively lower; air still polluted.")
        if not tips:
            tips.append(adv["actions"][0] if outdoor else ("सामान्य सावधानी रखें।" if language == "hi" else "No change needed; keep general precautions."))
        plan.append({"time": t, "label": label, "advice": " ".join(tips)})

    a = f["aqi"]
    verdict = (f"{f['target_date']}: {CAT_HI[cat]} (AQI {a['point']:.0f}, सीमा {a['lower']:.0f}–{a['upper']:.0f})।"
               if language == "hi" else
               f"{f['target_date']}: {cat} expected (AQI {a['point']:.0f}, range {a['lower']:.0f}–{a['upper']:.0f}).")
    body = {"persona": persona, "language": language, "verdict": verdict, "day_plan": plan,
            "health_notes": [adv["health_impact"]] + adv["actions"], "see_doctor_if": adv["see_doctor_if"],
            "hourly_source": "CAMS hourly PM2.5 via Open-Meteo (external model, not SaansPlan)" if hourly_rec else None,
            "sources": [{"name": "SaansPlan forecast", "detail": f["data_source"]},
                        {"name": "CPCB AQI health statements", "url": adv["source_url"]}]
                       + ([{"name": "CAMS via Open-Meteo", "url": "https://open-meteo.com/en/docs/air-quality-api"}] if hourly_rec else [])}
    prompt = (f"Rewrite this day plan for a {persona} in a friendly, concise way. Keep exactly the same items, times and numbers; "
              f"return one line per item formatted 'TIME | LABEL | ADVICE', then one verdict line starting 'VERDICT:'. "
              f"No medicines or diagnoses. {lang_instruction(language)}\nData: {{'verdict': {verdict!r}, 'plan': {plan}, 'advice': {adv}}}")
    if plan:
        g = llm.grounded_generate(SAFETY_SYSTEM, prompt, rec.outputs)
        if g["ok"]:
            new_plan, new_verdict = [], verdict
            for line in g["text"].splitlines():
                if line.strip().upper().startswith("VERDICT:"):
                    new_verdict = line.split(":", 1)[1].strip()
                parts = [p.strip() for p in line.split("|")]
                if len(parts) == 3:
                    new_plan.append({"time": parts[0], "label": parts[1], "advice": parts[2]})
            if len(new_plan) == len(plan):
                return envelope("advisor", "gemini", body | {"verdict": new_verdict, "day_plan": new_plan}, rec, f)
            reason = "Gemini output did not match the plan format"
        else:
            reason = g.get("reason")
    else:
        reason = "empty routine"
    return envelope("advisor", "fallback", body, rec, f, reason)
