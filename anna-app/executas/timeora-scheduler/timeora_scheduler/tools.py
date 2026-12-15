"""Tool manifest and handlers for the Timeora Scheduler Executa."""

from __future__ import annotations

import re
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any

from . import store
from .core import nlparser
from .core.conflicts import check_conflicts, find_alternatives
from .core.prompts import build_parse_system_message
from .normalize import (
    as_duration,
    extract_json_object,
    normalize_date_str,
    normalize_event_parse,
    normalize_time_str,
    sanitize_user_text,
)
from .rpc import InvalidParams, InvokeContext, ReverseRpcError, ToolError, log

VERSION = "0.1.0"
DEFAULT_TIMEZONE = "Asia/Jakarta"
MAX_LIST_DAYS = 31
MAX_TITLE_LENGTH = 120
SAMPLING_TIMEOUT_S = 45.0

_TZ_RE = re.compile(r"^[A-Za-z0-9_+\-/]{1,64}$")

MANIFEST: dict[str, Any] = {
    "name": "timeora-scheduler",
    "display_name": "Timeora Scheduler",
    "version": VERSION,
    "description": (
        "Bilingual (Indonesian / English) scheduling assistant. Turns a natural-language "
        "request such as 'meeting tim marketing besok jam 2 siang 45 menit' into a calendar "
        "event, checks it against the user's saved events, and suggests open alternative "
        "slots when the requested time is already taken."
    ),
    "icon": "⏰",
    "category": "productivity",
    "tools": [
        {
            "name": "plan_event",
            "description": (
                "Understand a scheduling request written in Indonesian or English and return a "
                "draft event (title, date, start time, duration), any saved events it conflicts "
                "with, and up to three free alternative start times on the same day. Does not "
                "save anything: call save_event after the user confirms."
            ),
            "parameters": [
                {
                    "name": "text",
                    "type": "string",
                    "description": "The user's request, e.g. 'Jadwalkan rapat tim besok jam 14:00 selama 45 menit'.",
                    "required": True,
                },
                {
                    "name": "today",
                    "type": "string",
                    "description": "The user's current local date as YYYY-MM-DD, used to resolve words like 'besok' or 'next Monday'. Defaults to the current UTC date.",
                    "required": False,
                },
                {
                    "name": "timezone",
                    "type": "string",
                    "description": "The user's IANA time zone, e.g. 'Asia/Jakarta'.",
                    "required": False,
                    "default": DEFAULT_TIMEZONE,
                },
            ],
            "timeout": 60,
        },
        {
            "name": "save_event",
            "description": (
                "Save a confirmed event to the user's Timeora calendar. Refuses when the slot "
                "overlaps a saved event (returning the conflicts and free alternatives) unless "
                "force is true."
            ),
            "parameters": [
                {"name": "title", "type": "string", "description": "Event title.", "required": True},
                {"name": "date", "type": "string", "description": "Event date as YYYY-MM-DD.", "required": True},
                {"name": "start_time", "type": "string", "description": "Start time as HH:MM (24-hour).", "required": True},
                {
                    "name": "duration_minutes",
                    "type": "integer",
                    "description": "Length in minutes, 5 to 1440.",
                    "required": False,
                    "default": 60,
                },
                {
                    "name": "participants",
                    "type": "string",
                    "description": "Optional comma-separated participant names.",
                    "required": False,
                    "default": "",
                },
                {
                    "name": "force",
                    "type": "boolean",
                    "description": "Save even if the slot overlaps an existing event.",
                    "required": False,
                    "default": False,
                },
            ],
            "timeout": 20,
        },
        {
            "name": "list_events",
            "description": "List the user's saved Timeora events between two dates (inclusive, at most 31 days).",
            "parameters": [
                {
                    "name": "start_date",
                    "type": "string",
                    "description": "First day as YYYY-MM-DD. Defaults to the current UTC date.",
                    "required": False,
                },
                {
                    "name": "end_date",
                    "type": "string",
                    "description": "Last day as YYYY-MM-DD. Defaults to six days after start_date.",
                    "required": False,
                },
            ],
            "timeout": 30,
        },
        {
            "name": "delete_event",
            "description": "Delete one saved Timeora event by its date and id.",
            "parameters": [
                {"name": "date", "type": "string", "description": "The event's date as YYYY-MM-DD.", "required": True},
                {"name": "event_id", "type": "string", "description": "The id returned by save_event or list_events.", "required": True},
            ],
            "timeout": 20,
        },
    ],
    "credentials": [],
    "runtime": {"type": "binary"},
}


