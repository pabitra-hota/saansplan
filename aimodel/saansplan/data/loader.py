"""Read the raw dataset files exactly as delivered (never modifies them)."""
from __future__ import annotations

import csv
import hashlib
import io
import re
from pathlib import Path

import numpy as np
import pandas as pd

from config.settings import RAW_DIRS, TZ

CITY_AQI_FILE = "delhi-daily-aqi"
CITY_PM25_FILE = "delhi-PM2.5-daily"
STATION_2024 = {  # station_id -> file stem
    "dtu": "del-dtu-cpcb-2024-25",
    "ihbas": "del-ihbas-cpcb-2024-25",
    "ito": "del-ito-cpcb-2024-25",
    "sirifort": "del-sirifort-cpcb-2024-25",
}
STATION_LEGACY = {
    "dtu": "dtu2017-2023",
    "ihbas": "ihbas2017-2023",
    "sirifort": "sirifort2017-2023",
    "unknown_station_ipo": "ipo2017-2023",
}
ALL_STEMS = [CITY_AQI_FILE, CITY_PM25_FILE, *STATION_2024.values(), *STATION_LEGACY.values()]

POLLUTANT_COLS = {
    "PM2.5 (µg/m³)": "pm25", "PM10 (µg/m³)": "pm10", "NO2 (µg/m³)": "no2",
    "SO2 (µg/m³)": "so2", "CO (mg/m³)": "co", "Ozone (µg/m³)": "o3",
}
MET_COLS = {"AT (°C)": "at_c", "RH (%)": "rh", "WS (m/s)": "ws_ms", "WD (deg)": "wd_deg", "BP (mmHg)": "bp_mmhg"}


def find_file(stem: str) -> Path | None:
    """Locate a raw file by stem in raw/ then project root; any of .csv/.xlsx/.xls."""
    for d in RAW_DIRS:
        for ext in (".csv", ".xlsx", ".xls", ""):
            p = d / f"{stem}{ext}"
            if p.is_file():
                return p
    return None


def sniff_format(path: Path) -> str:
    """Detect the real format from magic bytes, not the extension."""
    head = path.read_bytes()[:8]
    if head.startswith(b"PK\x03\x04"):
        return "xlsx"
    if head.startswith(b"\xd0\xcf\x11\xe0"):
        return "xls"
    return "csv"


def md5(path: Path) -> str:
    return hashlib.md5(path.read_bytes()).hexdigest()


def _read_text(path: Path) -> str:
    fmt = sniff_format(path)
    if fmt != "csv":
        # Excel: flatten the first sheet to CSV text so the same parsers apply.
        df = pd.read_excel(path, header=None, dtype=str)
        return df.to_csv(index=False, header=False)
    return path.read_text(encoding="utf-8-sig")


def _skip_comments(text: str) -> tuple[str, list[str]]:
    lines = text.splitlines()
    comments = [l for l in lines if l.lstrip("﻿").startswith("#")]
    body = "\n".join(l for l in lines if not l.lstrip("﻿").startswith("#"))
    return body, comments


def read_city_aqi(path: Path | None = None) -> pd.DataFrame:
    path = path or find_file(CITY_AQI_FILE)
    body, _ = _skip_comments(_read_text(path))
    header = [c.strip() for c in body.splitlines()[0].split(",")]
    # Data rows carry one extra, unnamed trailing field (stations reporting, e.g. "59/59").
    names = header + ["stations_reporting"]
    df = pd.read_csv(io.StringIO(body), dtype=str, header=None, skiprows=1, names=names, index_col=False)
    df["date"] = pd.to_datetime(df["date"], format="%Y-%m-%d", errors="coerce")
    df["aqi"] = pd.to_numeric(df["aqi"], errors="coerce")
    return df


def read_city_pm25(path: Path | None = None) -> pd.DataFrame:
    path = path or find_file(CITY_PM25_FILE)
    body, _ = _skip_comments(_read_text(path))
    df = pd.read_csv(io.StringIO(body), dtype=str, index_col=False)
    pm_col = [c for c in df.columns if c.lower().startswith("pm2.5")][0]
    df = df.rename(columns={pm_col: "pm25"})
    df["date"] = pd.to_datetime(df["date"], format="%Y-%m-%d", errors="coerce")
    df["pm25"] = pd.to_numeric(df["pm25"], errors="coerce")
    df["hours_measured"] = pd.to_numeric(df.get("hours_measured"), errors="coerce")
    return df


def read_station_2024(path: Path) -> pd.DataFrame:
    """15-minute CPCB export. Timestamps are UTC (+0000) and converted to IST."""
    if sniff_format(path) == "csv":
        df = pd.read_csv(path, dtype=str, encoding="utf-8-sig")
    else:
        df = pd.read_excel(path, dtype=str)
    ts = pd.to_datetime(df["Timestamp"], utc=True, errors="coerce")
    out = pd.DataFrame({"timestamp": ts.dt.tz_convert(TZ),
                        "cpcb_site": df["Station ID"], "station_name": df["Station Name"]})
    for src, dst in {**POLLUTANT_COLS, **MET_COLS}.items():
        if src in df.columns:
            out[dst] = pd.to_numeric(df[src], errors="coerce")
    return out


_MONTH_RE = re.compile(r"^([A-Za-z]+)-(\d{4})$")


def read_station_matrix(path: Path) -> tuple[pd.DataFrame, dict]:
    """Parse the 2017-23 'month block' layout: Month-YYYY header row with 24 hour columns,
    then day rows. Rows starting with ',' follow a complete row after a stray
    newline; they have no day label and are dropped (date ambiguous).
    Returns long hourly frame (timestamp IST, value) and parse stats."""
    text = _read_text(path)
    stats = {"month_blocks": 0, "day_rows": 0, "unlabelled_rows_dropped": 0, "skipped_lines": 0, "bad_cells": 0}
    records = []
    month = year = None
    prev = None  # (date, values list)

    def flush(p):
        if p is None:
            return
        d, vals = p
        for h, v in enumerate(vals[:24]):
            records.append((d + pd.Timedelta(hours=h), v))

    for row in csv.reader(io.StringIO(text)):
        if not row or all(not c.strip() or c.strip() == '"' for c in row):
            stats["skipped_lines"] += 1
            continue
        first = row[0].strip()
        if first.lower() == "year":
            continue
        m = _MONTH_RE.match(first)
        if m:
            flush(prev); prev = None
            month = pd.to_datetime(f"{m.group(1)} {m.group(2)}", format="%B %Y")
            stats["month_blocks"] += 1
            continue
        if month is None:
            stats["skipped_lines"] += 1
            continue
        cells = row[1:25]
        vals = []
        for c in cells:
            c = c.strip()
            if c == "":
                vals.append(np.nan)
                continue
            try:
                vals.append(float(c))
            except ValueError:
                vals.append(np.nan); stats["bad_cells"] += 1
        vals += [np.nan] * (24 - len(vals))
        if first == "":
            # Row with no day number (seen once per file, after a complete row). Its date is
            # ambiguous, so it is dropped rather than guessed (never fabricate timestamps).
            stats["unlabelled_rows_dropped"] += 1
            continue
        try:
            day = int(float(first))
            date = month + pd.Timedelta(days=day - 1)
            if date.month != month.month:
                raise ValueError
        except ValueError:
            stats["skipped_lines"] += 1
            continue
        flush(prev)
        prev = (date, vals)
        stats["day_rows"] += 1
    flush(prev)
    df = pd.DataFrame(records, columns=["timestamp", "value"])
    df["timestamp"] = df["timestamp"].dt.tz_localize(TZ)
    return df, stats
