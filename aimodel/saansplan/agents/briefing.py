"""Briefing agent: 4-5 line verdict-first briefing (citizen | authority, en | hi)."""
from __future__ import annotations

import re

from saansplan.agents import llm
from saansplan.agents.common import CAT_HI, SAFETY_SYSTEM, STAGE_ROMAN, envelope, lang_instruction
from saansplan.agents.tools import ToolRecorder, full_forecast, get_health_advice


def _why(drivers: dict, n: int = 2) -> list[str]:
    if not drivers.get("available"):
        return []
    ups = [d["label"] for d in drivers["top"] if d["direction"] == "up"][:n]
    return ups


def fallback_text(f: dict, advice: dict, style: str, language: str) -> list[str]:
    a, r = f["aqi"], f["grap_risk"]
    when = "Tomorrow" if f["horizon_days"] == 1 and f["mode"] != "historical_replay" else f"For {f['target_date']}"
    why = _why(f.get("drivers", {}))
    ws = r["watch_stages"]
    if language == "hi":
        when_hi = "कल" if when == "Tomorrow" else f"{f['target_date']} के लिए"
        lines = [f"{when_hi}: {CAT_HI[a['category']]} की संभावना (AQI {a['point']:.0f}, सीमा {a['lower']:.0f}–{a['upper']:.0f}, विश्वास: {a['confidence']}).",
                 (f"GRAP चरण {STAGE_ROMAN[r['predicted_stage']]} का अनुमानित जोखिम" if r["predicted_stage"] else "GRAP चरण I से नीचे की संभावना")
                 + (f", चरण {STAGE_ROMAN[max(ws)]} पर नज़र" if ws else "") + " (आधिकारिक नहीं)।"]
        if why:
            lines.append("कारण (मॉडल): " + ", ".join(why) + "।")
        lines.append(("सलाह: " if style == "citizen" else "प्रशासन: ") + " ".join(advice["actions"][:2]))
        lines.append("आधिकारिक GRAP आदेश: caqm.nic.in")
        return lines
    stage_txt = (f"GRAP Stage {STAGE_ROMAN[r['predicted_stage']]} risk" if r["predicted_stage"] else "Below GRAP Stage I likely")
    if ws:
        stage_txt += f", Stage {STAGE_ROMAN[max(ws)]} watch"
    probs = a.get("exceedance_probability") or {}
    ptxt = ""
    if probs.get("401") is not None and probs["401"] >= 0.05:
        ptxt = f" Chance of AQI above 400: {probs['401']:.0%}."
    elif probs.get("301") is not None:
        ptxt = f" Chance of AQI above 300: {probs['301']:.0%}."
    lines = [f"{when}: {a['category']} likely (AQI {a['point']:.0f}, range {a['lower']:.0f}–{a['upper']:.0f}; confidence {a['confidence']}).",
             f"{stage_txt} (predicted, not official).{ptxt}"]
    if why:
        lines.append("Why (model drivers): " + "; ".join(w.lower() for w in why) + ".")
    if style == "authority":
        lines.append("Action: " + " ".join(advice["actions"][:2]) + " Official GRAP orders: caqm.nic.in.")
    else:
        lines.append(("Schools: " if advice["persona"] == "student" else "Advice: ") + " ".join(advice["actions"][:2]))
    if f["mode"] == "historical_replay" and f.get("actual", {}).get("aqi") is not None:
        lines.append(f"Replay check: actual AQI was {f['actual']['aqi']:.0f} ({f['actual']['aqi_category']}).")
    return lines


def range_matches(text: str, aqi: dict) -> bool:
    """Any 'range/सीमा/रेंज A-B' quoted must be the 90% interval (±1), not e.g. the category band."""
    from saansplan.agents.llm import DEVANAGARI_DIGITS
    t = text.translate(DEVANAGARI_DIGITS)
    lo, hi = round(aqi["lower"]), round(aqi["upper"])
    for a, b in re.findall(r"(?:range|सीमा|रेंज)\D{0,15}?(\d+(?:\.\d+)?)\s*(?:-|–|to|से)\s*(\d+(?:\.\d+)?)", t, flags=re.I):
        if abs(float(a) - lo) > 1 or abs(float(b) - hi) > 1:
            return False
    return True


def run(style: str = "citizen", language: str = "en", issue_date: str | None = None) -> dict:
    style = "authority" if style == "authority" else "citizen"
    language = "hi" if language == "hi" else "en"
    rec = ToolRecorder(issue_date)
    f = rec.call(full_forecast, issue_date=issue_date)
    rec.calls[-1]["tool"] = "get_forecast"
    advice = rec.call(get_health_advice, category=f["aqi"]["category"],
                      persona="authority" if style == "authority" else "citizen", language=language)
    lines = fallback_text(f, advice, style, language)
    iv = lambda d: {"point": d["point"], "interval_90_lower": d["lower"], "interval_90_upper": d["upper"],
                    "category": d["category"], "confidence": d["confidence"], "unit": d["unit"]}
    ctx = {"forecast": {**{k: f[k] for k in ("mode", "issue_date", "target_date", "horizon_days", "grap_risk", "weather")},
                        "aqi": iv(f["aqi"]) | {"exceedance_probability": f["aqi"].get("exceedance_probability")},
                        "pm25": iv(f["pm25"]), "alert": f["alert_status"]["primary"]},
           "drivers": f.get("drivers", {}).get("top"), "health_advice": advice,
           "actual": f.get("actual")}
    prompt = (f"Write a {style} briefing of 4-5 short lines, verdict first, like: 'Tomorrow: Very poor likely (AQI 340, range 300-385). "
              f"GRAP Stage II risk, Stage III watch. Why: weak winds and a shallow mixing layer. Schools: move assembly indoors.' "
              f"The 'range' you quote must be interval_90_lower to interval_90_upper (rounded). Say clearly that GRAP risk is predicted, not official. {lang_instruction(language)}\nTool data (JSON): {ctx}")
    g = llm.grounded_generate(SAFETY_SYSTEM, prompt, rec.outputs)
    if g["ok"] and not range_matches(g["text"], f["aqi"]):
        g = {"ok": False, "reason": "Gemini quoted an AQI range that is not the 90% interval"}
    if g["ok"]:
        text_lines = [l.strip() for l in g["text"].splitlines() if l.strip()]
        return envelope("briefing", "gemini", {"style": style, "language": language, "lines": text_lines,
                                               "text": "\n".join(text_lines)}, rec, f)
    return envelope("briefing", "fallback", {"style": style, "language": language, "lines": lines,
                                             "text": "\n".join(lines)}, rec, f, g.get("reason"))
