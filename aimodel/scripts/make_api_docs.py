"""Generate API.md from REAL responses of a running server (default http://localhost:8000)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import requests

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
ROOT = Path(__file__).resolve().parent.parent
D = json.loads((ROOT / "outputs" / "replay_index.json").read_text())["default_issue_date"]


def trim(o, depth=0):
    if isinstance(o, list):
        return [trim(x, depth + 1) for x in o[:3]] + ([f"... {len(o) - 3} more"] if len(o) > 3 else [])
    if isinstance(o, dict):
        return {k: trim(v, depth + 1) for k, v in o.items()}
    if isinstance(o, str) and len(o) > 300:
        return o[:300] + "..."
    return o


EPS = [
    ("GET", "/api/health", None, "Service status, model version, Gemini configured, data end date, modes available."),
    ("GET", "/api/locations", None, "Delhi city + the four verified CPCB stations (only `delhi` has a model)."),
    ("GET", "/api/forecast?location=delhi", None, "Next-day AQI + PM2.5. Without issue_date: live_model if observations are fresh (<=2 days), else the default replay date."),
    ("GET", f"/api/forecast?location=delhi&issue_date={D}", None, "Historical replay: prediction next to what actually happened."),
    ("GET", "/api/forecast?mode=external_cams", None, "External CAMS forecast, labelled 'external model, not SaansPlan'."),
    ("GET", "/api/replay/dates", None, "Valid replay issue dates + highlights (worst days, GRAP stage changes)."),
    ("GET", "/api/history?location=delhi&from=2026-11-20&to=2026-11-30", None, "Daily observed AQI/PM2.5 (nulls = gaps). Stations: location=dtu|ihbas|ito|sirifort (2024-25 PM2.5/PM10)."),
    ("GET", "/api/weather?location=delhi&hours=48", None, "Hourly live weather + Air-Clearing Power (ventilation coefficient)."),
    ("GET", "/api/evaluation", None, "Full evaluation.json (metrics vs baselines, GRAP thresholds, coverage, weather benefit, series)."),
    ("GET", f"/api/grap?issue_date={D}", None, "Predicted GRAP risk (never official), official status, ladder, lead time, policy text."),
    ("POST", "/api/alerts/check", {"metric": "aqi", "threshold": 301, "issue_date": D}, "Threshold alert: WARNING / WATCH / NO_CROSSING."),
    ("POST", "/api/alerts/check", {"metric": "pm25", "threshold": 120}, "PM2.5 threshold in µg/m³ (kept separate from AQI)."),
    ("GET", "/api/exposure?duration=2", None, "Best / alternative 1-3 h window in the next 24 h (CAMS hourly; never 'safe')."),
    ("GET", f"/api/explain?issue_date={D}", None, "SHAP drivers for AQI and PM2.5 + template sentences (not source attribution)."),
    ("POST", "/api/agents/briefing", {"style": "citizen", "language": "en", "issue_date": D}, "Verdict-first briefing (citizen|authority, en|hi)."),
    ("POST", "/api/agents/briefing", {"style": "authority", "language": "hi"}, "Hindi authority briefing (live/default)."),
    ("POST", "/api/agents/policy", {"question": "What measures apply at GRAP Stage III?", "language": "en"}, "GRAP Q&A from grap_policy.json only, with source link."),
    ("POST", "/api/agents/advisor", {"persona": "student", "language": "en", "issue_date": D, "routine": [{"label": "Morning assembly", "time": "08:00"}, {"label": "Evening cricket", "time": "17:30"}]}, "Health & routine advisor."),
    ("POST", "/api/agents/chat", {"message": "Why is tomorrow so bad and could Stage III come?", "language": "en", "history": [], "issue_date": D}, "Chat orchestrator (Gemini tool-calling; rule-based fallback)."),
    ("GET", "/api/news?language=en", None, "News agent (Google News RSS, 30-min cache)."),
    ("GET", "/api/nearest?lat=28.63&lon=77.24", None, "Nearest supported location + distance."),
    ("GET", "/api/forecast?issue_date=2019-01-01", None, "Error example: {error, detail} with HTTP 422."),
]


def main():
    out = ["# SaansPlan AI Engine — HTTP API", "",
           f"Base URL: `{BASE}` · Interactive docs: `{BASE}/docs` · JSON only · CORS: `http://localhost:3000` + `FRONTEND_ORIGIN`.", "",
           "Every forecast-derived response carries the provenance fields `mode, issue_time, target_date, last_observation_time, "
           "data_source, model_version, weather_source, weather_eval_type`. Errors are `{\"error\", \"detail\"}` with a proper HTTP status.", "",
           "Examples below are **real responses** captured from a running server by `scripts/make_api_docs.py` "
           "(long arrays truncated to 3 items, long strings to 300 chars).", ""]
    for method, path, body, desc in EPS:
        url = BASE + path
        r = requests.request(method, url, json=body, timeout=120)
        out += [f"## `{method} {path.split('?')[0]}`", "", desc, "", "```bash"]
        if method == "GET":
            out.append(f"curl -s \"{url}\"")
        else:
            out.append(f"curl -s -X POST \"{url}\" -H 'Content-Type: application/json' -d '{json.dumps(body, ensure_ascii=False)}'")
        out += ["```", "", f"Response `{r.status_code}`:", "", "```json", json.dumps(trim(r.json()), indent=2, ensure_ascii=False), "```", ""]
        print(r.status_code, method, path)
    (ROOT / "API.md").write_text("\n".join(out), encoding="utf-8")


if __name__ == "__main__":
    main()
