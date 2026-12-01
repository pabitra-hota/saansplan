"""Phase 5: train models (AQI + PM2.5, horizons 1-3) with baselines."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from saansplan.models.train import run

if __name__ == "__main__":
    run()
