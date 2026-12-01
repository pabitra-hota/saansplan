"""Phase 6: evaluate on the test slice -> outputs/evaluation.json."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from saansplan.models.evaluate import run

if __name__ == "__main__":
    ev = run()
    print("test period:", ev["test_period"], "n=", ev["sample_count"])
    for t in ("aqi", "pm25"):
        print(f"--- {t} (h=1) ---")
        for k, v in ev["models"][t].items():
            if k != "_meta":
                print(f"  {k:48s} n={v.get('sample_count')} MAE={v.get('mae')} RMSE={v.get('rmse')} R2={v.get('r2')} bias={v.get('mean_bias')} skill={v.get('skill_vs_persistence')}")
        print("  coverage:", ev["interval_coverage"][t])
        print("  weather benefit:", {k: v for k, v in ev["weather_benefit"][t].items() if k != 'note'})
        print("  by horizon:", json.dumps({h: {m: d.get('mae') for m, d in v.items()} for h, v in ev['models'][f'{t}_by_horizon'].items()}))
    for row in ev["thresholds"]:
        l, p = row["lightgbm"], row["persistence"]
        print(f"{row['threshold']}: events={l['events']} LGBM P/R/F1={l['precision']}/{l['recall']}/{l['f1']} FAR={l['false_alarm_rate']} | persistence P/R/F1={p['precision']}/{p['recall']}/{p['f1']} | alerts={row['alerts']['WARNING_or_WATCH']}")
