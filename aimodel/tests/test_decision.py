from datetime import date

import numpy as np
import pandas as pd
import pytest

from saansplan.data.validator import ValidationError
from saansplan.decision import alerts as al
from saansplan.decision.aqi import aqi_category, pm25_subindex
from saansplan.decision.exposure_window import NOTE, best_windows, sliding_windows
from saansplan.decision.grap_engine import grap_risk, stage_for_aqi
from saansplan.decision.grap_status import official_status
from saansplan.decision.ventilation import kmh_to_ms, ventilation_band, ventilation_coefficient
from saansplan.forecast.uncertainty import confidence_label, conformal_quantile, fit_conformal, interval


@pytest.mark.parametrize("aqi,stage", [(0, 0), (200, 0), (201, 1), (300, 1), (301, 2), (400, 2), (401, 3), (450, 3), (451, 4), (500, 4)])
def test_grap_boundaries(aqi, stage):
    assert stage_for_aqi(aqi) == stage


@pytest.mark.parametrize("aqi,cat", [(50, "Good"), (51, "Satisfactory"), (100, "Satisfactory"), (101, "Moderate"),
                                     (200, "Moderate"), (201, "Poor"), (300, "Poor"), (301, "Very Poor"), (400, "Very Poor"), (401, "Severe")])
def test_aqi_categories(aqi, cat):
    assert aqi_category(aqi)["category"] == cat


@pytest.mark.parametrize("bad", [-1, 501, 1000])
def test_reject_out_of_range_aqi(bad):
    with pytest.raises(ValidationError):
        stage_for_aqi(bad)
    with pytest.raises(ValidationError):
        aqi_category(bad)


@pytest.mark.parametrize("pm,idx", [(0, 0), (30, 50), (31, 51), (60, 100), (61, 101), (90, 200), (91, 201),
                                    (120, 300), (121, 301), (250, 400), (251, 401), (380, 500), (600, 500)])
def test_pm25_subindex_boundaries(pm, idx):
    assert pm25_subindex(pm) == pytest.approx(idx)


def test_conformal_quantile_math():
    e = np.arange(1, 101, dtype=float)                      # n=100, alpha=0.1 -> k=ceil(101*0.9)=91 -> 91
    assert conformal_quantile(e, 0.1) == 91
    assert conformal_quantile(np.array([1.0, 2.0]), 0.1) == float("inf")   # too few points -> infinite


def test_interval_and_clipping():
    dates = pd.date_range("2024-01-01", periods=200)       # Jan-Jul: winter + other
    cal = fit_conformal(np.full(200, 100.0), np.full(200, 90.0), dates)
    assert cal["q"]["all"] == pytest.approx(10.0)
    lo, hi = interval(495, "2024-01-05", cal, (0, 500))
    assert (lo, hi) == (485, 500)
    lo, hi = interval(5, "2024-06-05", cal, (0, 500))
    assert lo == 0


@pytest.mark.parametrize("p,lo,hi,label", [(100, 90, 110, "High"), (100, 80, 105, "Medium"), (100, 75, 125, "Medium"),
                                           (100, 70, 131, "Low"), (0, 0, 10, "Low")])
def test_confidence_labels(p, lo, hi, label):
    assert confidence_label(p, lo, hi) == label


@pytest.mark.parametrize("lo,hi,st", [(310, 380, "WARNING"), (300, 380, "WARNING"), (280, 320, "WATCH"), (250, 300, "WATCH"), (200, 299, "NO_CROSSING")])
def test_alert_status(lo, hi, st):
    assert al.alert_status(lo, hi, 300) == st


def test_alert_threshold_validation_keeps_metrics_separate():
    al.validate_threshold("aqi", 101); al.validate_threshold("aqi", 500); al.validate_threshold("pm25", 60)
    with pytest.raises(ValidationError):
        al.validate_threshold("aqi", 100)
    with pytest.raises(ValidationError):
        al.validate_threshold("aqi", 501)
    with pytest.raises(ValidationError):
        al.validate_threshold("pm2.5", 60)
    r = al.check("pm25", 60, 80, 70, 95, "µg/m³")
    assert r["status"] == "WARNING" and r["unit"] == "µg/m³" and r["is_official"] is False


def test_stale_and_missing_data_warnings():
    assert al.data_warnings(date(2026, 11, 29), date(2026, 12, 1)) == []
    assert al.data_warnings(date(2026, 11, 25), date(2026, 12, 1))[0].startswith("STALE_DATA")
    assert al.data_warnings(None, date(2026, 12, 1))[0].startswith("MISSING_DATA")


def test_sliding_window():
    v = [100, 80, 50, 40, 90, np.nan, 20, 30]
    w = sliding_windows(v, 2)
    assert (2, 45.0) in w and all(i not in (4, 5) for i, _ in w)   # windows with NaN skipped
    times = pd.date_range("2026-12-01 00:00", periods=8, freq="h")
    r = best_windows(list(times), v, 2)
    assert r["best"]["mean_pm25"] == 25.0 and r["best"]["start"].startswith("2026-12-01T06")
    assert r["alternative"]["mean_pm25"] == 45.0
    r3 = best_windows(list(times), [100, 90, 80, 70, 65, 61, 99, 98], 1)
    assert r3["best"]["note"] == NOTE and "safe" not in str(r3).lower()


def test_ventilation_units():
    assert kmh_to_ms(36) == 10
    assert ventilation_coefficient(1000, 36) == pytest.approx(10000)
    assert ventilation_coefficient(None, 10) is None and ventilation_coefficient(500, float("nan")) is None
    assert ventilation_band(1999) == "Poor" and ventilation_band(2000) == "Fair" and ventilation_band(6000) == "Fair"
    assert ventilation_band(6001) == "Good" and ventilation_band(None) is None


def test_predicted_risk_never_official():
    r = grap_risk(340, 300, 385, "2026-12-01", "2026-12-02", 1)
    assert r["is_official"] is False and r["type"] == "predicted_risk_not_official"
    assert r["predicted_stage"] == 2 and r["watch_stages"] == [] and r["stages_in_interval"] == [1, 2]
    r2 = grap_risk(340, 300, 420, "2026-12-01", "2026-12-02", 1)
    assert r2["watch_stages"] == [3] and "Stage III watch" in r2["headline"]
    txt = str(r2).lower()
    for banned in ("schools closed", "ban imposed", "is activated", "has been invoked"):
        assert banned not in txt
    assert official_status()["status"] == "not_verified"
