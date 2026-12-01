import numpy as np
import pandas as pd
import pytest

from saansplan.data import cleaner
from saansplan.data import loader as L
from saansplan.data.validator import ValidationError, parse_dates, require_columns, validate_city_daily


def test_require_columns():
    require_columns(pd.DataFrame({"date": [], "aqi": []}), ["date", "aqi"])
    with pytest.raises(ValidationError):
        require_columns(pd.DataFrame({"date": []}), ["date", "aqi"])


def test_date_parsing_strict():
    s = parse_dates(pd.Series(["2024-01-05", "05/01/2024", "garbage"]))
    assert s.iloc[0] == pd.Timestamp("2024-01-05") and s.iloc[1:].isna().all()


def test_city_clean_dedup_range_and_gaps():
    aqi = pd.DataFrame({"date": pd.to_datetime(["2024-01-01", "2024-01-01", "2024-01-04"]), "aqi": [300, 999, 600],
                        "category": "x", "main_pollutant": "x", "stations_reporting": "x"})
    pm = pd.DataFrame({"date": pd.to_datetime(["2024-01-01", "2024-01-02"]), "pm25": [150, -3], "hours_measured": [24, 24]})
    c = cleaner.clean_city_daily(aqi, pm)
    assert len(c) == 4                                     # explicit gap rows 01-02, 01-03
    assert c.loc[0, "aqi"] == 300                          # duplicate dropped, first kept
    assert np.isnan(c.loc[3, "aqi"])                       # 600 outside 0-500 -> NaN, not clipped
    assert np.isnan(c.loc[1, "pm25"])                      # negative dropped
    validate_city_daily(c)


def test_city_pm25_requires_16_hours():
    aqi = pd.DataFrame({"date": pd.to_datetime(["2024-01-01"]), "aqi": [100], "category": "", "main_pollutant": "", "stations_reporting": ""})
    pm = pd.DataFrame({"date": pd.to_datetime(["2024-01-01"]), "pm25": [80.0], "hours_measured": [12]})
    assert np.isnan(cleaner.clean_city_daily(aqi, pm).loc[0, "pm25"])


def test_15min_to_hourly_coverage_rule():
    ts = pd.date_range("2024-01-01 00:00", periods=8, freq="15min", tz="Asia/Kolkata")
    vals = [10, 20, 30, np.nan,   # hour 0: 3/4 valid -> kept (mean 20)
            10, np.nan, np.nan, 20]  # hour 1: 2/4 valid -> dropped
    h = cleaner.to_hourly(pd.DataFrame({"timestamp": ts, "pm25": vals}), ["pm25"])
    assert h.loc[0, "pm25"] == 20 and np.isnan(h.loc[1, "pm25"])


def test_negative_and_duplicate_15min_dropped():
    ts = pd.date_range("2024-01-01 00:00", periods=4, freq="15min", tz="Asia/Kolkata")
    df = pd.DataFrame({"timestamp": list(ts) + [ts[0]], "pm25": [10, -5, 30, 50, 999]})
    h = cleaner.to_hourly(df, ["pm25"])
    assert h.loc[0, "pm25"] == 30   # mean of 10,30,50 (negative removed, duplicate ts dropped)


def test_daily_needs_18_hours():
    ts = pd.date_range("2024-01-01 00:00", periods=48, freq="h", tz="Asia/Kolkata")
    v = np.r_[np.full(18, 100.0), np.full(6, np.nan), np.full(17, 50.0), np.full(7, np.nan)]
    d = cleaner.to_daily(pd.DataFrame({"timestamp": ts, "pm25": v}), ["pm25"])
    assert d.loc[0, "pm25"] == 100 and np.isnan(d.loc[1, "pm25"])


def test_matrix_parser_drops_unlabelled_rows(tmp_path):
    hours = ",".join(f"{h:02d}:00:00" for h in range(24))
    row = lambda d, v: f"{d}," + ",".join([str(v)] * 24)
    text = "\n".join(["Year,2017", f"January-2017,{hours}", row(1, 100), row(2, 200), "," + ",".join(["5"] * 7) + "," * 17,
                      '"', '"', f"February-2017,{hours}", row(1, 300)])
    p = tmp_path / "x.csv"; p.write_text(text)
    df, stats = L.read_station_matrix(p)
    assert stats["unlabelled_rows_dropped"] == 1 and stats["month_blocks"] == 2
    assert len(df) == 72 and df.value.max() == 300
    assert str(df.timestamp.iloc[0]) == "2017-01-01 00:00:00+05:30"


def test_sniff_format(tmp_path):
    p = tmp_path / "a.csv"; p.write_bytes(b"PK\x03\x04rest")
    assert L.sniff_format(p) == "xlsx"
    p.write_text("a,b\n1,2"); assert L.sniff_format(p) == "csv"
