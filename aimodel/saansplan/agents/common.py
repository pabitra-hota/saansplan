"""Shared agent helpers: language text, source lists, response envelope."""
from __future__ import annotations

from config.settings import load_json

STAGE_ROMAN = {0: "0", 1: "I", 2: "II", 3: "III", 4: "IV"}
CAT_HI = {"Good": "अच्छा", "Satisfactory": "संतोषजनक", "Moderate": "मध्यम", "Poor": "खराब",
          "Very Poor": "बहुत खराब", "Severe": "गंभीर"}

SAFETY_SYSTEM = (
    "You are SaansPlan, an air-quality decision assistant for Delhi NCR. Rules you must follow: "
    "(1) Only state numbers, dates and GRAP stages that appear in the provided tool data; never invent values. "
    "(2) Predicted GRAP risk is never official activation; never announce closures or bans - say they 'may lead authorities to consider' measures and cite caqm.nic.in. "
    "(3) No medicines, doses, diagnoses or cures; only the general actions given in the health advice data. "
    "(4) SHAP drivers explain the model, not pollution sources. "
    "(5) Never call any time window 'safe'. "
    "(6) If the data's mode is 'historical_replay', it is a replay of a past forecast: name the target date and do not call it 'tomorrow'; you may compare with the actual value if provided. "
    "Be concise and verdict-first."
)


def lang_instruction(language: str) -> str:
    return ("Answer in Hindi (Devanagari script); translate category names and driver labels into Hindi "
            "(e.g. Very Poor = बहुत खराब), keep 'GRAP', 'AQI' and numbers as they are."
            if language == "hi" else "Answer in English.")


def sources_from(f: dict | None = None) -> list[dict]:
    pol = load_json("grap_policy.json")
    src = [{"name": "CAQM GRAP", "url": pol["source_url"]},
           {"name": "CPCB National AQI", "url": load_json("health_advice.json")["source_url"]}]
    if f:
        src.insert(0, {"name": "SaansPlan model " + f.get("mode", ""), "detail": f.get("data_source")})
        src.append({"name": "Weather", "detail": f.get("weather_source")})
    return src


def envelope(agent: str, generated_by: str, body: dict, rec=None, f: dict | None = None, reason: str | None = None) -> dict:
    out = {"agent": agent, "generated_by": generated_by, **body,
           "tools_used": rec.names() if rec else [], "sources": body.get("sources") or sources_from(f)}
    if f:
        for k in ("mode", "issue_time", "target_date", "last_observation_time", "data_source", "model_version",
                  "weather_source", "weather_eval_type"):
            out.setdefault(k, f.get(k))
    if generated_by == "gemini":
        from saansplan.agents import llm
        out["model"] = llm.LAST_MODEL
    if reason and generated_by == "fallback":
        out["fallback_reason"] = reason
    return out
