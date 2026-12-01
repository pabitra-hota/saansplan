"""Central settings: paths, dates, thresholds, env vars."""
from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

CONFIG_DIR = ROOT / "config"
RAW_DIRS = [ROOT / "raw", ROOT]            # raw/ preferred; project root is where the user placed the files
ROOT_PROCESSED_DIR = ROOT / "processed"     # optional user-provided processed files (read-only)
DATA_DIR = ROOT / "data"
PROCESSED_DIR = DATA_DIR / "processed"
INCOMING_DIR = DATA_DIR / "incoming"
MODELS_DIR = ROOT / "models"
OUTPUTS_DIR = ROOT / "outputs"

for _d in (PROCESSED_DIR, INCOMING_DIR, MODELS_DIR, OUTPUTS_DIR):
    _d.mkdir(parents=True, exist_ok=True)

TZ = "Asia/Kolkata"
ISSUE_HOUR = 18                     # forecasts are issued at 18:00 IST the day before the target day
LIVE_MAX_AGE_DAYS = 2               # live_model only if the latest observation is at most this old
MODEL_VERSION = "saansplan-engine-1.0.0"

AQI_MIN, AQI_MAX = 0, 500
GRAP_THRESHOLDS = [200, 300, 400, 450]
CONFORMAL_ALPHA = 0.10              # 90% intervals
CONFIDENCE_RULE = {"high_below": 0.25, "medium_upto": 0.5}  # interval width / point

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
FRONTEND_ORIGIN = os.getenv("FRONTEND_ORIGIN", "").strip()
FIRMS_MAP_KEY = os.getenv("FIRMS_MAP_KEY", "").strip()
OFFLINE = os.getenv("SAANSPLAN_OFFLINE", "0") == "1"   # disables network calls (tests)

CITY_DAILY_CSV = PROCESSED_DIR / "delhi_city_daily.csv"
STATION_HOURLY_CSV = PROCESSED_DIR / "stations_hourly_2024_25.csv"
STATION_DAILY_CSV = PROCESSED_DIR / "stations_daily_2024_25.csv"
STATION_AQI_LEGACY_CSV = PROCESSED_DIR / "stations_hourly_aqi_2017_23.csv"
TEST_PRED_CSV = PROCESSED_DIR / "test_predictions.csv"


@lru_cache(maxsize=None)
def load_json(name: str) -> dict:
    with open(CONFIG_DIR / name, encoding="utf-8") as f:
        return json.load(f)
