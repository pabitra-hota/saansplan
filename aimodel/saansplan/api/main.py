"""SaansPlan AI Engine HTTP API (FastAPI). JSON only; interactive docs at /docs."""
from __future__ import annotations

import json
import math
from datetime import date

import pandas as pd
from fastapi import FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from config.settings import FRONTEND_ORIGIN, GEMINI_MODEL, MODEL_VERSION, OUTPUTS_DIR, load_json
from saansplan.agents import advisor, briefing, chat, llm, policy
from saansplan.agents.news import fetch_news
from saansplan.api import schemas as S
from saansplan.data.validator import ValidationError
from saansplan.decision import alerts as al
from saansplan.decision.exposure_window import exposure_from_cams
from saansplan.decision.grap_engine import ladder
from saansplan.decision.grap_status import official_status
from saansplan.decision.ventilation import describe as vent_describe, ventilation_band, ventilation_coefficient
from saansplan.forecast import predict as P
from saansplan.forecast.modes import MODES
from saansplan.models import registry
from saansplan.weather import openmeteo as om

app = FastAPI(title="SaansPlan AI Engine", version=MODEL_VERSION,
              description="Know your air. Plan your day. Forecasts the decision: next-day AQI/PM2.5 with intervals, "
                          "GRAP threshold risk (predicted, never official), alerts, explanations and agents.")
origins = ["http://localhost:3000", "http://127.0.0.1:3000"] + ([FRONTEND_ORIGIN] if FRONTEND_ORIGIN else [])
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])


# ---------------- error handling: always {error, detail} ----------------

def _err(status: int, error: str, detail: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": error, "detail": detail})


@app.exception_handler(P.ForecastError)
async def _forecast_err(_: Request, e: P.ForecastError):
    return _err(e.status, "forecast_error", str(e))


@app.exception_handler(ValidationError)
async def _val_err(_: Request, e: ValidationError):
    return _err(422, "validation_error", str(e))


@app.exception_handler(RequestValidationError)
async def _req_err(_: Request, e: RequestValidationError):
    return _err(422, "invalid_request", "; ".join(f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors()))


@app.exception_handler(StarletteHTTPException)
async def _http_err(_: Request, e: StarletteHTTPException):
    return _err(e.status_code, "http_error", str(e.detail))


@app.exception_handler(om.WeatherUnavailable)
async def _wx_err(_: Request, e: om.WeatherUnavailable):
    return _err(503, "weather_unavailable", str(e))


@app.exception_handler(FileNotFoundError)
async def _fnf(_: Request, e: FileNotFoundError):
    return _err(503, "not_ready", str(e))


@app.exception_handler(Exception)
async def _any(_: Request, e: Exception):
    return _err(500, "internal_error", f"{type(e).__name__}: {e}")


def _clean(o):
    """JSON-safe: NaN -> None."""
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_clean(v) for v in o]
    if isinstance(o, float) and (math.isnan(o) or math.isinf(o)):
        return None
    return o


def _provenance(f: dict) -> dict:
    return {k: f.get(k) for k in ("mode", "issue_time", "target_date", "last_observation_time", "data_source",
                                  "model_version", "weather_source", "weather_eval_type")}


def _location(location: str) -> dict:
    for l in load_json("locations.json")["locations"]:
        if l["id"] == location:
            return l
    raise P.ForecastError(f"unknown location '{location}'", 404)


# ---------------- endpoints ----------------

@app.get("/api/health", response_model=S.HealthResponse, tags=["system"])
def health():
    city = P.load_city()
    lo = P.last_observation(city)
    mode, info = P.decide_mode(None)
    modes = ["historical_replay", "external_cams"] + (["live_model"] if mode == "live_model" else [])
    return {"status": "ok", "model_version": MODEL_VERSION,
            "gemini": {"configured": llm.gemini_available(), "model": GEMINI_MODEL},
            "data_end_date": str(lo) if lo else None, "modes_available": modes,
            "live_unavailable_reason": info.get("live_unavailable_reason"),
            "models_loaded": [p.name for p in sorted(registry.bundle_path("aqi", 1).parent.glob("*.pkl"))]}


@app.get("/api/locations", tags=["data"])
def locations():
    cfg = load_json("locations.json")
    return {"mode": "static", "locations": [{**l, "coordinates": [l["lon"], l["lat"]]} for l in cfg["locations"]],
            "excluded": cfg["excluded"],
            "note": "Only 'delhi' has a validated forecast model; stations are listed for history and maps."}


