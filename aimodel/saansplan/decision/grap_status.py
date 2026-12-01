"""Official GRAP status: only from a manually entered CAQM order in config; otherwise not_verified."""
from __future__ import annotations

from config.settings import load_json


def official_status() -> dict:
    o = load_json("grap_policy.json").get("official_status", {})
    if o.get("current_stage") is not None and o.get("order_url") and o.get("order_date"):
        return {"status": "official", "stage": o["current_stage"], "order_url": o["order_url"],
                "order_date": o["order_date"], "source": "manually entered from CAQM order"}
    return {"status": "not_verified", "stage": None, "order_url": None, "order_date": None,
            "note": "No official CAQM order has been entered. Check https://caqm.nic.in/ for the current GRAP stage."}
