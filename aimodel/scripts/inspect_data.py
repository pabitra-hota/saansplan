"""Phase 1: inspect every dataset file and write outputs/data_quality_report.json."""
from __future__ import annotations

import json
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import numpy as np
import pandas as pd

from config.settings import OUTPUTS_DIR, ROOT, ROOT_PROCESSED_DIR, TZ
from saansplan.data import loader as L


def _range(s: pd.Series) -> dict:
    s = s.dropna()
    return {"first": str(s.min()) if len(s) else None, "last": str(s.max()) if len(s) else None}


def _num_summary(s: pd.Series) -> dict:
    s = s.dropna()
    if not len(s):
        return {"count": 0}
    return {"count": int(len(s)), "min": float(s.min()), "p50": float(s.median()),
            "p99": float(s.quantile(0.99)), "max": float(s.max()), "negatives": int((s < 0).sum())}


def _daily_gaps(dates: pd.Series) -> dict:
    d = pd.DatetimeIndex(dates.dropna().sort_values().unique())
    full = pd.date_range(d.min(), d.max(), freq="D")
    missing = full.difference(d)
    return {"expected_days": len(full), "missing_days": len(missing),
            "missing_sample": [str(x.date()) for x in missing[:10]]}


def inspect_city_aqi(path: Path) -> dict:
    df = L.read_city_aqi(path)
    return {
        "kind": "city_daily_aqi", "frequency": "daily", "rows": len(df), "columns": list(df.columns),
        "dtypes": {c: str(t) for c, t in df.dtypes.items()}, "date_range": _range(df["date"]),
        "date_format": "%Y-%m-%d", "missing": df.isna().sum().astype(int).to_dict(),
        "duplicate_dates": int(df["date"].duplicated().sum()), "aqi": _num_summary(df["aqi"]),
        "out_of_range_0_500": int(((df["aqi"] < 0) | (df["aqi"] > 500)).sum()),
        "gaps": _daily_gaps(df["date"]), "units": "Indian AQI (unitless)",
        "notes": ["Leading '#' source comment line and UTF-8 BOM", "Unnamed trailing column = stations reporting (e.g. 59/59)"],
    }


def inspect_city_pm25(path: Path) -> dict:
    df = L.read_city_pm25(path)
    return {
        "kind": "city_daily_pm25", "frequency": "daily", "rows": len(df), "columns": list(df.columns),
        "dtypes": {c: str(t) for c, t in df.dtypes.items()}, "date_range": _range(df["date"]),
        "missing": df.isna().sum().astype(int).to_dict(), "duplicate_dates": int(df["date"].duplicated().sum()),
        "pm25": _num_summary(df["pm25"]), "hours_measured": _num_summary(df["hours_measured"]),
        "days_below_16h": int((df["hours_measured"] < 16).sum()), "gaps": _daily_gaps(df["date"]),
        "units": "µg/m³", "notes": ["Source comment: a day's value is shown when at least 16 hours were measured"],
    }


def inspect_station_2024(sid: str, path: Path) -> dict:
    df = L.read_station_2024(path)
    step = df["timestamp"].sort_values().diff().dt.total_seconds().div(60).mode()
    pols = [c for c in L.POLLUTANT_COLS.values() if c in df.columns]
    return {
        "kind": "station_15min", "station_id": sid, "cpcb_site": sorted(df["cpcb_site"].dropna().unique().tolist()),
        "station_names": sorted(df["station_name"].dropna().unique().tolist()),
        "frequency_minutes": float(step.iloc[0]) if len(step) else None, "rows": len(df),
        "timestamp_format": "ISO8601 with +0000 (UTC) -> converted to " + TZ,
        "date_range": _range(df["timestamp"]), "duplicate_timestamps": int(df["timestamp"].duplicated().sum()),
        "missing_fraction": {c: round(float(df[c].isna().mean()), 3) for c in pols + [c for c in L.MET_COLS.values() if c in df.columns]},
        "pollutants": {c: _num_summary(df[c]) for c in pols},
        "coordinates_in_file": False, "units": {"pm25": "µg/m³", "pm10": "µg/m³", "no2": "µg/m³", "so2": "µg/m³", "co": "mg/m³", "o3": "µg/m³"},
    }


