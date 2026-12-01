import pytest
from fastapi.testclient import TestClient

from saansplan.api.main import app

client = TestClient(app)
PROV = ("mode", "issue_time", "target_date", "last_observation_time", "data_source", "model_version", "weather_source", "weather_eval_type")


def test_health():
    j = client.get("/api/health").json()
    assert j["status"] == "ok" and "historical_replay" in j["modes_available"] and j["gemini"]["configured"] is False


def test_locations_and_nearest():
    assert any(l["id"] == "delhi" for l in client.get("/api/locations").json()["locations"])
    j = client.get("/api/nearest?lat=28.63&lon=77.24").json()
    assert j["nearest"]["id"] == "ito" and j["nearest_with_model"]["id"] == "delhi"


def test_forecast_default_has_provenance():
    j = client.get("/api/forecast").json()
    for k in PROV:
        assert k in j
    assert j["grap_risk"]["is_official"] is False
    assert j["aqi"]["lower"] <= j["aqi"]["point"] <= j["aqi"]["upper"]


def test_forecast_replay(replay_date):
    j = client.get(f"/api/forecast?issue_date={replay_date}").json()
    assert j["mode"] == "historical_replay" and j["actual"]["aqi"] is not None and j["drivers"]["available"]


@pytest.mark.parametrize("url,code", [("/api/forecast?issue_date=2019-01-01", 422), ("/api/forecast?issue_date=bad", 400),
                                      ("/api/forecast?location=nowhere", 404), ("/api/forecast?mode=magic", 400)])
def test_forecast_errors(url, code):
    r = client.get(url)
    assert r.status_code == code and set(r.json()) == {"error", "detail"}


def test_replay_history_evaluation():
    rd = client.get("/api/replay/dates").json()
    assert rd["count"] > 300 and rd["default_issue_date"] in rd["dates"]
    h = client.get("/api/history?from=2026-11-01&to=2026-11-10").json()
    assert h["count"] == 10
    assert client.get("/api/history?location=ito&from=2025-01-01&to=2025-01-31").json()["count"] == 31
    ev = client.get("/api/evaluation").json()
    assert "lightgbm" in ev["models"]["aqi"] and ev["weather_benefit"]["aqi"]["sample_count"] > 0


def test_grap_and_alerts(replay_date):
    g = client.get(f"/api/grap?issue_date={replay_date}").json()
    assert g["official_status"]["status"] == "not_verified" and len(g["ladder"]) == 5
    a = client.post("/api/alerts/check", json={"metric": "aqi", "threshold": 301, "issue_date": replay_date}).json()
    assert a["status"] in ("WARNING", "WATCH", "NO_CROSSING") and a["mode"] == "historical_replay"
    p = client.post("/api/alerts/check", json={"metric": "pm25", "threshold": 60}).json()
    assert p["unit"] == "µg/m³"
    assert client.post("/api/alerts/check", json={"metric": "aqi", "threshold": 50}).status_code == 422


def test_weather_exposure_explain(replay_date):
    w = client.get("/api/weather?hours=12").json()
    assert w["mode"] == "live_forecast" and "air_clearing_power" in w
    e = client.get("/api/exposure?duration=2").json()
    assert e["mode"] == "external_cams" and "not SaansPlan" in e["source"]
    x = client.get(f"/api/explain?issue_date={replay_date}").json()
    assert len(x["aqi"]["top"]) == 6 and "not source attribution" in x["aqi"]["disclaimer"]


def test_agents_endpoints(replay_date):
    b = client.post("/api/agents/briefing", json={"style": "authority", "language": "en", "issue_date": replay_date}).json()
    assert b["generated_by"] == "fallback" and b["mode"] == "historical_replay"
    p = client.post("/api/agents/policy", json={"question": "Stage IV?", "language": "hi"}).json()
    assert "caqm.nic.in" in p["answer"]
    a = client.post("/api/agents/advisor", json={"persona": "elderly", "language": "hi", "routine": [{"label": "सैर", "time": "07:00"}]}).json()
    assert a["day_plan"][0]["label"] == "सैर"
    c = client.post("/api/agents/chat", json={"message": "Should I jog?", "language": "en", "history": [{"role": "user", "content": "hi"}]}).json()
    assert c["generated_by"] == "fallback" and c["answer"]
    n = client.get("/api/news?language=en").json()
    assert n["mode"] == "external_news"
    assert client.post("/api/agents/chat", json={"message": ""}).status_code == 422
