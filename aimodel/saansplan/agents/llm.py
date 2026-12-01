"""Gemini wrapper (google-genai SDK) + number-grounding checks.

Every agent returns generated_by = "gemini" | "fallback". If the key is missing, the call errors,
or the reply states numbers not present in the same request's tool outputs (after one regeneration),
the agent uses its rule-based template built from the same tool outputs."""
from __future__ import annotations

import json
import logging
import re
import time
from functools import lru_cache
from typing import Any, Callable

from config.settings import GEMINI_API_KEY, GEMINI_MODEL

log = logging.getLogger("saansplan.llm")
TIMEOUT_MS = 20_000
RETRIES = 1

DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")
NUM_RE = re.compile(r"(?<![A-Za-z0-9.])\d+(?:[.,]\d+)*")
# numbers that are part of fixed safety vocabulary, not data claims
ALWAYS_ALLOWED = {95.0, 112.0}


FORCE_FALLBACK = False   # set True to force rule-based output (exports, tests)


def gemini_available() -> bool:
    return bool(GEMINI_API_KEY) and not FORCE_FALLBACK


# ---------------- grounding ----------------

def extract_numbers(text: str) -> list[float]:
    t = (text or "").translate(DEVANAGARI_DIGITS)
    out = []
    for m in NUM_RE.findall(t):
        m = m.replace(",", "") if re.fullmatch(r"\d{1,3}(,\d{3})+", m) else m.replace(",", ".")
        parts = m.split(".")
        try:
            out.append(float(m) if len(parts) <= 2 else float(parts[0]))
        except ValueError:
            continue
    return out


def tool_numbers(obj: Any) -> set[float]:
    """All numbers in tool outputs, including those embedded in strings (dates, ranges)."""
    s = json.dumps(obj, ensure_ascii=False, default=str)
    nums = set()
    for m in NUM_RE.findall(s.translate(DEVANAGARI_DIGITS)):
        for piece in re.split(r"[.,]", m) + [m.replace(",", "")]:
            try:
                nums.add(float(piece))
            except ValueError:
                pass
    return nums


def unsupported_numbers(reply: str, tool_outputs: Any) -> list[float]:
    allowed = tool_numbers(tool_outputs) | ALWAYS_ALLOWED
    bad = []
    for n in extract_numbers(reply):
        if any(abs(n - a) <= max(0.5, 0.01 * abs(a)) for a in allowed):
            continue
        bad.append(n)
    return bad


# ---------------- client ----------------

@lru_cache(maxsize=1)
def _client():
    from google import genai
    from google.genai import types
    return genai.Client(api_key=GEMINI_API_KEY, http_options=types.HttpOptions(timeout=TIMEOUT_MS))


_UNHEALTHY: dict[str, float] = {}     # model -> time it may be retried (circuit breaker)
UNHEALTHY_S = 300
MAX_MODELS_PER_CALL = 3
LAST_MODEL: str | None = None


def _is_flash(n: str) -> bool:
    return "flash" in n and not any(x in n for x in ("image", "tts", "preview", "exp", "omni", "audio", "live"))


@lru_cache(maxsize=1)
def _listed_models() -> tuple[str, ...]:
    try:
        return tuple(m.name.split("/")[-1] for m in _client().models.list())
    except Exception as e:  # pragma: no cover - network
        log.warning("model list failed: %s", e)
        return ()


def candidate_models() -> list[str]:
    """GEMINI_MODEL first, then the newest Flash, then the newest Flash-Lite (from the live model list)."""
    names = _listed_models()
    flash = sorted([n for n in names if _is_flash(n) and "lite" not in n], reverse=True)
    lite = sorted([n for n in names if _is_flash(n) and "lite" in n], reverse=True)
    order = [GEMINI_MODEL] + flash[:1] + lite[:1] + flash[1:2]
    return list(dict.fromkeys(m for m in order if m))


def model_name() -> str:
    """The model that would be tried first right now."""
    now = time.time()
    return next((m for m in candidate_models() if _UNHEALTHY.get(m, 0) <= now), GEMINI_MODEL)


def _transient(msg: str) -> bool:
    return any(k in msg for k in ("503", "504", "429", "unavailable", "deadline", "overloaded", "resource_exhausted", "timed out", "timeout"))


def generate(system: str, prompt: str, tools: list[Callable] | None = None, max_tool_calls: int = 4,
             temperature: float = 0.2) -> tuple[str, list[str]]:
    """Returns (text, function_names_called). Tries up to MAX_MODELS_PER_CALL models: a 404 (retired)
    or 503/504/429 (overloaded) moves on to the next candidate; overloaded models are skipped for
    UNHEALTHY_S seconds. One retry overall per model chain. Raises on failure."""
    global LAST_MODEL
    from google.genai import types
    cfg = types.GenerateContentConfig(system_instruction=system, temperature=temperature)
    if tools:
        cfg.tools = tools
        cfg.automatic_function_calling = types.AutomaticFunctionCallingConfig(maximum_remote_calls=max_tool_calls)
    now = time.time()
    models = [m for m in candidate_models() if _UNHEALTHY.get(m, 0) <= now][:MAX_MODELS_PER_CALL] or [GEMINI_MODEL]
    errors = []
    for model in models:
        for attempt in range(RETRIES + 1):
            try:
                resp = _client().models.generate_content(model=model, contents=prompt, config=cfg)
                text = (resp.text or "").strip()
                if not text:
                    raise RuntimeError("empty response")
                called = []
                for c in (resp.automatic_function_calling_history or []):
                    for p in (c.parts or []):
                        if getattr(p, "function_call", None):
                            called.append(p.function_call.name)
                LAST_MODEL = model
                return text, called
            except Exception as e:  # pragma: no cover - network
                msg = str(e).lower()
                errors.append(f"{model}: {str(e)[:120]}")
                if "404" in msg or "not found" in msg or "no longer available" in msg:
                    _UNHEALTHY[model] = time.time() + 24 * 3600
                    break
                if _transient(msg):
                    _UNHEALTHY[model] = time.time() + UNHEALTHY_S
                    break                      # next model rather than hammering an overloaded one
                if attempt == RETRIES:
                    break
    raise RuntimeError("Gemini call failed: " + " | ".join(errors))


def grounded_generate(system: str, prompt: str, tool_outputs_fn: Callable[[], Any],
                      tools: list[Callable] | None = None, max_tool_calls: int = 4) -> dict:
    """Generate, verify numbers against tool outputs; regenerate once with feedback; else fail.
    tool_outputs_fn is called AFTER generation (function-calling tools may add outputs)."""
    if not gemini_available():
        return {"ok": False, "reason": "GEMINI_API_KEY not set"}
    feedback = ""
    for attempt in range(2):
        try:
            text, called = generate(system, prompt + feedback, tools, max_tool_calls)
        except Exception as e:
            return {"ok": False, "reason": str(e)[:300]}
        bad = unsupported_numbers(text, tool_outputs_fn())
        if not bad:
            return {"ok": True, "text": text, "tools_called": called, "regenerated": attempt == 1, "model": LAST_MODEL}
        feedback = (f"\n\nYour previous answer contained numbers not present in the tool data: {bad}. "
                    "Rewrite it using ONLY numbers that appear in the tool data, or no numbers.")
    return {"ok": False, "reason": f"unsupported numbers after regeneration: {bad}"}
