"""Paired PM2.5 hindcasts when AQI and PM2.5 bulletins arrive on different days.

Use saved pre-test replay models and archived day-ahead weather for both paths.
The horizons below measure target minus observation anchor, not weather lead.
Run from aimodel: SAANSPLAN_OFFLINE=1 .venv/bin/python scripts/check_delayed_aqi.py
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from saansplan.features import build
from saansplan.forecast.predict import load_city, _wx_daily
from saansplan.forecast.uncertainty import season_of
from saansplan.models import registry


def compare(city, wx, bundles, old_h, new_h, end):
    old, new = bundles[old_h], bundles[new_h]
    delay = old_h - new_h
    dates = city.set_index("date")
    # All labels used to fit, select or calibrate either bundle precede this window.
    cutoff = max(pd.Timestamp(b["training_cutoff"]) + pd.Timedelta(days=h)
                 for b, h in [(old, old_h), (new, new_h)])
    targets = dates.index[(dates.index > cutoff) & (dates.index <= end) & dates.pm25.notna()]
    targets = targets.intersection(wx.dropna(subset=["wx_temp_mean", "wx_wind_mean"]).index)
    anchors = targets - pd.Timedelta(days=new_h)
    before = build.build_table(city, wx, old_h, anchors=targets - pd.Timedelta(days=old_h))
    # In each batch, masked windows are farther apart than the longest lag (14 days).
    parts = []
    for group in range(21):
        batch = anchors[anchors.to_julian_date().astype(int) % 21 == group]
        masked = city.copy()
        for offset in range(delay):
            masked.loc[masked.date.isin(batch - pd.Timedelta(days=offset)), "aqi"] = np.nan
        parts.append(build.build_table(masked, wx, new_h, anchors=batch))
    after = pd.concat(parts).sort_values("target_date").reset_index(drop=True)
    mask = before.base_aqi.notna() & before.base_pm25.notna() & after.base_pm25.notna()
    before, after = before[mask], after[mask]
    assert before.target_date.equals(after.target_date)
    actual = after.y_pm25.to_numpy()
    print(f"h{old_h} vs h{new_h}, {delay} delayed AQI day(s), n={len(after)}, "
          f"{after.target_date.min().date()} to {after.target_date.max().date()}")
    for label, b, tab in [("previous", old, before), ("fresh PM", new, after)]:
        pred = registry.predict_with_bundle(b, tab)
        error = pred - actual
        widths = [b["calibration"]["q"][season_of(d)] for d in tab.target_date]
        print(f"  {label}: MAE {abs(error).mean():.2f}, RMSE {np.sqrt(np.mean(error**2)):.2f}, "
              f"interval coverage {np.mean(abs(error) <= widths):.1%}")
    prior = registry.predict_with_bundle(old, before)
    updated = registry.predict_with_bundle(new, after)
    margin = np.array([old["calibration"]["q"][season_of(d)] for d in before.target_date])
    blend = np.clip((prior + updated) / 2, prior - margin, prior + margin)
    print(f"  Equal blend MAE {abs(blend - actual).mean():.2f}, RMSE {np.sqrt(np.mean((blend-actual)**2)):.2f}")
    assimilation = np.clip((prior + after.base_pm25.to_numpy()) / 2, prior - margin, prior + margin)
    print(f"  Model + latest PM: MAE {abs(assimilation - actual).mean():.2f}, RMSE {np.sqrt(np.mean((assimilation-actual)**2)):.2f}")
    print(f"  Latest PM persistence MAE {abs(after.base_pm25.to_numpy() - actual).mean():.2f}")


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--validate-year", type=int, choices=[2023, 2024],
                        help="Train temporary bundles before this year. 2023 uses ERA5 weather.")
    args = parser.parse_args()
    observations = load_city()
    weather = _wx_daily("era5" if args.validate_year == 2023 else "archived")
    if args.validate_year:
        from saansplan.models.backtest import CONFIG_BY_NAME, FoldModel
        era = _wx_daily("era5")
        bundles = {}
        cfg = CONFIG_BY_NAME["v2_rf50_widecal"]
        for h in (1, 2, 3):
            table = build.build_table(observations, era, h)
            train = table[(table.target_date < pd.Timestamp(args.validate_year, 1, 1)) & table.y_pm25.notna() & table.base_pm25.notna()]
            model = FoldModel(cfg, "pm25").fit(train)
            bundles[h] = {"fold_model": model, "calibration": model.calib,
                          "training_cutoff": train.anchor.max()}
        end = pd.Timestamp(args.validate_year, 12, 31)
    else:
        bundles = {h: registry.load_bundle("pm25", h, "replay") for h in (1, 2, 3)}
        end = observations.date.max()
    for old_horizon, new_horizon in [(2, 1), (3, 2), (3, 1)]:
        compare(observations, weather, bundles, old_horizon, new_horizon, end)
