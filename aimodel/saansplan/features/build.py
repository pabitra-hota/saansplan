"""ONE feature module shared by training and inference.

Timeline for a row (anchor date A, horizon h, target date T = A + h):
- issue time = A 18:00 IST.
- City AQI(D) comes from the CPCB 4 PM bulletin -> available at D 16:00. AQI lags start at A.
- City PM2.5(D) is a calendar-day mean -> complete at D+1 00:00. PM2.5 lags start at A-1.
- Weather for T (and the night before T) is a FORECAST at issue time. In training it comes from
  ERA5 (observed_weather, "perfect prognosis"), at inference from the Forecast API, and in the
  realistic evaluation from archived day-1 forecasts.
Every observation input's availability timestamp is asserted to be <= issue time.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from config.settings import ISSUE_HOUR

# Deepavali (main day). Source: Government of India gazetted holiday lists / public calendars.
DIWALI_DATES = pd.to_datetime([
    "2015-11-11", "2016-10-30", "2017-10-19", "2018-11-07", "2019-10-27", "2020-11-14",
    "2021-11-04", "2022-10-24", "2023-11-12", "2024-10-31", "2025-10-20", "2026-11-08",
])
DIWALI_WINDOW = (-2, 3)   # days before/after the festival flagged

AQI_AVAILABLE_HOUR = 16   # CPCB daily bulletin at 4 PM
AQI_LAGS = [0, 1, 2, 6, 13]       # days before anchor -> "lag 1,2,3,7,14 days before target" for h=1
PM_LAGS = [1, 2, 3, 7, 14]        # PM2.5 at A-1 is the latest complete day
ROLL_WINDOWS = [3, 7, 14]

WEATHER_COLS = ["temperature_2m", "relative_humidity_2m", "dew_point_2m", "wind_speed_10m",
                "wind_direction_10m", "precipitation", "surface_pressure", "cloud_cover", "boundary_layer_height"]


class LeakageError(AssertionError):
    pass


def issue_time(anchor: pd.Timestamp) -> pd.Timestamp:
    return pd.Timestamp(anchor).normalize() + pd.Timedelta(hours=ISSUE_HOUR)


def availability(kind: str, day: pd.Timestamp) -> pd.Timestamp:
    day = pd.Timestamp(day).normalize()
    if kind == "aqi":
        return day + pd.Timedelta(hours=AQI_AVAILABLE_HOUR)
    if kind == "pm25":
        return day + pd.Timedelta(days=1)
    raise ValueError(kind)


def check_no_leakage(anchor, used: list[tuple[str, int]]) -> None:
    """used: (kind, days_before_anchor). Raises LeakageError if any input is not available at issue."""
    it = issue_time(anchor)
    for kind, k in used:
        avail = availability(kind, pd.Timestamp(anchor) - pd.Timedelta(days=k))
        if avail > it:
            raise LeakageError(f"{kind} from {k} days before anchor is available {avail}, after issue {it}")


# ---------------- weather aggregation ----------------

def daily_weather(wx: pd.DataFrame) -> pd.DataFrame:
    """Hourly IST weather -> per-target-date aggregates (day T) + 'tonight' (T-1 18:00 -> T 06:00)."""
    w = wx.copy()
    w["time"] = pd.to_datetime(w["time"])
    if w["time"].dt.tz is not None:
        w["time"] = w["time"].dt.tz_localize(None)
    w = w.set_index("time").sort_index()
    for c in WEATHER_COLS:
        if c not in w.columns:
            w[c] = np.nan
    w["ws_ms"] = w["wind_speed_10m"] / 3.6
    w["vent"] = w["boundary_layer_height"] * w["ws_ms"]
    rad = np.deg2rad(w["wind_direction_10m"])
    w["wd_u"], w["wd_v"] = np.sin(rad), np.cos(rad)

    day = w.resample("D")
    out = pd.DataFrame({
        "wx_wind_mean": day["wind_speed_10m"].mean(), "wx_wind_min": day["wind_speed_10m"].min(),
        "wx_wind_max": day["wind_speed_10m"].max(),
        "wx_blh_mean": day["boundary_layer_height"].mean(), "wx_blh_min": day["boundary_layer_height"].min(),
        "wx_blh_max": day["boundary_layer_height"].max(),
        "wx_temp_mean": day["temperature_2m"].mean(), "wx_temp_min": day["temperature_2m"].min(),
        "wx_temp_max": day["temperature_2m"].max(),
        "wx_rh_mean": day["relative_humidity_2m"].mean(), "wx_rh_min": day["relative_humidity_2m"].min(),
        "wx_rh_max": day["relative_humidity_2m"].max(),
        "wx_dew_mean": day["dew_point_2m"].mean(),
        "wx_rain_sum": day["precipitation"].sum(min_count=12),
        "wx_pressure_mean": day["surface_pressure"].mean(),
        "wx_cloud_mean": day["cloud_cover"].mean(),
        "wx_wd_sin": day["wd_u"].mean(), "wx_wd_cos": day["wd_v"].mean(),
        "wx_vent_mean": day["vent"].mean(),
    })
    # require reasonable coverage: at least 18 valid hourly temperature values
    out.loc[day["temperature_2m"].count() < 18, :] = np.nan
    # tonight window for target T: [T-1 18:00, T 06:00)
    shifted = w[["wind_speed_10m", "boundary_layer_height"]].copy()
    shifted.index = shifted.index + pd.Timedelta(hours=6)   # T-1 18:00 -> T 00:00 ; T 06:00 -> T 12:00
    night = shifted[shifted.index.hour < 12].resample("D").agg(["mean", "count"])
    out["wx_night_wind_mean"] = night[("wind_speed_10m", "mean")].where(night[("wind_speed_10m", "count")] >= 9)
    out["wx_night_blh_mean"] = night[("boundary_layer_height", "mean")].where(night[("boundary_layer_height", "count")] >= 9)
    # ---- v2 Delhi stagnation / inversion / fog proxies (same target day T) ----
    hr = w.index.hour
    morning, evening = w[hr <= 8], w[hr >= 18]
    out["wx_dtr"] = out["wx_temp_max"] - out["wx_temp_min"]                       # diurnal range (inversion proxy)
    out["wx_dpd_mean"] = (w["temperature_2m"] - w["dew_point_2m"]).resample("D").mean()   # dew-point depression (fog)
    out["wx_rh_morning_max"] = morning["relative_humidity_2m"].resample("D").max()
    out["wx_blh_morning_min"] = morning["boundary_layer_height"].resample("D").min()
    out["wx_evening_wind_mean"] = evening["wind_speed_10m"].resample("D").mean()
    out["wx_evening_blh_mean"] = evening["boundary_layer_height"].resample("D").mean()
    out["wx_calm_hours"] = (w["wind_speed_10m"] < 5).astype(float).where(w["wind_speed_10m"].notna()).resample("D").sum(min_count=18)
    wd = w["wind_direction_10m"]
    out["wx_nw_share"] = ((wd >= 270) & (wd <= 360)).astype(float).where(wd.notna()).resample("D").mean()
    for col, name, how in (("shortwave_radiation", "wx_sw_sum", "sum"), ("wind_gusts_10m", "wx_gust_max", "max"),
                           ("vapour_pressure_deficit", "wx_vpd_mean", "mean")):
        g = w[col].resample("D")
        out[name] = (g.sum(min_count=18) if how == "sum" else getattr(g, how)()).where(g.count() >= 18)
    out.loc[day["temperature_2m"].count() < 18, :] = np.nan
    out.index.name = "date"
    return out


# previous-day weather (T-1): for h=1 this is the issue day itself, observed by 18:00 / forecast for the night
PREV_DAY_SOURCE = ["wx_wind_mean", "wx_blh_mean", "wx_vent_mean", "wx_rh_mean", "wx_calm_hours", "wx_temp_min", "wx_rain_sum"]
PREV_DAY_FEATURES = [c.replace("wx_", "wxp_") for c in PREV_DAY_SOURCE]
WEATHER_FEATURES_V2 = ["wx_dtr", "wx_dpd_mean", "wx_rh_morning_max", "wx_blh_morning_min", "wx_evening_wind_mean",
                       "wx_evening_blh_mean", "wx_calm_hours", "wx_nw_share", "wx_sw_sum", "wx_gust_max", "wx_vpd_mean"] + PREV_DAY_FEATURES


WEATHER_FEATURES = ["wx_wind_mean", "wx_wind_min", "wx_wind_max", "wx_blh_mean", "wx_blh_min", "wx_blh_max",
                    "wx_temp_mean", "wx_temp_min", "wx_temp_max", "wx_rh_mean", "wx_rh_min", "wx_rh_max",
                    "wx_dew_mean", "wx_rain_sum", "wx_pressure_mean", "wx_cloud_mean", "wx_wd_sin", "wx_wd_cos",
                    "wx_vent_mean", "wx_night_wind_mean", "wx_night_blh_mean"]


# ---------------- feature table ----------------

def _obs_features(city: pd.DataFrame) -> tuple[pd.DataFrame, list[tuple[str, int]]]:
    """Per anchor date A: lags/rolls of observations. Returns features indexed by A and the list
    of (kind, days_before_anchor) actually used (for the leakage assertion)."""
    s = city.set_index("date").sort_index().asfreq("D")
    aqi, pm = s["aqi"], s["pm25"]
    f = pd.DataFrame(index=s.index)
    used: list[tuple[str, int]] = []
    for k in AQI_LAGS:
        f[f"aqi_lag{k}"] = aqi.shift(k); used.append(("aqi", k))
    for k in PM_LAGS:
        f[f"pm25_lag{k}"] = pm.shift(k); used.append(("pm25", k))
    for w in ROLL_WINDOWS:
        f[f"aqi_roll{w}_mean"] = aqi.rolling(w, min_periods=max(2, w // 2)).mean()
        f[f"aqi_roll{w}_std"] = aqi.rolling(w, min_periods=max(2, w // 2)).std()
        pm1 = pm.shift(1)
        f[f"pm25_roll{w}_mean"] = pm1.rolling(w, min_periods=max(2, w // 2)).mean()
        f[f"pm25_roll{w}_std"] = pm1.rolling(w, min_periods=max(2, w // 2)).std()
        used += [("aqi", w - 1), ("pm25", w)]
    f["aqi_change"] = aqi - aqi.shift(1)
    f["pm25_change"] = pm.shift(1) - pm.shift(2)
    return f, used


def _calendar(target: pd.DatetimeIndex) -> pd.DataFrame:
    t = pd.DatetimeIndex(target)
    doy = t.day_of_year.values
    out = pd.DataFrame(index=t)
    out["cal_month_sin"] = np.sin(2 * np.pi * (t.month.values - 1) / 12)
    out["cal_month_cos"] = np.cos(2 * np.pi * (t.month.values - 1) / 12)
    out["cal_doy_sin"] = np.sin(2 * np.pi * doy / 365.25)
    out["cal_doy_cos"] = np.cos(2 * np.pi * doy / 365.25)
    out["cal_wday_sin"] = np.sin(2 * np.pi * t.day_of_week.values / 7)
    out["cal_wday_cos"] = np.cos(2 * np.pi * t.day_of_week.values / 7)
    diff = np.full(len(t), 999)
    for d in DIWALI_DATES:
        dd = (t - d).days.values
        diff = np.where(np.abs(dd) < np.abs(diff), dd, diff)
    out["diwali_window"] = ((diff >= DIWALI_WINDOW[0]) & (diff <= DIWALI_WINDOW[1])).astype(int)
    return out


FEATURE_VERSIONS = ("v1", "v2")


def feature_columns(include_weather: bool = True, version: str = "v1") -> list[str]:
    f, _ = _obs_features(pd.DataFrame({"date": pd.date_range("2020-01-01", periods=20), "aqi": 1.0, "pm25": 1.0}))
    cols = list(f.columns) + list(_calendar(pd.DatetimeIndex(["2020-01-01"])).columns)
    if include_weather:
        cols += WEATHER_FEATURES
        if version == "v2":
            cols += WEATHER_FEATURES_V2
    return cols


def build_table(city: pd.DataFrame, wx_daily: pd.DataFrame | None, horizon: int,
                include_weather: bool = True, anchors: list | None = None) -> pd.DataFrame:
    """Rows keyed by anchor date. Columns: anchor, target_date, features (fixed order), targets.
    Targets are NaN when the future is unknown (inference rows)."""
    obs, used = _obs_features(city)
    for a in obs.index[:1]:
        check_no_leakage(a, used)   # structural check (same offsets for every row)
    idx = obs.index if anchors is None else pd.DatetimeIndex(pd.to_datetime(anchors))
    obs = obs.reindex(idx)
    tdates = idx + pd.Timedelta(days=horizon)
    cal = _calendar(tdates)
    cal.index = idx
    parts = [obs, cal]
    if include_weather:
        allw = WEATHER_FEATURES + [c for c in WEATHER_FEATURES_V2 if c not in PREV_DAY_FEATURES]
        if wx_daily is None:
            wxf = pd.DataFrame(np.nan, index=idx, columns=allw + PREV_DAY_FEATURES)
        else:
            wxf = wx_daily.reindex(columns=allw).reindex(tdates)
            wxf.index = idx
            prev = wx_daily.reindex(columns=PREV_DAY_SOURCE).reindex(tdates - pd.Timedelta(days=1))
            prev.columns = PREV_DAY_FEATURES
            prev.index = idx
            wxf = pd.concat([wxf, prev], axis=1)
        parts.append(wxf)
    X = pd.concat(parts, axis=1)[feature_columns(include_weather, "v2" if include_weather else "v1")]
    s = city.set_index("date").sort_index()
    out = X.copy()
    out.insert(0, "target_date", tdates)
    out.insert(0, "anchor", idx)
    out["y_aqi"] = s["aqi"].reindex(tdates).values
    out["y_pm25"] = s["pm25"].reindex(tdates).values
    out["base_aqi"] = out["aqi_lag0"]          # persistence reference for AQI
    out["base_pm25"] = out["pm25_lag1"]        # latest complete PM2.5 day
    out["issue_time"] = [issue_time(a) for a in idx]
    out["obs_max_available"] = [max(availability(k, a - pd.Timedelta(days=d)) for k, d in used) for a in idx]
    if (out["obs_max_available"] > out["issue_time"]).any():
        raise LeakageError("observation input available after issue time")
    return out.reset_index(drop=True)
