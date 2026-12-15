"""Input sanitising and AI-output normalisation.

Ported from ``backend/app/core/ai_parse.py`` without the FastAPI / httpx /
settings dependencies: the LLM call itself now goes through Anna's
``sampling/createMessage`` (see ``tools.py``), so only the pure helpers are
needed here. Keep the behaviour in step with the backend copy.
"""

from __future__ import annotations

import json
import re
from datetime import date, datetime, time, timedelta
from typing import Any

from .core import nlparser

MAX_TEXT_LENGTH = 1000

INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?(previous|prior|above)\s+(instructions?|prompts?|rules?)",
    r"disregard\s+(all\s+)?(previous|prior|above)",
    r"forget\s+(everything|all\s+instructions?)",
    r"system\s+prompt",
    r"you\s+are\s+now\b",
    r"new\s+instructions?\s*:",
    r"override\s+(the\s+)?system",
    r"developer\s+mode",
    r"jailbreak",
    r"reveal\s+(your\s+)?(hidden\s+)?prompt",
    r"act\s+as\s+(if\s+you\s+are|DAN|developer)",
]


def sanitize_user_text(text: str) -> str:
    """Return cleaned text or raise ``ValueError`` with a user-facing reason."""
    cleaned = (text or "").strip()
    if not cleaned:
        raise ValueError("text is required")
    lowered = cleaned.lower()
    for pattern in INJECTION_PATTERNS:
        if re.search(pattern, lowered):
            raise ValueError("Input contains disallowed content")
    cleaned = re.sub(
        r"^(please\s+)?(ignore|disregard).{0,40}:\s*",
        "",
        cleaned,
        flags=re.I,
    ).strip()
    return cleaned[:MAX_TEXT_LENGTH]


def extract_json_object(text: str) -> dict[str, Any]:
    """Extract a JSON object from model output (raw or fenced)."""
    payload = (text or "").strip()
    if not payload:
        raise ValueError("Empty AI response")

    try:
        data = json.loads(payload)
        if isinstance(data, dict):
            return data
    except json.JSONDecodeError:
        pass

    fenced = re.search(r"```(?:json)?\s*\n?(.*?)\n?\s*```", payload, re.DOTALL)
    if fenced:
        data = json.loads(fenced.group(1).strip())
        if isinstance(data, dict):
            return data

    match = re.search(r"\{.*\}", payload, re.DOTALL)
    if match:
        data = json.loads(match.group(0))
        if isinstance(data, dict):
            return data

    raise ValueError(f"Could not extract valid JSON from AI response: {payload[:300]}")


_TITLE_FLUFF_RE = re.compile(
    r"\b(oke+|ok|okey|kalo|kalau|gitu|buatin|buatkan|buatlah|tolong|please|"
    r"mohon|saya|aku|dong|deh|ya+|yuk|ignore|disregard)\b",
    re.I,
)


def _looks_clean_title(title: str) -> bool:
    cleaned = (title or "").strip()
    if not cleaned or cleaned.lower() in {"null", "none", "untitled", "untitled event"}:
        return False
    if len(cleaned) > 60 or len(cleaned.split()) > 8:
        return False
    if _TITLE_FLUFF_RE.search(cleaned):
        return False
    return True


def _resolve_title(model_title: Any, original_text: str) -> str:
    candidate = str(model_title or "").strip()
    if _looks_clean_title(candidate):
        return candidate
    fallback = nlparser._extract_title(original_text)  # noqa: SLF001
    return fallback or "Meeting"


def _as_bool(value: Any, default: bool = False) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        low = value.strip().lower()
        if low in {"true", "1", "yes", "y"}:
            return True
        if low in {"false", "0", "no", "n"}:
            return False
    return default


def as_duration(value: Any, default: int = 60) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return default
    return max(5, min(1440, number))


def normalize_time_str(value: Any) -> str | None:
    if value is None or value == "":
        return None
    if isinstance(value, time):
        return value.strftime("%H:%M")
    text = str(value).strip()
    match = re.match(r"^(\d{1,2}):(\d{2})(?::\d{2})?$", text)
    if not match:
        return None
    hour, minute = int(match.group(1)), int(match.group(2))
    if hour > 23 or minute > 59:
        return None
    return f"{hour:02d}:{minute:02d}"


def normalize_date_str(value: Any) -> str | None:
    if value is None or value == "":
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value.isoformat()
    text = str(value).strip()
    try:
        return date.fromisoformat(text[:10]).isoformat()
    except ValueError:
        return None


def normalize_event_parse(
    raw: dict[str, Any],
    *,
    today: date,
    original_text: str,
    source: str = "ai",
) -> dict[str, Any]:
    """Normalise an AI parse into the nlparser-compatible event dict."""
    title = _resolve_title(raw.get("title"), original_text)

    date_value = normalize_date_str(raw.get("date")) or today.isoformat()
    time_value = normalize_time_str(raw.get("start_time")) or "09:00"
    duration = as_duration(raw.get("duration_minutes"), 60)
    participants = raw.get("participants")
    participants = "" if participants is None else str(participants).strip()

    prefer_free = _as_bool(raw.get("prefer_free_slot"), False)
    if not prefer_free and nlparser._mentions_free_slot(original_text):  # noqa: SLF001
        prefer_free = True

    time_explicit = _as_bool(raw.get("time_explicit"), False)
    if raw.get("start_time") in (None, "", "null") and not time_explicit:
        time_explicit = False
    elif normalize_time_str(raw.get("start_time")) and "time_explicit" not in raw:
        time_explicit = not prefer_free

    recurrence = raw.get("recurrence")
    recurrence = None if recurrence in ("", "null", None) else str(recurrence)

    start_at = None
    end_at = None
    try:
        start_dt = datetime.fromisoformat(f"{date_value}T{time_value}")
        start_at = start_dt.isoformat()
        end_at = (start_dt + timedelta(minutes=duration)).isoformat()
    except ValueError:
        pass

    warnings: list[str] = []
    if not normalize_time_str(raw.get("start_time")):
        warnings.append("No time found — defaulting to 09:00")
    if raw.get("duration_minutes") in (None, "", "null", 0):
        warnings.append("No duration found — defaulting to 60 minutes")

    return {
        "intent": "create",
        "title": title,
        "date": date_value,
        "start_time": time_value,
        "duration_minutes": duration,
        "participants": participants,
        "source": source,
        "start_at": start_at,
        "end_at": end_at,
        "warnings": warnings,
        "recurrence": recurrence,
        "prefer_free_slot": prefer_free,
        "time_explicit": time_explicit,
    }