@app.get("/api/forecast", tags=["forecast"])
def forecast(location: str = "delhi", issue_date: str | None = Query(None, description="YYYY-MM-DD replay date"),
             mode: str | None = Query(None, description="live_model | historical_replay | external_cams")):
    if mode and mode not in MODES:
        raise P.ForecastError(f"mode must be one of {MODES}", 400)
    _location(location)
    f = P.forecast(location, issue_date, mode)
    return _clean(P.strip_internal(f))


@app.get("/api/replay/dates", tags=["forecast"])
def replay_dates():
    p = OUTPUTS_DIR / "replay_index.json"
    if not p.exists():
        from saansplan.forecast.modes import build_replay_index
        return build_replay_index()
    return json.loads(p.read_text())


@app.get("/api/history", tags=["data"])
def history(location: str = "delhi", from_: str | None = Query(None, alias="from"), to: str | None = None):
    loc = _location(location)
    try:
        f = pd.Timestamp(from_) if from_ else None
        t = pd.Timestamp(to) if to else None
    except ValueError:
        raise P.ForecastError("from/to must be YYYY-MM-DD", 400)
    if location == "delhi":
        c = P.load_city()
        if f is None:
            f = c.date.max() - pd.Timedelta(days=89)
        c = c[(c.date >= f) & (c.date <= (t or c.date.max()))]
        rows = [{"date": str(r.date.date()), "aqi": None if pd.isna(r.aqi) else int(r.aqi),
                 "pm25": None if pd.isna(r.pm25) else round(float(r.pm25), 1)} for r in c.itertuples()]
        src, unit = P.SOURCES["data_source"], {"aqi": "AQI", "pm25": "µg/m³"}
    else:
        from config.settings import STATION_DAILY_CSV
        s = pd.read_csv(STATION_DAILY_CSV, parse_dates=["date"])
        s = s[s.station_id == location]
        if f is None:
            f = s.date.max() - pd.Timedelta(days=89)
        s = s[(s.date >= f) & (s.date <= (t or s.date.max()))]
        rows = [{"date": str(r.date.date()), "pm25": None if pd.isna(r.pm25) else round(float(r.pm25), 1),
                 "pm10": None if pd.isna(r.pm10) else round(float(r.pm10), 1)} for r in s.itertuples()]
        src, unit = f"CPCB CAAQMS 15-min data, {loc['name']} (2024-2025), daily mean if >=18 valid hours", {"pm25": "µg/m³", "pm10": "µg/m³"}
    if len(rows) > 2000:
        raise P.ForecastError("range too large (max 2000 days)", 400)
    return {"mode": "observed", "location": location, "data_source": src, "units": unit,
            "count": len(rows), "series": rows, "gaps_are_null": True}


@app.get("/api/weather", tags=["weather"])
def weather(location: str = "delhi", hours: int = Query(48, ge=1, le=72)):
    loc = _location(location)
    wx = P.live_weather_hourly(location)
    wx = wx.copy()
    now = pd.Timestamp.now(tz=wx["time"].dt.tz).floor("h")
    wx = wx[wx.time >= now].head(hours)
    rows = []
    for r in wx.itertuples():
        vc = ventilation_coefficient(r.boundary_layer_height, r.wind_speed_10m)
        rows.append({"time": r.time.isoformat(), "temperature_c": r.temperature_2m, "humidity_pct": r.relative_humidity_2m,
                     "dew_point_c": r.dew_point_2m, "wind_kmh": r.wind_speed_10m, "wind_dir_deg": r.wind_direction_10m,
                     "precip_mm": r.precipitation, "pressure_hpa": r.surface_pressure, "cloud_cover_pct": r.cloud_cover,
                     "blh_m": r.boundary_layer_height,
                     "air_clearing_power": None if vc is None else round(vc), "air_clearing_band": ventilation_band(vc)})
    return _clean({"mode": "live_forecast", "location": location, "coordinates": [loc["lon"], loc["lat"]],
                   "weather_source": P.SOURCES["weather"]["live"], "fetched_at": om.live_cache_time("met", location),
                   "air_clearing_power": {k: v for k, v in vent_describe(None, None).items() if k not in ("value", "band")},
                   "hours": rows})


@app.get("/api/evaluation", tags=["evaluation"])
def evaluation():
    p = OUTPUTS_DIR / "evaluation.json"
    if not p.exists():
        raise FileNotFoundError("evaluation.json missing - run scripts/run_all.py")
    return json.loads(p.read_text())


