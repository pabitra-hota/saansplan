"""Policy agent: answers GRAP questions ONLY from config/grap_policy.json, always citing the source."""
from __future__ import annotations

import re

from saansplan.agents import llm
from saansplan.agents.common import SAFETY_SYSTEM, envelope, lang_instruction
from saansplan.agents.tools import ToolRecorder, get_grap_policy

ROMAN = {"iv": 4, "iii": 3, "ii": 2, "i": 1}


def relevant_stages(question: str) -> list[int] | None:
    q = question.lower()
    found = set()
    for m in re.finditer(r"stage\s*(iv|iii|ii|i|[1-4])\b|चरण\s*(iv|iii|ii|i|[1-4])", q):
        tok = m.group(1) or m.group(2)
        found.add(ROMAN.get(tok) or int(tok))
    for m in re.finditer(r"\b(\d{2,3})\b", q):
        v = int(m.group(1))
        if 0 <= v <= 500:
            from saansplan.decision.grap_engine import stage_for_aqi
            found.add(stage_for_aqi(v))
    return sorted(found) or None


def run(question: str, language: str = "en") -> dict:
    language = "hi" if language == "hi" else "en"
    rec = ToolRecorder()
    stages = relevant_stages(question)
    pol = rec.call(get_grap_policy, stage=None)
    chosen = [s for s in pol["stages"] if stages is None or s["stage"] in stages]
    key = "summary_hi" if language == "hi" else "summary"
    fb_lines = [f"{s['name']} (AQI {s['aqi_min']}–{s['aqi_max']}): {s[key]}" for s in chosen]
    fb_lines.append(("स्रोत: " if language == "hi" else "Source: ") + pol["source_url"] +
                    (" (नीति पाठ मानव द्वारा सत्यापित नहीं)" if language == "hi" else " (policy text not yet human-verified; check the latest CAQM order)"))
    body = {"mode": "policy_text", "question": question, "language": language, "stages_referenced": [s["stage"] for s in chosen],
            "source_url": pol["source_url"], "policy_verified_by_human": pol["verified_by_human"],
            "sources": [{"name": "CAQM GRAP", "url": pol["source_url"]}]}
    prompt = (f"Question: {question}\nAnswer ONLY from this GRAP policy text; if the answer is not in it, say so. "
              f"End with 'Source: {pol['source_url']}'. {lang_instruction(language)}\nPolicy text (JSON): {chosen}\n"
              f"Disclaimer to respect: {pol['disclaimer']}")
    g = llm.grounded_generate(SAFETY_SYSTEM, prompt, rec.outputs)
    if g["ok"]:
        txt = g["text"] if pol["source_url"] in g["text"] else g["text"] + f"\nSource: {pol['source_url']}"
        return envelope("policy", "gemini", body | {"answer": txt}, rec)
    return envelope("policy", "fallback", body | {"answer": "\n".join(fb_lines)}, rec, reason=g.get("reason"))
