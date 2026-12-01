import os
import sys
from pathlib import Path

os.environ["SAANSPLAN_OFFLINE"] = "1"      # tests use cached weather only
os.environ["GEMINI_API_KEY"] = ""           # agents must work without a key
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest  # noqa: E402

REPLAY = "2025-12-13"


@pytest.fixture(scope="session")
def replay_date():
    return REPLAY
