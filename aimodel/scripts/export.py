"""Phase 12: write outputs/*.json exports."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from saansplan.export import run

if __name__ == "__main__":
    run()
