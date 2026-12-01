"""Open-Meteo clients (free, no key) with timeout, one retry and CSV caching.

Sources
- ERA5 archive (observed weather / reanalysis): training features, label "observed_weather".
- Previous Runs API (day-1 lead forecasts) + Historical Forecast API (BLH): "archived_forecast".
- Forecast API: live next 48 h.
- Air Quality API (CAMS): pm2_5, pm10, dust, aerosol_optical_depth; history from 2022-08.
"""
from __future__ import annotations

import time
from datetime import date, datetime, timedelta
from pathlib import Path

import pandas as pd
import requests

from config.settings import OFFLINE, PROCESSED_DIR, TZ

CACHE = PROCESSED_DIR / "weather"
CACHE.mkdir(parents=True, exist_ok=True)

MET_VARS = ["temperature_2m", "relative_humidity_2m", "dew_point_2m", "wind_speed_10m",
            "wind_direction_10m", "precipitation", "surface_pressure", "cloud_cover", "boundary_layer_height",
            "shortwave_radiation", "wind_gusts_10m", "vapour_pressure_deficit"]
CACHE_VERSION = "v2"   # bump when MET_VARS changes so caches are refetched
CAMS_VARS = ["pm2_5", "pm10", "dust", "aerosol_optical_depth"]

URL_ERA5 = "https://archive-api.open-meteo.com/v1/archive"
URL_HIST_FC = "https://historical-forecast-api.open-meteo.com/v1/forecast"
URL_PREV_RUNS = "https://previous-runs-api.open-meteo.com/v1/forecast"
URL_FORECAST = "https://api.open-meteo.com/v1/forecast"
URL_AQ = "https://air-quality-api.open-meteo.com/v1/air-quality"
CAMS_START = date(2022, 8, 5)
HIST_FC_BLH_START = date(2024, 10, 1)
PREV_RUNS_START = date(2024, 1, 1)

TIMEOUT = 30
LIVE_TTL_S = 3600


class WeatherUnavailable(RuntimeError):
    pass


def _get(url: str, params: dict) -> dict:
    if OFFLINE:
        raise WeatherUnavailable("offline mode")
    last = None
    for attempt in range(2):  # one retry
        try:
            r = requests.get(url, params=params, timeout=TIMEOUT)
            if r.status_code == 200:
                d = r.json()
                if "hourly" in d:
                    return d
                last = WeatherUnavailable(str(d)[:200])
            else:
                last = WeatherUnavailable(f"HTTP {r.status_code}: {r.text[:200]}")
        except requests.RequestException as e:
            last = e
        time.sleep(1.5)
    raise WeatherUnavailable(str(last))


def _hourly_frame(d: dict, rename: dict | None = None) -> pd.DataFrame:
    h = d["hourly"]
    df = pd.DataFrame(h)
    df["time"] = pd.to_datetime(df["time"]).dt.tz_localize(TZ, ambiguous="NaT", nonexistent="NaT")
    if rename:
        df = df.rename(columns=rename)
    return df


def _cache_path(kind: str, loc: str, year: int) -> Path:
    v = f"_{CACHE_VERSION}" if kind in ("era5", "prevruns_d1") else ""
    return CACHE / f"{kind}{v}_{loc}_{year}.csv"


def _read_cache(p: Path) -> pd.DataFrame:
    df = pd.read_csv(p)
    df["time"] = pd.to_datetime(df["time"], utc=True).dt.tz_convert(TZ)
    return df


def _year_chunks(start: date, end: date):
    y = start.year
    while y <= end.year:
        s = max(start, date(y, 1, 1)); e = min(end, date(y, 12, 31))
        yield y, s, e
        y += 1


def _fetch_chunked(kind: str, loc: str, start: date, end: date, fetch_fn, ttl_s: int = 6 * 3600) -> pd.DataFrame:
    """Per-year CSV cache. Completed years are cached forever; the current year expires after ttl_s."""
    frames = []
    today = date.today()
    for y, s, e in _year_chunks(start, end):
        p = _cache_path(kind, loc, y)
        if p.exists() and (OFFLINE or y < today.year or (time.time() - p.stat().st_mtime) < ttl_s):
            frames.append(_read_cache(p))
            continue
        ys, ye = date(y, 1, 1), min(date(y, 12, 31), today - timedelta(days=1 if kind == "era5" else 0))
        if kind == "cams":
            ys = max(ys, CAMS_START)
        if kind.startswith("prevruns"):
            ys = max(ys, PREV_RUNS_START)
        if ys > ye:
            continue
        df = fetch_fn(ys, ye)
        df.assign(time=df["time"].dt.tz_convert("UTC")).to_csv(p, index=False)
        frames.append(df)
    if not frames:
        raise WeatherUnavailable(f"no {kind} data for {start}..{end}")
    out = pd.concat(frames).drop_duplicates("time").sort_values("time")
    lo = pd.Timestamp(start, tz=TZ); hi = pd.Timestamp(end, tz=TZ) + pd.Timedelta(days=1)
    return out[(out["time"] >= lo) & (out["time"] < hi)].reset_index(drop=True)


