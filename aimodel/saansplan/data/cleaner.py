"""Cleaning rules: IST, numeric coercion, drop negatives/duplicates, coverage thresholds.
Never interpolates or fabricates target values; gaps stay explicit (NaN)."""
from __future__ import annotations

import numpy as np
import pandas as pd

from config.settings import AQI_MAX, AQI_MIN

HOURLY_MIN_COVERAGE = 0.75   # 15-min -> hourly needs >= 3 of 4 slots
DAILY_MIN_HOURS = 18         # station daily mean needs >= 18 valid hours
CITY_PM25_MIN_HOURS = 16     # source's own rule for the city PM2.5 series


def clean_city_daily(aqi: pd.DataFrame, pm: pd.DataFrame) -> pd.DataFrame:
    a = aqi.dropna(subset=["date"]).drop_duplicates("date", keep="first").copy()
    a.loc[(a["aqi"] < AQI_MIN) | (a["aqi"] > AQI_MAX), "aqi"] = np.nan
    p = pm.dropna(subset=["date"]).drop_duplicates("date", keep="first").copy()
    p.loc[p["pm25"] < 0, "pm25"] = np.nan
    p.loc[p["hours_measured"] < CITY_PM25_MIN_HOURS, "pm25"] = np.nan
    start = min(a["date"].min(), p["date"].min())
    end = max(a["date"].max(), p["date"].max())
    idx = pd.DataFrame({"date": pd.date_range(start, end, freq="D")})   # explicit gaps
    out = idx.merge(a[["date", "aqi", "category", "main_pollutant", "stations_reporting"]], on="date", how="left")
    out = out.merge(p[["date", "pm25", "hours_measured"]], on="date", how="left")
    return out


def to_hourly(df15: pd.DataFrame, value_cols: list[str], slots_per_hour: int = 4) -> pd.DataFrame:
    """Average 15-minute values to hourly; keep an hour only if >= 75% of slots are valid."""
    d = df15.drop_duplicates("timestamp").set_index("timestamp").sort_index()
    for c in value_cols:
        d.loc[d[c] < 0, c] = np.nan
    g = d[value_cols].resample("h")
    mean, count = g.mean(), g.count()
    need = int(np.ceil(HOURLY_MIN_COVERAGE * slots_per_hour))
    mean = mean.where(count >= need)
    return mean.reset_index()


def to_daily(hourly: pd.DataFrame, value_cols: list[str]) -> pd.DataFrame:
    d = hourly.set_index("timestamp")
    g = d[value_cols].resample("D")
    mean, count = g.mean(), g.count()
    mean = mean.where(count >= DAILY_MIN_HOURS)
    mean.index = mean.index.tz_localize(None).normalize()
    return mean.reset_index().rename(columns={"timestamp": "date"})