def inspect_legacy(sid: str, path: Path, city_aqi: pd.DataFrame) -> dict:
    df, stats = L.read_station_matrix(path)
    v = df["value"]
    daily = df.set_index("timestamp")["value"].resample("D").agg(["mean", "count"])
    daily = daily[daily["count"] >= 18]
    daily.index = daily.index.tz_localize(None)
    merged = daily.join(city_aqi.set_index("date")["aqi"], how="inner").dropna()
    corr = float(merged["mean"].corr(merged["aqi"])) if len(merged) > 30 else None
    return {
        "kind": "station_hourly_matrix", "station_id": sid, "layout": "Month-YYYY blocks, day rows x 24 hour columns",
        "parse_stats": stats, "hourly_rows": len(df), "non_null_values": int(v.notna().sum()),
        "date_range": _range(df.loc[v.notna(), "timestamp"]), "values": _num_summary(v),
        "cells_equal_500": int((v == 500).sum()), "cells_above_500": int((v > 500).sum()),
        "daily_mean_corr_with_city_aqi": corr, "days_compared": int(len(merged)),
        "unit_inference": "No pollutant label in file. Values are capped at 500 -> most likely hourly AQI (unit unverified).",
        "md5": L.md5(path),
    }


def main() -> dict:
    report = {"generated_at": datetime.now().isoformat(timespec="seconds"), "root": str(ROOT), "files": {}, "findings": []}
    missing = [s for s in L.ALL_STEMS if L.find_file(s) is None]
    if missing:
        report["missing_files"] = missing

    for stem in L.ALL_STEMS:
        p = L.find_file(stem)
        if p is None:
            continue
        report["files"][p.name] = {"path": str(p.relative_to(ROOT)), "format": L.sniff_format(p),
                                   "bytes": p.stat().st_size, "md5": L.md5(p)}

    city_aqi = L.read_city_aqi()
    report["files"][L.find_file(L.CITY_AQI_FILE).name].update(inspect_city_aqi(L.find_file(L.CITY_AQI_FILE)))
    report["files"][L.find_file(L.CITY_PM25_FILE).name].update(inspect_city_pm25(L.find_file(L.CITY_PM25_FILE)))
    for sid, stem in L.STATION_2024.items():
        p = L.find_file(stem)
        if p:
            report["files"][p.name].update(inspect_station_2024(sid, p))
    for sid, stem in L.STATION_LEGACY.items():
        p = L.find_file(stem)
        if p:
            report["files"][p.name].update(inspect_legacy(sid, p, city_aqi))

    # ipo vs ITO
    ipo, ihbas = L.find_file("ipo2017-2023"), L.find_file("ihbas2017-2023")
    if ipo and ihbas:
        same = L.md5(ipo) == L.md5(ihbas)
        decision = "duplicate_of_ihbas" if same else "unknown_station_ipo"
        report["ipo_decision"] = {
            "decision": decision, "identical_to_ihbas": same,
            "reason": ("ipo2017-2023 has the same MD5 hash as ihbas2017-2023, so it is a copy of IHBAS, not ITO. "
                       "It has no station-name column, and it cannot be correlated with ITO 2024-25 because the periods do not overlap. Excluded.")
            if same else "Could not verify the station identity; kept as unknown_station_ipo.",
        }
        report["findings"].append(f"ipo2017-2023: {decision}")

    # overlaps
    report["overlaps"] = {
        "city_aqi_vs_city_pm25": "both daily, 2015 -> 2026-11; joined on date",
        "legacy_2017_23_vs_2024_25": "no temporal overlap; units differ (legacy likely hourly AQI vs µg/m³) -> not merged",
    }
    report["root_processed_dir_present"] = ROOT_PROCESSED_DIR.exists()

    out = OUTPUTS_DIR / "data_quality_report.json"
    out.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")

    # short summary
    print("=== SaansPlan data-quality summary ===")
    for name, info in report["files"].items():
        dr = info.get("date_range", {})
        print(f"- {name:32s} {info.get('format')}  {info.get('kind','?'):22s} rows={info.get('rows', info.get('hourly_rows'))}  {dr.get('first','')[:10]} -> {dr.get('last','')[:10]}")
    ca = report["files"]["delhi-daily-aqi.csv"]
    print(f"City AQI: missing days={ca['gaps']['missing_days']}, blank aqi={ca['missing'].get('aqi')}, dup dates={ca['duplicate_dates']}")
    cp = report["files"]["delhi-PM2.5-daily.csv"]
    print(f"City PM2.5: missing days={cp['gaps']['missing_days']}, days <16h={cp['days_below_16h']}")
    for name, info in report["files"].items():
        if info.get("kind") == "station_hourly_matrix":
            print(f"Legacy {info['station_id']}: corr(daily mean, city AQI)={info['daily_mean_corr_with_city_aqi']}, cells==500: {info['cells_equal_500']}, parse={info['parse_stats']}")
    if "ipo_decision" in report:
        print("ipo decision:", report["ipo_decision"]["decision"])
    print(f"Report -> {out.relative_to(ROOT)}")
    return report


if __name__ == "__main__":
    main()
