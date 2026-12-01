import re

from saansplan.agents import advisor, briefing, chat, llm, policy
from saansplan.agents.tools import ToolRecorder, get_forecast

MEDICAL = re.compile(r"\b(mg|dose|dosage|tablet|antibiotic|steroid|paracetamol|diagnos|cure)\b", re.I)


def test_number_grounding_detects_unsupported():
    tools = [{"aqi": {"point": 344.0, "lower": 220.8, "upper": 467.2}, "date": "2026-12-02"}]
    assert llm.unsupported_numbers("AQI 344 (range 221-467) on 2026-12-02. Wear an N95; call 112.", tools) == []
    assert llm.unsupported_numbers("AQI will be 390 tomorrow", tools) == [390.0]
    assert llm.unsupported_numbers("AQI ३४४ रहेगा", tools) == []          # Devanagari digits normalised
    assert llm.unsupported_numbers("AQI ४०० रहेगा", tools) == [400.0]


def test_grounded_generate_without_key_falls_back():
    assert llm.gemini_available() is False
    g = llm.grounded_generate("s", "p", lambda: [])
    assert g["ok"] is False and "GEMINI_API_KEY" in g["reason"]


def _check_grounded(resp, text):
    rec = ToolRecorder(resp.get("issue_date"))
    outputs = [resp] + [get_forecast()]
    assert llm.unsupported_numbers(text, outputs) == [], text


def test_briefing_fallback(replay_date):
    for lang in ("en", "hi"):
        r = briefing.run("citizen", lang, replay_date)
        assert r["generated_by"] == "fallback" and r["mode"] == "historical_replay"
        assert 3 <= len(r["lines"]) <= 6 and "get_forecast" in r["tools_used"]
        assert not MEDICAL.search(r["text"])


def test_policy_fallback_cites_source():
    r = policy.run("What happens at Stage III?", "en")
    assert r["generated_by"] == "fallback" and "caqm.nic.in" in r["answer"] and r["stages_referenced"] == [3]
    assert policy.run("AQI 420 rules?", "en")["stages_referenced"] == [3]


def test_advisor_fallback_structure(replay_date):
    r = advisor.run("student", "en", [{"label": "Morning assembly", "time": "08:00"}, {"label": "Cricket", "time": "5pm"}], replay_date)
    assert r["generated_by"] == "fallback"
    assert {"verdict", "day_plan", "health_notes", "see_doctor_if", "sources"} <= set(r)
    assert len(r["day_plan"]) == 2 and "112" in r["see_doctor_if"]
    assert not MEDICAL.search(str(r)) and "safe" not in " ".join(p["advice"] for p in r["day_plan"]).lower()


def test_chat_fallback_hindi_and_tools(replay_date):
    r = chat.run("GRAP stage kya hoga aur kyon?", "hi", [], replay_date)
    assert r["generated_by"] == "fallback" and r["tools_used"][0] == "get_forecast"
    assert re.search(r"[ऀ-ॿ]", r["answer"])
    e = chat.run("How accurate is the model?", "en", [], replay_date)
    assert "get_metrics" in e["tools_used"] and "MAE" in e["answer"]


def test_briefing_range_must_be_interval():
    from saansplan.agents.briefing import range_matches
    aqi = {"lower": 220.8, "upper": 467.2}
    assert range_matches("AQI 344, range 221-467", aqi)
    assert range_matches("AQI 344 (सीमा 221–467)", aqi)
    assert not range_matches("AQI 344, range 301-400", aqi)
