"""Phase 3: fetch and cache weather + CAMS for Delhi (and live forecasts)."""
from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pandas as pd

from config.settings import CITY_DAILY_CSV, load_json
from saansplan.weather import openmeteo as om


def main() -> None:
    city = pd.read_csv(CITY_DAILY_CSV, parse_dates=["date"])
    start = (city["date"].min() - pd.Timedelta(days=2)).date()
    end = date.today()
    loc = next(l for l in load_json("locations.json")["locations"] if l["id"] == "delhi")
    lat, lon = loc["lat"], loc["lon"]
    era = om.era5_hourly(lat, lon, start, end)
    print(f"ERA5 hourly: {len(era)} rows {era.time.min()} -> {era.time.max()}, BLH non-null={era.boundary_layer_height.notna().sum()}")
    arc = om.archived_forecast_hourly(lat, lon, om.PREV_RUNS_START, end)
    print(f"Archived forecast hourly: {len(arc)} rows {arc.time.min()} -> {arc.time.max()}, BLH non-null={arc.boundary_layer_height.notna().sum()}")
    cams = om.cams_hourly(lat, lon, om.CAMS_START, end)
    print(f"CAMS hourly: {len(cams)} rows {cams.time.min()} -> {cams.time.max()}, pm2_5 non-null={cams.pm2_5.notna().sum()}")
    live = om.live_forecast_hourly(lat, lon)
    lc = om.live_cams_hourly(lat, lon)
    print(f"Live forecast: {live.time.min()} -> {live.time.max()}; live CAMS: {lc.time.min()} -> {lc.time.max()}")


if __name__ == "__main__":
    main()
