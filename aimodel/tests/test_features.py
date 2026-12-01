import numpy as np
import pandas as pd
import pytest

from saansplan.features import build as fb
from saansplan.models import registry


def _city(n=60):
    d = pd.date_range("2024-01-01", periods=n)
    rng = np.random.default_rng(0)
    return pd.DataFrame({"date": d, "aqi": rng.integers(100, 400, n).astype(float), "pm25": rng.uniform(40, 250, n)})


def test_leakage_assertion_raises_for_future_inputs():
    a = pd.Timestamp("2024-02-01")
    fb.check_no_leakage(a, [("aqi", 0), ("pm25", 1)])          # allowed
    with pytest.raises(fb.LeakageError):
        fb.check_no_leakage(a, [("pm25", 0)])                  # today's PM2.5 day mean is complete only at midnight
    with pytest.raises(fb.LeakageError):
        fb.check_no_leakage(a, [("aqi", -1)])                  # tomorrow's AQI


def test_all_observation_inputs_before_issue_time():
    t = fb.build_table(_city(), None, 1)
    assert (t["obs_max_available"] <= t["issue_time"]).all()


def test_future_values_do_not_change_features():
    c = _city()
    anchor = c.date.iloc[40]
    base = fb.build_table(c, None, 1, anchors=[anchor])
    c2 = c.copy()
    c2.loc[c2.date > anchor, ["aqi", "pm25"]] = 999.0
    c2.loc[c2.date == anchor, "pm25"] = 999.0                  # same-day PM2.5 must not be used either
    pert = fb.build_table(c2, None, 1, anchors=[anchor])
    cols = fb.feature_columns(True)
    pd.testing.assert_frame_equal(base[cols], pert[cols])


def test_feature_order_matches_bundle():
    for t in ("aqi", "pm25"):
        for variant in ("main", "replay"):
            b = registry.load_bundle(t, 1, variant)
            version = b["fold_model"].cfg.features if "fold_model" in b else "v1"
            assert b["features"] == fb.feature_columns(True, version)
            assert b["model"].n_features_in_ == len(b["features"])


def test_bundle_has_required_metadata():
    b = registry.load_bundle("aqi", 1)
    for k in registry.REQUIRED_KEYS:
        assert k in b
    assert b["model"] is not None and b["calibration"]["n"]["all"] > 100


def test_diwali_flag():
    cal = fb._calendar(pd.DatetimeIndex(["2025-10-20", "2025-10-24", "2025-07-01"]))
    assert list(cal.diwali_window) == [1, 0, 0]