def _base(lat: float, lon: float) -> dict:
    return {"latitude": lat, "longitude": lon, "timezone": TZ}


# ---------- public API ----------

def era5_hourly(lat: float, lon: float, start: date, end: date, loc: str = "delhi") -> pd.DataFrame:
    def f(s, e):
        # ERA5 archive lags ~5 days; request up to what exists.
        return _hourly_frame(_get(URL_ERA5, {**_base(lat, lon), "start_date": s.isoformat(),
                                             "end_date": e.isoformat(), "hourly": ",".join(MET_VARS)}))
    return _fetch_chunked("era5", loc, start, end, f)


def archived_forecast_hourly(lat: float, lon: float, start: date, end: date, loc: str = "delhi") -> pd.DataFrame:
    """Day-1-lead archived forecasts (Previous Runs API) for met variables; BLH from the
    Historical Forecast API (short-lead), because Previous Runs does not provide BLH."""
    def f_prev(s, e):
        vars_ = [f"{v}_previous_day1" for v in MET_VARS if v != "boundary_layer_height"]
        d = _get(URL_PREV_RUNS, {**_base(lat, lon), "start_date": s.isoformat(), "end_date": e.isoformat(),
                                 "hourly": ",".join(vars_)})
        return _hourly_frame(d, {v: v.replace("_previous_day1", "") for v in vars_})

    def f_blh(s, e):
        d = _get(URL_HIST_FC, {**_base(lat, lon), "start_date": max(s, HIST_FC_BLH_START).isoformat(),
                               "end_date": e.isoformat(), "hourly": "boundary_layer_height"})
        return _hourly_frame(d)

    prev = _fetch_chunked("prevruns_d1", loc, max(start, PREV_RUNS_START), end, f_prev)
    try:
        blh = _fetch_chunked("histfc_blh", loc, max(start, HIST_FC_BLH_START), end, f_blh)
        prev = prev.merge(blh[["time", "boundary_layer_height"]], on="time", how="left")
    except WeatherUnavailable:
        prev["boundary_layer_height"] = float("nan")
    return prev


def cams_hourly(lat: float, lon: float, start: date, end: date, loc: str = "delhi") -> pd.DataFrame:
    def f(s, e):
        return _hourly_frame(_get(URL_AQ, {**_base(lat, lon), "start_date": s.isoformat(),
                                           "end_date": e.isoformat(), "hourly": ",".join(CAMS_VARS)}))
    return _fetch_chunked("cams", loc, max(start, CAMS_START), end, f)


def _live(kind: str, url: str, params: dict, loc: str) -> pd.DataFrame:
    p = CACHE / f"live_{kind}_{CACHE_VERSION}_{loc}.csv"
    if p.exists() and (OFFLINE or time.time() - p.stat().st_mtime < LIVE_TTL_S):
        return _read_cache(p)
    try:
        df = _hourly_frame(_get(url, params))
    except WeatherUnavailable:
        if p.exists():
            return _read_cache(p)  # stale cache is better than nothing; caller sees fetched_at
        raise
    df.assign(time=df["time"].dt.tz_convert("UTC")).to_csv(p, index=False)
    return df


def live_forecast_hourly(lat: float, lon: float, loc: str = "delhi") -> pd.DataFrame:
    return _live("met", URL_FORECAST, {**_base(lat, lon), "hourly": ",".join(MET_VARS),
                                        "past_days": 2, "forecast_days": 3}, loc)


def live_cams_hourly(lat: float, lon: float, loc: str = "delhi") -> pd.DataFrame:
    return _live("cams", URL_AQ, {**_base(lat, lon), "hourly": ",".join(CAMS_VARS),
                                   "past_days": 2, "forecast_days": 3}, loc)


def live_cache_time(kind: str, loc: str = "delhi") -> str | None:
    p = CACHE / f"live_{kind}_{CACHE_VERSION}_{loc}.csv"
    return datetime.fromtimestamp(p.stat().st_mtime).isoformat(timespec="seconds") if p.exists() else None
