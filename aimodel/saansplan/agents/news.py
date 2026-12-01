"""News agent: Google News RSS (Delhi AQI, GRAP, IMD) in English/Hindi; 2-line summaries from
title + description only; links kept; 30-minute cache."""
from __future__ import annotations

import html
import re
import time
from urllib.parse import quote_plus

import feedparser

from config.settings import OFFLINE

TTL = 1800
QUERIES = {"en": ["Delhi AQI", "GRAP Delhi CAQM", "IMD Delhi weather pollution"],
           "hi": ["दिल्ली AQI प्रदूषण", "GRAP दिल्ली", "IMD दिल्ली मौसम"]}
_cache: dict[str, tuple[float, dict]] = {}


def _clean(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html.unescape(s or ""))).strip()


def fetch_news(language: str = "en", limit: int = 8) -> dict:
    lang = "hi" if language == "hi" else "en"
    if lang in _cache and time.time() - _cache[lang][0] < TTL:
        return _cache[lang][1]
    if OFFLINE:
        return {"mode": "external_news", "items": [], "language": lang, "error": "offline mode", "generated_by": "fallback"}
    items, seen = [], set()
    for q in QUERIES[lang]:
        hl = "hi&gl=IN&ceid=IN:hi" if lang == "hi" else "en-IN&gl=IN&ceid=IN:en"
        url = f"https://news.google.com/rss/search?q={quote_plus(q)}+when:7d&hl={hl}"
        try:
            feed = feedparser.parse(url, request_headers={"User-Agent": "SaansPlan/1.0"})
        except Exception:
            continue
        for e in feed.entries[:6]:
            title = _clean(e.get("title", ""))
            if title in seen:
                continue
            seen.add(title)
            src = _clean(e.get("source", {}).get("title", "")) if isinstance(e.get("source"), dict) else ""
            desc = _clean(e.get("summary", ""))
            headline = title.rsplit(" - ", 1)[0] if src and title.endswith(src) else title
            line2 = desc if desc and desc[:40] not in headline else (f"Source: {src}" if lang == "en" else f"स्रोत: {src}")
            items.append({"title": headline, "summary": [headline, line2[:220]], "source": src,
                          "published": e.get("published"), "link": e.get("link"), "query": q})
    items.sort(key=lambda x: time.mktime(time.strptime(x["published"], "%a, %d %b %Y %H:%M:%S %Z")) if x.get("published") else 0,
               reverse=True)
    out = {"mode": "external_news", "language": lang, "items": items[:limit], "generated_by": "fallback",
           "method": "Summaries built from RSS title and description only.",
           "source": "Google News RSS", "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%S")}
    _cache[lang] = (time.time(), out)
    return out