# --------------------------------------------------------------------------
# Argument helpers
# --------------------------------------------------------------------------


def _utc_today() -> date:
    return datetime.now(timezone.utc).date()


def _date_arg(args: dict[str, Any], name: str, *, default: date | None = None) -> date:
    raw = args.get(name)
    if raw in (None, ""):
        if default is None:
            raise InvalidParams(f"{name} is required (YYYY-MM-DD)")
        return default
    normalized = normalize_date_str(raw)
    if normalized is None or len(str(raw).strip()) != 10:
        raise InvalidParams(f"{name} must be a date as YYYY-MM-DD, got {raw!r}")
    return date.fromisoformat(normalized)


def _str_arg(args: dict[str, Any], name: str, *, required: bool = True, default: str = "") -> str:
    raw = args.get(name)
    if raw is None:
        if required:
            raise InvalidParams(f"{name} is required")
        return default
    if not isinstance(raw, str):
        raise InvalidParams(f"{name} must be a string")
    return raw


def _summary(ev: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": ev.get("id"),
        "title": ev.get("title"),
        "date": ev.get("date"),
        "start_time": ev.get("start_time"),
        "duration_minutes": ev.get("duration_minutes"),
    }


def _slot_report(
    events: list[dict[str, Any]], day: date, start_time: str, duration: int
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    start = datetime.strptime(start_time, "%H:%M").time()
    conflicts = check_conflicts(events, day, start, duration)
    alternatives = find_alternatives(events, day, start, duration) if conflicts else []
    return [_summary(ev) for ev in conflicts], alternatives


# --------------------------------------------------------------------------
# AI parsing through Anna sampling
# --------------------------------------------------------------------------


def _parse_with_ai(ctx: InvokeContext, text: str, today: date, tz: str) -> dict[str, Any]:
    """Parse via the host LLM; fall back to the offline parser if sampling fails.

    Only the sampling path consumes Anna AI credits, which is what makes a run
    count towards the Founding Builder Program's Qualified MAU. The offline
    fallback keeps the app usable during provider outages.
    """
    try:
        result = ctx.call(
            "sampling/createMessage",
            {
                "messages": [{"role": "user", "content": {"type": "text", "text": text}}],
                "systemPrompt": build_parse_system_message(today.isoformat(), tz),
                "maxTokens": 700,
                "temperature": 0.1,
                "responseFormat": {"type": "json_object"},
                "includeContext": "none",
                "metadata": {"executa_invoke_id": ctx.invoke_id, "tool": "plan_event"},
            },
            timeout=SAMPLING_TIMEOUT_S,
        )
        content = (result or {}).get("content") or {}
        raw = extract_json_object(str(content.get("text") or ""))
        parsed = normalize_event_parse(raw, today=today, original_text=text, source="ai")
        parsed["model"] = (result or {}).get("model")
        return parsed
    except (ReverseRpcError, ValueError) as exc:
        # Log the failure class only: the message can echo the user's request text.
        code = exc.code if isinstance(exc, ReverseRpcError) else None
        log(f"[plan_event] AI parse unavailable ({type(exc).__name__}, code={code}); using offline parser")
        fallback = nlparser.parse(text, today=today)
        fallback["source"] = "offline"
        fallback.setdefault("warnings", [])
        fallback["warnings"].insert(0, "Parsed offline — verify times")
        if isinstance(exc, ReverseRpcError) and exc.code is not None:
            fallback["ai_error_code"] = exc.code
        return fallback


# --------------------------------------------------------------------------
# Tool handlers
# --------------------------------------------------------------------------


def plan_event(args: dict[str, Any], ctx: InvokeContext) -> dict[str, Any]:
    try:
        text = sanitize_user_text(_str_arg(args, "text"))
    except ValueError as exc:
        raise ToolError(str(exc)) from exc
    today = _date_arg(args, "today", default=_utc_today())
    tz = _str_arg(args, "timezone", required=False, default=DEFAULT_TIMEZONE) or DEFAULT_TIMEZONE
    if not _TZ_RE.match(tz):
        raise InvalidParams("timezone must be an IANA name such as Asia/Jakarta")

    event = _parse_with_ai(ctx, text, today, tz)
    # The offline parser can leave date/time empty for non-create phrasing.
    event["date"] = normalize_date_str(event.get("date")) or today.isoformat()
    event["start_time"] = normalize_time_str(event.get("start_time")) or "09:00"
    day = date.fromisoformat(event["date"])
    duration = as_duration(event.get("duration_minutes"), 60)
    existing = store.get_day(ctx, event["date"])
    conflicts, alternatives = _slot_report(existing, day, event["start_time"], duration)
    return {
        "status": "conflict" if conflicts else "available",
        "event": event,
        "conflicts": conflicts,
        "alternatives": alternatives,
        "source": event.get("source"),
    }


def save_event(args: dict[str, Any], ctx: InvokeContext) -> dict[str, Any]:
    title = _str_arg(args, "title").strip()
    if not title:
        raise InvalidParams("title must not be empty")
    if len(title) > MAX_TITLE_LENGTH:
        raise InvalidParams(f"title must be at most {MAX_TITLE_LENGTH} characters")
    day = _date_arg(args, "date")
    start_time = normalize_time_str(args.get("start_time"))
    if start_time is None:
        raise InvalidParams("start_time must be HH:MM (24-hour)")
    raw_duration = args.get("duration_minutes", 60)
    if isinstance(raw_duration, bool) or not isinstance(raw_duration, int):
        raise InvalidParams("duration_minutes must be an integer")
    if not 5 <= raw_duration <= 1440:
        raise InvalidParams("duration_minutes must be between 5 and 1440")
    participants = _str_arg(args, "participants", required=False).strip()[:300]
    force = args.get("force", False)
    if not isinstance(force, bool):
        raise InvalidParams("force must be a boolean")

    event = {
        "id": uuid.uuid4().hex,
        "title": title,
        "date": day.isoformat(),
        "start_time": start_time,
        "duration_minutes": raw_duration,
        "participants": participants,
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    report: dict[str, Any] = {}

    def add(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
        # Re-checked on every attempt so a racing save is never double-booked silently.
        conflicts, alternatives = _slot_report(events, day, start_time, raw_duration)
        report.update(conflicts=conflicts, alternatives=alternatives)
        if conflicts and not force:
            raise _Refused()
        return [*events, event]

    try:
        store.update_day(ctx, day.isoformat(), add)
    except _Refused:
        return {"saved": False, "conflicts": report["conflicts"], "alternatives": report["alternatives"]}
    return {"saved": True, "event": event, "conflicts": report["conflicts"]}


class _Refused(Exception):
    """save_event found a conflict and force was false."""


def list_events(args: dict[str, Any], ctx: InvokeContext) -> dict[str, Any]:
    start = _date_arg(args, "start_date", default=_utc_today())
    end = _date_arg(args, "end_date", default=start + timedelta(days=6))
    if end < start:
        raise InvalidParams("end_date must not be before start_date")
    span = (end - start).days + 1
    if span > MAX_LIST_DAYS:
        raise InvalidParams(f"at most {MAX_LIST_DAYS} days per call")
    events: list[dict[str, Any]] = []
    for offset in range(span):
        events.extend(store.get_day(ctx, (start + timedelta(days=offset)).isoformat()))
    return {"start_date": start.isoformat(), "end_date": end.isoformat(), "events": events}


def delete_event(args: dict[str, Any], ctx: InvokeContext) -> dict[str, Any]:
    day = _date_arg(args, "date")
    event_id = _str_arg(args, "event_id").strip()
    if not event_id:
        raise InvalidParams("event_id must not be empty")
    def remove(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
        remaining = [ev for ev in events if str(ev.get("id")) != event_id]
        if len(remaining) == len(events):
            raise ToolError(f"No event {event_id} on {day.isoformat()}")
        return remaining

    store.update_day(ctx, day.isoformat(), remove)
    return {"deleted": True, "event_id": event_id, "date": day.isoformat()}


TOOLS = {
    "plan_event": plan_event,
    "save_event": save_event,
    "list_events": list_events,
    "delete_event": delete_event,
}