@app.get("/api/grap", tags=["decision"])
def grap(issue_date: str | None = None):
    f = P.strip_internal(P.forecast("delhi", issue_date, with_drivers=False))
    pol = load_json("grap_policy.json")
    stage = f["grap_risk"]["predicted_stage"]
    return _clean({**_provenance(f), "predicted_risk": f["grap_risk"], "official_status": official_status(),
                   "ladder": ladder(), "lead_time": f["grap_risk"]["lead_time"],
                   "policy_text": next(s for s in pol["stages"] if s["stage"] == stage),
                   "aqi_forecast": f["aqi"], "source_url": pol["source_url"],
                   "policy_verified_by_human": pol["verified_by_human"], "disclaimer": pol["disclaimer"]})


@app.post("/api/alerts/check", tags=["decision"])
def alerts_check(req: S.AlertCheckRequest):
    al.validate_threshold(req.metric, req.threshold)
    f = P.strip_internal(P.forecast("delhi", req.issue_date, with_drivers=False))
    fc = f["aqi"] if req.metric == "aqi" else f["pm25"]
    lo = date.fromisoformat(f["last_observation_time"][:10]) if f.get("last_observation_time") else None
    ref = date.today() if f["mode"] == "live_model" else date.fromisoformat(f["issue_date"])
    res = al.check(req.metric, req.threshold, fc["point"], fc["lower"], fc["upper"], fc["unit"], lo, ref)
    res["warnings"] = list(dict.fromkeys(res["warnings"] + f.get("warnings", [])))
    if f["mode"] == "historical_replay":
        res["actual"] = f["actual"]["aqi" if req.metric == "aqi" else "pm25"]
        res["actual_crossed"] = None if res["actual"] is None else res["actual"] >= req.threshold
    return _clean({**_provenance(f), **res})


@app.get("/api/exposure", tags=["decision"])
def exposure(duration: int = Query(2, ge=1, le=3), location: str = "delhi"):
    loc = _location(location)
    cams = om.live_cams_hourly(loc["lat"], loc["lon"], location)
    res = exposure_from_cams(cams, duration)
    return _clean({"mode": "external_cams", "location": location, "fetched_at": om.live_cache_time("cams", location), **res})


@app.get("/api/explain", tags=["forecast"])
def explain(issue_date: str | None = None):
    f = P.forecast("delhi", issue_date)
    from saansplan.explain.shap_explain import explain_row
    from saansplan.models.registry import load_bundle
    pm = explain_row(load_bundle("pm25", f["horizon_days"], f["model"]["variant"]), f["_rows"]["pm25"])
    return _clean({**_provenance(f), "aqi": f.get("drivers"), "pm25": pm})


@app.post("/api/agents/briefing", tags=["agents"])
def agent_briefing(req: S.BriefingRequest):
    return _clean(briefing.run(req.style, req.language, req.issue_date))


@app.post("/api/agents/policy", tags=["agents"])
def agent_policy(req: S.PolicyRequest):
    return _clean(policy.run(req.question, req.language))


@app.post("/api/agents/advisor", tags=["agents"])
def agent_advisor(req: S.AdvisorRequest):
    return _clean(advisor.run(req.persona, req.language, [r.model_dump() for r in req.routine], req.issue_date))


@app.post("/api/agents/chat", tags=["agents"])
def agent_chat(req: S.ChatRequest):
    return _clean(chat.run(req.message, req.language, [h.model_dump() for h in req.history], req.issue_date))


@app.get("/api/news", tags=["agents"])
def news(language: str = Query("en", pattern="^(en|hi)$")):
    return fetch_news(language)


@app.get("/api/nearest", tags=["data"])
def nearest(lat: float = Query(..., ge=-90, le=90), lon: float = Query(..., ge=-180, le=180)):
    def hav(a, b, c, d):
        r = 6371.0
        p1, p2 = math.radians(a), math.radians(c)
        dp, dl = p2 - p1, math.radians(d - b)
        h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
        return 2 * r * math.asin(math.sqrt(h))
    locs = load_json("locations.json")["locations"]
    ranked = sorted(({"id": l["id"], "name": l["name"], "type": l["type"], "has_model": l["has_model"],
                      "distance_km": round(hav(lat, lon, l["lat"], l["lon"]), 2)} for l in locs), key=lambda x: x["distance_km"])
    return {"mode": "static", "query": {"lat": lat, "lon": lon}, "nearest": ranked[0],
            "nearest_with_model": next(r for r in ranked if r["has_model"]), "all": ranked}
