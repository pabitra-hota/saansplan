"""Validation helpers shared by cleaning, inference and tests."""
from __future__ import annotations

import pandas as pd

from config.settings import AQI_MAX, AQI_MIN


class ValidationError(ValueError):
    pass


def require_columns(df: pd.DataFrame, cols: list[str], name: str = "frame") -> None:
    missing = [c for c in cols if c not in df.columns]
    if missing:
        raise ValidationError(f"{name}: missing columns {missing}")


def parse_dates(s: pd.Series, fmt: str = "%Y-%m-%d") -> pd.Series:
    """Strict date parsing; invalid strings become NaT (counted by the caller)."""
    return pd.to_datetime(s, format=fmt, errors="coerce")


def validate_aqi(value: float) -> float:
    if value is None or pd.isna(value):
        raise ValidationError("AQI is missing")
    if value < AQI_MIN or value > AQI_MAX:
        raise ValidationError(f"AQI {value} outside {AQI_MIN}-{AQI_MAX}")
    return float(value)


def validate_city_daily(df: pd.DataFrame) -> dict:
    require_columns(df, ["date", "aqi", "pm25"], "city_daily")
    problems = {
        "duplicate_dates": int(df["date"].duplicated().sum()),
        "aqi_out_of_range": int(((df["aqi"] < AQI_MIN) | (df["aqi"] > AQI_MAX)).sum()),
        "negative_pm25": int((df["pm25"] < 0).sum()),
        "unsorted": bool(not df["date"].is_monotonic_increasing),
    }
    if any(problems.values()):
        raise ValidationError(f"city_daily failed validation: {problems}")
    return problems
