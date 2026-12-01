"""Best outdoor window over the next 24 hourly PM2.5 values (sliding window of 1-3 h).
Source: CAMS hourly forecast via Open-Meteo (external model, clearly labelled) - SaansPlan has
no validated hourly model. Never calls a window 'safe'."""
from __future__ import annotations

from datetime import datetime

import numpy as np
import pandas as pd

POLLUTED_NOTE_ABOVE = 60.0   # µg/m³
NOTE = "relatively lower; air still polluted"


def sliding_windows(values: list[float], duration: int) -> list[tuple[int, float]]:
    """(start_index, mean) for each complete window; windows containing NaN are skipped."""
    if duration < 1:
        raise ValueError("duration must be >= 1")
    v = np.asarray(values, dtype=float)
    out = []
    for i in range(0, len(v) - duration + 1):
        w = v[i:i + duration]
        if not np.isnan(w).any():
            out.append((i, float(w.mean())))
    return out


def best_windows(times: list, values: list[float], duration: int, min_gap_hours: int | None = None) -> dict:
    wins = sliding_windows(values, duration)
    if not wins:
        return {"best": None, "alternative": None}
    ranked = sorted(wins, key=lambda t: t[1])
    best = ranked[0]
    gap = min_gap_hours if min_gap_hours is not None else duration
    alt = next((w for w in ranked[1:] if abs(w[0] - best[0]) >= gap), None)

    def fmt(w):
        if w is None:
            return None
        s = pd.Timestamp(times[w[0]])
        e = s + pd.Timedelta(hours=duration)
        d = {"start": s.isoformat(), "end": e.isoformat(), "mean_pm25": round(w[1], 1), "unit": "µg/m³"}
        if w[1] > POLLUTED_NOTE_ABOVE:
            d["note"] = NOTE
        return d
    return {"best": fmt(best), "alternative": fmt(alt)}


def exposure_from_cams(cams_hourly: pd.DataFrame, duration: int, now: datetime | None = None) -> dict:
    if duration not in (1, 2, 3):
        raise ValueError("duration must be 1, 2 or 3 hours")
    c = cams_hourly.copy()
    c["time"] = pd.to_datetime(c["time"])
    now = pd.Timestamp(now or datetime.now(tz=c["time"].dt.tz))
    if now.tzinfo is None and c["time"].dt.tz is not None:
        now = now.tz_localize(c["time"].dt.tz)
    nxt = c[c["time"] >= now.floor("h")].head(24)
    res = best_windows(list(nxt["time"]), list(nxt["pm2_5"]), duration)
    return {"duration_hours": duration, "hours_considered": int(len(nxt)),
            "source": "CAMS hourly PM2.5 forecast via Open-Meteo Air Quality API (external model, not SaansPlan)",
            "disclaimer": "Windows are relatively lower-pollution periods, not 'safe' periods.", **res,
            "hourly": [{"time": t.isoformat(), "pm25": None if pd.isna(v) else round(float(v), 1)}
                       for t, v in zip(nxt["time"], nxt["pm2_5"])]}
