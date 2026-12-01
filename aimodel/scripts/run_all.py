"""Run the whole pipeline: inspect -> build -> weather -> train -> evaluate -> export.
Resumable: skips a step whose outputs already exist unless --force is given."""
from __future__ import annotations

import argparse
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from config.settings import (CITY_DAILY_CSV, MODELS_DIR, OUTPUTS_DIR, PROCESSED_DIR, STATION_DAILY_CSV,
                             TEST_PRED_CSV)

STEPS = [
    ("inspect", "scripts/inspect_data.py", [OUTPUTS_DIR / "data_quality_report.json"]),
    ("build", "scripts/build_datasets.py", [CITY_DAILY_CSV, STATION_DAILY_CSV]),
    ("weather", "scripts/fetch_weather.py", [PROCESSED_DIR / "weather" / "live_met_v2_delhi.csv"]),
    ("train", "scripts/train.py", [MODELS_DIR / "aqi_h1.pkl", MODELS_DIR / "pm25_h1.pkl", PROCESSED_DIR / "all_predictions.csv"]),
    ("evaluate", "scripts/evaluate.py", [OUTPUTS_DIR / "evaluation.json", TEST_PRED_CSV]),
    ("export", "scripts/export.py", [OUTPUTS_DIR / "forecast.json", OUTPUTS_DIR / "replay_index.json", OUTPUTS_DIR / "demo_agents.json"]),
]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="re-run every step")
    ap.add_argument("--from-step", choices=[s[0] for s in STEPS], help="force re-run from this step onwards")
    a = ap.parse_args()
    forcing = a.force
    for name, script, outputs in STEPS:
        if a.from_step == name:
            forcing = True
        if not forcing and all(p.exists() for p in outputs):
            print(f"[skip] {name} (outputs exist; use --force)")
            continue
        print(f"[run ] {name}: {script}")
        t = time.time()
        r = subprocess.run([sys.executable, str(ROOT / script)], cwd=ROOT)
        if r.returncode != 0:
            print(f"[fail] {name} exited {r.returncode}")
            return r.returncode
        print(f"[ ok ] {name} in {time.time() - t:.1f}s")
        forcing = forcing or a.force
    return 0


if __name__ == "__main__":
    sys.exit(main())
