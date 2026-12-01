"""Chat orchestrator: Gemini chooses tools (max 4 calls) and answers in 2-5 sentences.
Fallback: keyword routing over the same deterministic tools + templates (en/hi)."""
from __future__ import annotations

import re

from saansplan.agents import llm, tools as T
from saansplan.agents.common import CAT_HI, SAFETY_SYSTEM, STAGE_ROMAN, envelope, lang_instruction
from saansplan.agents.tools import ToolRecorder


def _route(msg: str) -> list[str]:
    m = msg.lower()
    r = []
    if re.search(r"grap|stage|ban|closure|caqm|चरण|प्रतिबंध", m):
        r.append("grap")
    if re.search(r"why|reason|driver|cause|क्यों|कारण", m):
        r.append("drivers")
    if re.search(r"wind|weather|rain|mixing|ventilat|clearing|हवा|मौसम|बारिश", m):
        r.append("weather")
    if re.search(r"accura|error|mae|perform|reliab|trust|metric|सटीक|भरोस", m):
        r.append("metrics")
    if re.search(r"walk|run|jog|exercise|outdoor|window|when should|best time|सैर|बाहर|कब", m):
        r.append("window")
    if re.search(r"health|mask|asthma|child|elderly|school|स्वास्थ्य|मास्क|बच्च|बुज़ुर्ग|स्कूल", m):
        r.append("health")
    if re.search(r"news|खबर|समाचार", m):
        r.append("news")
    if re.search(r"pm2\.?5|pm 2\.5", m):
        r.append("pm25")
    return r or ["forecast"]


def fallback_answer(msg: str, language: str, rec: ToolRecorder, issue_date: str | None) -> str:
    hi = language == "hi"
    f = rec.call(T.get_forecast, issue_date=issue_date)
    a, p = f["aqi"], f["pm25"]
    when = f["target_date"]
    s = [(f"{when} के लिए AQI का अनुमान {a['point']:.0f} ({CAT_HI[a['category']]}) है, सीमा {a['lower']:.0f}–{a['upper']:.0f}; PM2.5 लगभग {p['point']:.0f} µg/m³।"
          if hi else f"For {when}, AQI is forecast at {a['point']:.0f} ({a['category']}), range {a['lower']:.0f}–{a['upper']:.0f}; PM2.5 about {p['point']:.0f} µg/m³ (mode: {f['mode']}).")]
    for r in _route(msg):
        if r == "grap":
            g = rec.call(T.get_grap_risk, issue_date=issue_date)["predicted"]
            s.append((f"अनुमानित GRAP जोखिम: चरण {STAGE_ROMAN[g['predicted_stage']]} (आधिकारिक नहीं; आदेश caqm.nic.in पर)।") if hi
                     else f"{g['headline']} This is predicted risk, not an official GRAP order; official orders are on caqm.nic.in.")
        elif r == "drivers":
            d = rec.call(T.get_drivers, issue_date=issue_date)
            if d.get("available"):
                s.append(d["sentences"][0] if not hi else "मुख्य कारण (मॉडल): " + ", ".join(x["label"] for x in d["top"][:2]) + "।")
        elif r == "weather":
            w = rec.call(T.get_weather, issue_date=issue_date)["weather"]
            if w.get("available"):
                acp = w["air_clearing_power"]
                s.append((f"हवा औसतन {w['wind_kmh']['mean']} km/h; वायु-सफ़ाई क्षमता: {acp['band']}।") if hi else
                         f"Wind averages {w['wind_kmh']['mean']} km/h with mixing height ~{w['boundary_layer_height_m']['mean']} m; Air-Clearing Power is {acp['band']} ({acp['value']} m2/s, approximate).")
        elif r == "metrics":
            m = rec.call(T.get_metrics)
            if m.get("aqi"):
                s.append((f"परीक्षण अवधि में AQI MAE {m['aqi']['lightgbm']['mae']} रहा, जबकि persistence का {m['aqi']['persistence']['mae']}।") if hi else
                         f"On the held-out test period the AQI model's MAE was {m['aqi']['lightgbm']['mae']} vs {m['aqi']['persistence']['mae']} for persistence (skill {m['aqi']['lightgbm']['skill_vs_persistence']}).")
        elif r == "window":
            try:
                b = rec.call(T.get_best_window, duration_hours=2)
                if b.get("best"):
                    s.append((f"अगले 24 घंटों में अपेक्षाकृत कम PM2.5 वाला समय {b['best']['start'][11:16]} से (CAMS, बाहरी मॉडल); हवा फिर भी प्रदूषित हो सकती है।") if hi else
                             f"The relatively lower-PM2.5 2-hour window in the next 24 h starts at {b['best']['start'][11:16]} (~{b['best']['mean_pm25']} µg/m³, CAMS external model); it is not 'safe'.")
            except Exception:
                pass
        elif r == "health":
            h = rec.call(T.get_health_advice, category=a["category"], persona="citizen", language=language)
            s.append(" ".join(h["actions"][:2]) + " " + h["see_doctor_if"])
        elif r == "news":
            n = rec.call(T.get_news, language=language)
            if n.get("items"):
                s.append(("ताज़ा खबर: " if hi else "Latest headline: ") + n["items"][0]["title"])
    return " ".join(s[:5])


def run(message: str, language: str = "en", history: list[dict] | None = None, issue_date: str | None = None) -> dict:
    language = "hi" if language == "hi" else "en"
    rec = ToolRecorder(issue_date)
    hist = "\n".join(f"{h.get('role','user')}: {h.get('content','')}" for h in (history or [])[-6:])
    wrapped = [rec.wrap(fn) for fn in T.GEMINI_TOOLS]
    prompt = (f"Conversation so far:\n{hist}\n\nUser: {message}\n\nUse the tools to get data (at most 4 calls). "
              f"{'Use issue_date=' + issue_date + ' for forecast tools. ' if issue_date else ''}"
              f"Answer in 2-5 sentences. {lang_instruction(language)}")
    g = llm.grounded_generate(SAFETY_SYSTEM, prompt, rec.outputs, tools=wrapped, max_tool_calls=4)
    if g["ok"] and rec.calls:
        f = T.full_forecast(issue_date)
        return envelope("chat", "gemini", {"answer": g["text"], "language": language}, rec, f)
    reason = g.get("reason") if not g["ok"] else "Gemini answered without calling any tool"
    rec = ToolRecorder(issue_date)
    ans = fallback_answer(message, language, rec, issue_date)
    return envelope("chat", "fallback", {"answer": ans, "language": language}, rec, T.full_forecast(issue_date), reason)
