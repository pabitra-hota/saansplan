"""Phase 2: build cleaned datasets into data/processed/."""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pandas as pd

from config.settings import (CITY_DAILY_CSV, OUTPUTS_DIR, STATION_AQI_LEGACY_CSV, STATION_DAILY_CSV,
                             STATION_HOURLY_CSV)
from saansplan.data import cleaner, loader as L
from saansplan.data.validator import validate_city_daily


def main() -> None:
    city = cleaner.clean_city_daily(L.read_city_aqi(), L.read_city_pm25())
    validate_city_daily(city)
    city.to_csv(CITY_DAILY_CSV, index=False)
    print(f"city daily: {len(city)} days {city.date.min().date()} -> {city.date.max().date()}, "
          f"aqi NaN={city.aqi.isna().sum()}, pm25 NaN={city.pm25.isna().sum()}")

    hourly_frames, daily_frames = [], []
    for sid, stem in L.STATION_2024.items():
        p = L.find_file(stem)
        if p is None:
            continue
        raw = L.read_station_2024(p)
        cols = [c for c in list(L.POLLUTANT_COLS.values()) + list(L.MET_COLS.values()) if c in raw.columns]
        h = cleaner.to_hourly(raw[["timestamp"] + cols], cols)
        h.insert(1, "station_id", sid)
        d = cleaner.to_daily(h, cols)
        d.insert(1, "station_id", sid)
        hourly_frames.append(h); daily_frames.append(d)
        print(f"  {sid}: hourly rows={len(h)}, valid pm25 hours={h.pm25.notna().sum()}, valid pm25 days={d.pm25.notna().sum()}")
    pd.concat(hourly_frames).to_csv(STATION_HOURLY_CSV, index=False)
    pd.concat(daily_frames).to_csv(STATION_DAILY_CSV, index=False)

    legacy = []
    for sid, stem in L.STATION_LEGACY.items():
        if sid == "unknown_station_ipo":
            continue  # byte-identical duplicate of IHBAS (see data_quality_report.json)
        p = L.find_file(stem)
        if p is None:
            continue
        df, _ = L.read_station_matrix(p)
        df = df.dropna(subset=["value"])
        df = df[(df["value"] >= 0)].drop_duplicates("timestamp")
        df.insert(1, "station_id", sid)
        df = df.rename(columns={"value": "aqi_hourly_unverified"})
        legacy.append(df)
    leg = pd.concat(legacy)
    leg.to_csv(STATION_AQI_LEGACY_CSV, index=False)

    # Level check of legacy values vs city AQI (supports the "hourly AQI" reading)
    ld = leg.set_index("timestamp").groupby("station_id")["aqi_hourly_unverified"].resample("D").mean().reset_index()
    ld["date"] = ld["timestamp"].dt.tz_localize(None)
    m = ld.merge(city[["date", "aqi", "pm25"]], on="date").dropna()
    ratio = {s: {"mean_ratio_to_city_aqi": round(float(g["aqi_hourly_unverified"].mean() / g["aqi"].mean()), 3),
                 "mean_ratio_to_city_pm25": round(float(g["aqi_hourly_unverified"].mean() / g["pm25"].mean()), 3)}
             for s, g in m.groupby("station_id")}
    print("legacy level ratios:", ratio)
    (OUTPUTS_DIR / "legacy_unit_check.json").write_text(json.dumps(ratio, indent=2))


if __name__ == "__main__":
    main()
