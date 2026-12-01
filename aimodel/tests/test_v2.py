import numpy as np
import pandas as pd
import pytest

from saansplan.decision.alerts import prob_alert
from saansplan.features import build as fb
from saansplan.models import backtest as B


def _city(n=120):
    d = pd.date_range("2024-01-01", periods=n)
    rng = np.random.default_rng(1)
    return pd.DataFrame({"date": d, "aqi": rng.integers(100, 450, n).astype(float), "pm25": rng.uniform(40, 300, n)})


def _wx(city):
    t = pd.date_range(city.date.min() - pd.Timedelta(days=2), city.date.max() + pd.Timedelta(days=3), freq="h")
    rng = np.random.default_rng(2)
    df = pd.DataFrame({"time": t})
    for c in fb.WEATHER_COLS + ["shortwave_radiation", "wind_gusts_10m", "vapour_pressure_deficit"]:
        df[c] = rng.uniform(1, 300, len(t))
    df["wind_direction_10m"] = rng.uniform(0, 360, len(t))
    return fb.daily_weather(df)


def test_v2_features_present_and_ordered():
    v1, v2 = fb.feature_columns(True, "v1"), fb.feature_columns(True, "v2")
    assert v2[:len(v1)] == v1 and set(fb.WEATHER_FEATURES_V2) <= set(v2)


def test_prev_day_weather_is_day_before_target():
    c = _city(); wx = _wx(c)
    t = fb.build_table(c, wx, 1, anchors=[c.date.iloc[50]])
    tgt = c.date.iloc[50] + pd.Timedelta(days=1)
    assert t["wxp_wind_mean"].iloc[0] == pytest.approx(wx.loc[tgt - pd.Timedelta(days=1), "wx_wind_mean"])
    assert t["wx_wind_mean"].iloc[0] == pytest.approx(wx.loc[tgt, "wx_wind_mean"])


def test_v2_no_observation_leakage():
    c = _city(); wx = _wx(c)
    anchor = c.date.iloc[60]
    base = fb.build_table(c, wx, 1, anchors=[anchor])
    c2 = c.copy(); c2.loc[c2.date > anchor, ["aqi", "pm25"]] = 999
    pert = fb.build_table(c2, wx, 1, anchors=[anchor])
    cols = fb.feature_columns(True, "v2")
    pd.testing.assert_frame_equal(base[cols], pert[cols])


def test_walk_forward_split_has_no_overlap():
    dates = pd.Series(pd.date_range("2019-01-01", "2024-03-31"))
    for wy in (2019, 2020, 2023):
        test = dates[B.winter_mask(dates, wy)]
        train = dates[dates < pd.Timestamp(wy, 10, 1)]
        assert train.max() < test.min() and test.min() == pd.Timestamp(wy, 10, 1)
        assert test.max() < pd.Timestamp(wy + 1, 3, 1)
    assert set(B.SELECTION_WINTERS).isdisjoint(B.LOCKED_WINTERS)


def test_inner_split_order():
    lab = B.inner_split(100)
    assert list(lab[:75]) == ["train"] * 75 and list(lab[75:90]) == ["es"] * 15 and list(lab[90:]) == ["cal"] * 10


def test_residual_cdf_probability():
    r = np.array([-20.0, -10.0, 0.0, 10.0, 20.0])
    p = B.residual_cdf_prob(np.array([395.0, 300.0]), r, 401)
    assert p[0] == pytest.approx(0.4) and p[1] == 0.0
    assert ((p >= 0) & (p <= 1)).all()


def test_event_counts_and_threshold_tuning():
    df = pd.DataFrame({"actual": [450, 420, 390, 100, 410], "pr_401": [0.9, 0.3, 0.4, 0.05, 0.6]})
    c = B.event_counts(df.actual, df.pr_401 >= 0.5, 401)
    assert c == {"events": 3, "hits": 2, "misses": 1, "false_alarms": 0, "alarms": 2}
    t = B.tune_prob_threshold(df, 401, "pr_401", 1.0)
    assert t["p"] == 0.3 and t["hits"] == 3 and t["false_alarms"] == 1


@pytest.mark.parametrize("p,cut,st", [(0.7, 0.2, "WARNING"), (0.3, 0.2, "WATCH"), (0.1, 0.2, "NO_CROSSING"),
                                      (0.55, 0.6, "NO_CROSSING"), (0.65, 0.6, "WARNING"), (None, 0.2, "NO_CROSSING")])
def test_probability_alert_rule(p, cut, st):
    assert prob_alert(p, cut)["status"] == st


def test_aqews_reference_numbers_recorded():
    w = B.AQEWS["winters"]
    assert w["2023-24"]["aqi_gt_400"] == {"hits": 1, "events": 15} and w["2024-25"]["aqi_gt_300"]["hits"] == 54


def test_grap_headline_follows_probability_watch():
    from saansplan.decision.grap_engine import grap_risk
    r = grap_risk(353, 274, 432, "2026-12-01", "2026-12-02", 1, prob_watch_stages=[1, 2, 3, 4])
    assert r["watch_stages"] == [3, 4] and "Stage IV watch" in r["headline"] and r["is_official"] is False
    r2 = grap_risk(353, 274, 432, "2026-12-01", "2026-12-02", 1, prob_watch_stages=[1, 2])
    assert r2["watch_stages"] == [] and "watch" not in r2["headline"]
