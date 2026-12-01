"""Operating modes: live_model | historical_replay | external_cams. Never switched silently -
every response carries `mode` plus provenance fields, and fallbacks add a warning."""
from __future__ import annotations

import json

import pandas as pd

from config.settings import OUTPUTS_DIR, TEST_PRED_CSV
from saansplan.decision.grap_engine import stage_for_aqi
from saansplan.forecast.predict import decide_mode, default_replay_date, replay_dates  # noqa: F401

MODES = ("live_model", "historical_replay", "external_cams")


def build_replay_index() -> dict:
    t = pd.read_csv(TEST_PRED_CSV, parse_dates=["anchor", "target_date"])
    a = t[t.target == "aqi"].sort_values("anchor").copy()
    a["stage"] = [stage_for_aqi(v) for v in a["actual"]]
    worst = a.sort_values("actual", ascending=False).head(10)
    changes = a[a["stage"].diff().fillna(0) != 0]
    idx = {
        "mode": "historical_replay",
        "description": "Valid issue dates (18:00 IST) in the held-out test period. Target date = issue date + 1.",
        "test_period": {"from": str(a.anchor.min().date()), "to": str(a.anchor.max().date())},
        "count": int(len(a)),
        "dates": [str(d.date()) for d in a.anchor],
        "default_issue_date": default_replay_date(),
        "highlights": {
            "worst_aqi_days": [{"issue_date": str(r.anchor.date()), "target_date": str(r.target_date.date()),
                                "actual_aqi": round(r.actual), "predicted_aqi": round(r.pred_lgbm)} for r in worst.itertuples()],
            "grap_stage_changes": [{"issue_date": str(r.anchor.date()), "target_date": str(r.target_date.date()),
                                    "actual_aqi": round(r.actual), "actual_stage": int(r.stage)} for r in changes.itertuples()],
        },
    }
    (OUTPUTS_DIR / "replay_index.json").write_text(json.dumps(idx, indent=2))
    return idx
