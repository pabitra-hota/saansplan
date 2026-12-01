"""Regression tests for input freshness and honest replay selection."""
import pandas as pd
import pytest

from saansplan.forecast import predict as P


def test_partial_updates_preserve_other_readings(monkeypatch, tmp_path):
    city = pd.DataFrame({"date": pd.date_range("2026-01-01", periods=2),
                         "aqi": [101., 102.], "pm25": [44., 45.]})
    monkeypatch.setattr(P, "_city_base", lambda: city)
    monkeypatch.setattr(P, "INCOMING_DIR", tmp_path)
    (tmp_path / "latest.csv").write_text(
        "date,aqi,pm25\n2026-01-01,120,\n2026-01-01,,46\n"
        "2026-01-02,999,48\n2026-01-04,109,-1\n")
    rows = P.load_city()
    assert rows.aqi.iloc[:2].tolist() == [120, 102]
    assert rows.pm25.iloc[:2].tolist() == [46, 48]
    assert len(rows) == 4 and pd.isna(rows.aqi.iloc[2])
    assert rows.aqi.iloc[3] == 109 and pd.isna(rows.pm25.iloc[3])
    assert city.aqi.tolist() == [101, 102]


def test_live_weather_rechecks_provider_cache(monkeypatch):
    times = pd.date_range("2026-01-01", periods=24, freq="h", tz="Asia/Kolkata")
    hourly = pd.DataFrame(0., index=times, columns=P.om.MET_VARS)
    hourly["time"] = times
    forecasts = iter(hourly.assign(temperature_2m=temp) for temp in [12., 16.])
    monkeypatch.setattr(P, "live_weather_hourly", lambda: next(forecasts))
    assert P._wx_daily("live").wx_temp_mean.iloc[0] == 12
    assert P._wx_daily("live").wx_temp_mean.iloc[0] == 16


def test_missing_replay_never_uses_production_bundle(monkeypatch):
    def loader(target, horizon, variant):
        assert variant == "replay"
        raise FileNotFoundError("Replay bundle missing")
    monkeypatch.setattr(P.registry, "load_bundle", loader)
    with pytest.raises(FileNotFoundError, match="Replay bundle"):
        P._bundle("aqi", 1, "replay")
