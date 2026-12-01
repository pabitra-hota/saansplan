"""Prediction service: load bundle -> observations + freshness -> weather -> features (saved order)
-> predict -> conformal interval -> decision layer. Shared by the API, exports and agents."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from functools import lru_cache

import numpy as np
import pandas as pd

from config.settings import (CITY_DAILY_CSV, INCOMING_DIR, LIVE_MAX_AGE_DAYS, MODEL_VERSION, TEST_PRED_CSV,
                             load_json)
from saansplan.decision import alerts as al
from saansplan.decision.aqi import aqi_category, pm25_category
from saansplan.decision.grap_engine import grap_risk, stage_entry_aqi
from saansplan.decision.ventilation import describe as vent_describe
from saansplan.features import build as fb
from saansplan.forecast.uncertainty import confidence_label, interval
from saansplan.models import registry
from saansplan.weather import openmeteo as om

SOURCES = {
    "data_source": "CPCB city AQI bulletin + CPCB/CAAQMS PM2.5 daily (EnviroCatalysts India Air Quality Portal export)",
    "weather": {
        "live": "Open-Meteo Forecast API (live forecast)",
        "archived_forecast": "Open-Meteo Previous Runs API (day-1 lead) + Historical Forecast API (BLH)",
        "observed_weather": "Open-Meteo ERA5 archive (observed-weather experiment)",
    },
}


class ForecastError(ValueError):
    def __init__(self, msg: str, status: int = 422):
        super().__init__(msg)
        self.status = status


# ---------------- data access ----------------

@lru_cache(maxsize=1)
def _city_base() -> pd.DataFrame:
    return pd.read_csv(CITY_DAILY_CSV, parse_dates=["date"])


def load_city() -> pd.DataFrame:
    """City daily observations plus the optional drop-in data/incoming/latest.csv (date,aqi,pm25)."""
    city = _city_base()
    p = INCOMING_DIR / "latest.csv"
    if p.exists():
        inc = pd.read_csv(p, parse_dates=["date"])
        # AQI and PM bulletins can arrive separately. Apply the newest valid
        # value for each metric without erasing the other metric on that date.
        inc = inc.filter(items=["date", "aqi", "pm25"]).dropna(subset=["date"])
        if inc.empty:
            return city
        for metric, limit in (("aqi", 500), ("pm25", np.inf)):
            if metric in inc:
                values = pd.to_numeric(inc[metric], errors="coerce")
                inc[metric] = values.where(np.isfinite(values) & values.between(0, limit))
        updates = inc.set_index("date").groupby(level=0).last()
        merged = updates.combine_first(city.set_index("date"))
        city = merged.sort_index().asfreq("D").rename_axis("date").reset_index()
    return city


def last_observation(city: pd.DataFrame) -> date | None:
    s = city.dropna(subset=["aqi"])
    return None if s.empty else s["date"].max().date()


def _latlon(location: str = "delhi"):
    for l in load_json("locations.json")["locations"]:
        if l["id"] == location:
            return l["lat"], l["lon"]
    raise ForecastError(f"unknown location '{location}'", 404)


def _wx_daily(kind: str) -> pd.DataFrame:
    if kind == "live":
        # The provider already caches hourly data for its refresh interval.
        # A process-lifetime cache here freezes the first forecast indefinitely.
        return fb.daily_weather(live_weather_hourly())
    return _historical_daily(kind, date.today())


@lru_cache(maxsize=4)
def _historical_daily(kind: str, end: date) -> pd.DataFrame:
    lat, lon = _latlon()
    if kind == "era5":
        start = (_city_base().date.min() - pd.Timedelta(days=2)).date()
        hx = om.era5_hourly(lat, lon, start, end)
    elif kind == "archived":
        hx = om.archived_forecast_hourly(lat, lon, om.PREV_RUNS_START, end)
    else:
        raise ValueError(kind)
    return fb.daily_weather(hx)


def live_weather_hourly(location: str = "delhi") -> pd.DataFrame:
    lat, lon = _latlon(location)
    return om.live_forecast_hourly(lat, lon, location)


@lru_cache(maxsize=1)
def replay_dates() -> list[str]:
    t = pd.read_csv(TEST_PRED_CSV, parse_dates=["anchor"])
    return sorted(t.loc[t.target == "aqi", "anchor"].dt.strftime("%Y-%m-%d").unique().tolist())


# ---------------- core ----------------

def _bundle(target: str, horizon: int, variant: str) -> dict:
    """Replays require their pre-test bundle; production bundles saw later labels."""
    return registry.load_bundle(target, horizon, variant)


def _predict_target(target: str, horizon: int, city: pd.DataFrame, wxd: pd.DataFrame | None,
                    anchor: pd.Timestamp, variant: str = "main") -> dict:
    b = _bundle(target, horizon, variant)
    tab = fb.build_table(city, wxd, horizon, anchors=[anchor])
    X = tab.iloc[[0]]
    missing_base = pd.isna(X[b["base_column"]].iloc[0])
    if missing_base and b["target_type"] == "change":
        raise ForecastError(f"latest {target} observation needed for the change target is missing", 422)
    point = float(registry.predict_with_bundle(b, X)[0])
    tdate = X["target_date"].iloc[0]
    lo, hi = interval(point, tdate, b["calibration"], tuple(b["clip"]))
    actual_col = "y_aqi" if target == "aqi" else "y_pm25"
    actual = X[actual_col].iloc[0]
    exceed = None
    if target == "aqi" and b.get("exceedance"):
        tuned = {int(k): float(v) for k, v in b["exceedance"]["thresholds"].items()}
        exceed = []
        for stage in (1, 2, 3, 4):
            t = stage_entry_aqi(stage)
            pr = registry.exceedance_probability(b, X, point, tdate, t)
            exceed.append({"threshold": t, "stage": stage, "label": f"AQI >= {t} (GRAP Stage {['I','II','III','IV'][stage-1]} band)",
                           "probability": round(pr, 3), **al.prob_alert(pr, tuned.get(t))})
        # coherence: an alert for a higher stage implies at least WATCH for every lower stage
        # (P(AQI >= lower entry) >= P(AQI >= higher entry) always holds)
        for i in range(len(exceed) - 2, -1, -1):
            if exceed[i + 1]["status"] != "NO_CROSSING" and exceed[i]["status"] == "NO_CROSSING":
                exceed[i]["status"] = "WATCH"
                exceed[i]["reason"] = (f"Estimated probability {exceed[i]['probability']:.0%}; raised to WATCH because a higher "
                                       "GRAP band is already on watch.")
    return {"point": round(point, 1), "lower": round(lo, 1), "upper": round(hi, 1),
            "confidence": confidence_label(point, lo, hi), "unit": b["units"], "exceedance": exceed,
            "actual": None if pd.isna(actual) else round(float(actual), 1),
            "persistence": None if missing_base else round(float(X[b["base_column"]].iloc[0]), 1),
            "features_row": X, "bundle": b, "target_date": tdate}


def _weather_summary(wxd: pd.DataFrame | None, tdate) -> dict:
    if wxd is None or tdate not in wxd.index:
        return {"available": False}
    r = wxd.loc[tdate]
    v = lambda c, n=1: None if pd.isna(r.get(c)) else round(float(r[c]), n)
    return {"available": True, "date": str(pd.Timestamp(tdate).date()),
            "wind_kmh": {"mean": v("wx_wind_mean"), "min": v("wx_wind_min"), "max": v("wx_wind_max")},
            "boundary_layer_height_m": {"mean": v("wx_blh_mean", 0), "min": v("wx_blh_min", 0), "max": v("wx_blh_max", 0)},
            "temperature_c": {"mean": v("wx_temp_mean"), "min": v("wx_temp_min"), "max": v("wx_temp_max")},
            "humidity_pct": {"mean": v("wx_rh_mean", 0)}, "rain_mm": v("wx_rain_sum"),
            "pressure_hpa": v("wx_pressure_mean", 0), "cloud_cover_pct": v("wx_cloud_mean", 0),
            "night_before": {"wind_kmh": v("wx_night_wind_mean"), "blh_m": v("wx_night_blh_mean", 0)},
            "air_clearing_power": {**vent_describe(r.get("wx_blh_mean"), r.get("wx_wind_mean")),
                                   "daily_mean_of_hourly": v("wx_vent_mean", 0)}}


def decide_mode(issue_date: str | None, requested_mode: str | None = None) -> tuple[str, dict]:
    city = load_city()
    lo = last_observation(city)
    today = date.today()
    info = {"last_observation_date": str(lo) if lo else None, "today": str(today)}
    if requested_mode == "external_cams":
        return "external_cams", info
    if issue_date:
        return "historical_replay", info
    if requested_mode in (None, "live_model") and lo is not None:
        age = (today - lo).days
        horizon = (today + timedelta(days=1) - lo).days
        info.update(age_days=age, horizon_days=horizon)
        if age <= LIVE_MAX_AGE_DAYS and horizon in registry.available_horizons("aqi"):
            return "live_model", info
        info["live_unavailable_reason"] = (f"latest observation {lo} is {age} days old (limit {LIVE_MAX_AGE_DAYS})"
                                           if age > LIVE_MAX_AGE_DAYS else f"horizon {horizon} not supported")
    if requested_mode == "live_model":
        raise ForecastError(info.get("live_unavailable_reason", "live mode unavailable"), 409)
    return "historical_replay", info


def default_replay_date() -> str:
    t = pd.read_csv(TEST_PRED_CSV, parse_dates=["anchor", "target_date"])
    a = t[t.target == "aqi"].sort_values("actual", ascending=False)
    return str(a.iloc[0]["anchor"].date())


def forecast(location: str = "delhi", issue_date: str | None = None, mode: str | None = None,
             with_drivers: bool = True) -> dict:
    if location != "delhi":
        _latlon(location)  # 404 if unknown
        raise ForecastError(f"no validated model for '{location}'; only the city-level 'delhi' model exists. "
                            "Station-level models are not trained (see DECISIONS.md).", 422)
    chosen, info = decide_mode(issue_date, mode)
    if chosen == "external_cams":
        return cams_forecast(info)
    city = load_city()
    warnings: list[str] = []
    if chosen == "live_model":
        lo = date.fromisoformat(info["last_observation_date"])
        anchor = pd.Timestamp(lo)
        horizon = info["horizon_days"]
        wxd = _wx_daily("live")
        weather_src, wx_type = SOURCES["weather"]["live"], "live_forecast"
        issue_dt = datetime.combine(date.today(), datetime.min.time()).replace(hour=18)
        if horizon > 1:
            warnings.append(f"Live forecast uses observations up to {lo} (latest available), i.e. a {horizon}-day lead model.")
    else:
        if issue_date is None:
            issue_date = default_replay_date()
            if "live_unavailable_reason" in info:
                warnings.append("Live mode unavailable: " + info["live_unavailable_reason"] + ". Showing historical replay.")
        try:
            d = date.fromisoformat(issue_date)
        except ValueError:
            raise ForecastError("issue_date must be YYYY-MM-DD", 400)
        if issue_date not in replay_dates():
            rd = replay_dates()
            raise ForecastError(f"issue_date {issue_date} is not a valid replay date (test period {rd[0]} to {rd[-1]}; "
                                "see /api/replay/dates). Training-period dates are excluded because they would be in-sample.", 422)
        anchor, horizon = pd.Timestamp(d), 1
        wxd = _wx_daily("archived")
        wx_type, weather_src = "archived_forecast", SOURCES["weather"]["archived_forecast"]
        if pd.Timestamp(d) + pd.Timedelta(days=1) not in wxd.index or pd.isna(wxd.loc[pd.Timestamp(d) + pd.Timedelta(days=1), "wx_temp_mean"]):
            wxd = _wx_daily("era5")
            wx_type, weather_src = "observed_weather", SOURCES["weather"]["observed_weather"]
            warnings.append("Archived forecast weather unavailable for this date; using observed weather (ERA5).")
        issue_dt = datetime.combine(d, datetime.min.time()).replace(hour=18)

    variant = "main" if chosen == "live_model" else "replay"
    aq = _predict_target("aqi", horizon, city, wxd, anchor, variant)
    pm = _predict_target("pm25", horizon, city, wxd, anchor, variant)
    tdate = aq["target_date"]
    target_date = str(pd.Timestamp(tdate).date())
    lo_obs = last_observation(city[city.date <= anchor])
    warnings += al.data_warnings(lo_obs, anchor.date() if chosen != "live_model" else date.today(),
                                 LIVE_MAX_AGE_DAYS if chosen == "live_model" else 0)
    pw = [e["stage"] for e in aq["exceedance"] if e["status"] != "NO_CROSSING"] if aq["exceedance"] else None
    risk = grap_risk(aq["point"], aq["lower"], aq["upper"], str(issue_dt.date()), target_date, horizon, pw)
    alert_list = [al.check("aqi", stage_entry_aqi(s), aq["point"], aq["lower"], aq["upper"], "AQI")
                  | {"label": f"GRAP Stage {['I','II','III','IV'][s-1]} entry (AQI >= {stage_entry_aqi(s)})"}
                  for s in (1, 2, 3, 4)]
    if aq["exceedance"]:
        # probability rule (tuned on selection winters to catch severe days); highest stage with an alert wins
        ex = aq["exceedance"]
        top = next((e for e in reversed(ex) if e["status"] != "NO_CROSSING"), ex[0])
        primary = {"metric": "aqi", "threshold": top["threshold"], "unit": "AQI", "status": top["status"],
                   "probability": top["probability"], "rule": "exceedance_probability",
                   "reason": top["reason"], "label": top["label"], "is_official": False}
    else:
        primary = next((a for a in alert_list if a["status"] != "NO_CROSSING"), alert_list[0])
    out = {
        "mode": chosen, "location": location,
        "issue_time": issue_dt.strftime("%Y-%m-%dT%H:%M:00+05:30"), "issue_date": str(issue_dt.date()),
        "target_date": target_date, "horizon_days": horizon,
        "last_observation_time": f"{lo_obs}T16:00:00+05:30" if lo_obs else None,
        "data_source": SOURCES["data_source"], "model_version": MODEL_VERSION,
        "weather_source": weather_src, "weather_eval_type": wx_type,
        "aqi": {k: aq[k] for k in ("point", "lower", "upper", "confidence", "unit")} | aqi_category(aq["point"])
               | {"exceedance_probability": {str(e["threshold"]): e["probability"] for e in (aq["exceedance"] or [])}},
        "model": {"variant": variant, "algorithm": aq["bundle"]["algorithm"],
                  "training_cutoff": aq["bundle"]["training_cutoff"]},
        "pm25": {k: pm[k] for k in ("point", "lower", "upper", "confidence", "unit")} | pm25_category(pm["point"]),
        "interval": "90% split-conformal",
        "grap_risk": risk,
        "alert_status": {"primary": primary, "exceedance": aq["exceedance"], "interval_rule": alert_list},
        "weather": _weather_summary(wxd, tdate),
        "warnings": warnings,
    }
    if chosen == "historical_replay":
        out["actual"] = {"aqi": aq["actual"], "pm25": pm["actual"],
                         "aqi_category": aqi_category(aq["actual"])["category"] if aq["actual"] is not None else None,
                         "abs_error_aqi": None if aq["actual"] is None else round(abs(aq["actual"] - aq["point"]), 1),
                         "abs_error_pm25": None if pm["actual"] is None else round(abs(pm["actual"] - pm["point"]), 1),
                         "persistence_aqi": aq["persistence"]}
    if with_drivers:
        try:
            from saansplan.explain.shap_explain import explain_row
            out["drivers"] = explain_row(aq["bundle"], aq["features_row"])
        except Exception as e:  # explanation must never break the forecast
            out["drivers"] = {"available": False, "error": str(e)}
    out["_rows"] = {"aqi": aq["features_row"], "pm25": pm["features_row"]}
    return out


def strip_internal(d: dict) -> dict:
    return {k: v for k, v in d.items() if not k.startswith("_")}


def cams_forecast(info: dict | None = None) -> dict:
    """External CAMS forecast for tomorrow (Open-Meteo Air Quality API) - NOT SaansPlan's model."""
    lat, lon = _latlon()
    c = om.live_cams_hourly(lat, lon)
    c["time"] = c["time"].dt.tz_localize(None)
    tomorrow = pd.Timestamp(date.today() + timedelta(days=1))
    day = c[(c.time >= tomorrow) & (c.time < tomorrow + pd.Timedelta(days=1))]
    if day.pm2_5.notna().sum() < 18:
        raise ForecastError("CAMS forecast for tomorrow unavailable", 503)
    pm = float(day.pm2_5.mean())
    from saansplan.decision.aqi import pm25_subindex
    return {"mode": "external_cams", "label": "external model, not SaansPlan",
            "issue_time": datetime.now().isoformat(timespec="minutes"), "target_date": str(tomorrow.date()),
            "last_observation_time": (info or {}).get("last_observation_date"),
            "data_source": "CAMS global atmospheric composition forecast via Open-Meteo Air Quality API",
            "model_version": "external:CAMS", "weather_source": "CAMS (internal to the external model)",
            "weather_eval_type": "live_forecast", "fetched_at": om.live_cache_time("cams"),
            "pm25": {"point": round(pm, 1), "unit": "µg/m³", "lower": None, "upper": None} | pm25_category(pm),
            "aqi_proxy_from_pm25_subindex": round(pm25_subindex(pm)),
            "notes": ["No uncertainty interval: CAMS is not calibrated by SaansPlan.",
                      "AQI proxy uses only the PM2.5 sub-index."]}
