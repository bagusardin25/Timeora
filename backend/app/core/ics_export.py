"""
iCalendar (.ics) export — RFC 5545 compliant.

Generates a VCALENDAR with VEVENT entries from a list of event dicts.
No external dependencies.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

_RECURRENCE_BYDAY = {
    "senin": "MO",
    "monday": "MO",
    "selasa": "TU",
    "tuesday": "TU",
    "rabu": "WE",
    "wednesday": "WE",
    "kamis": "TH",
    "thursday": "TH",
    "jumat": "FR",
    "jum'at": "FR",
    "friday": "FR",
    "sabtu": "SA",
    "saturday": "SA",
    "minggu": "SU",
    "sunday": "SU",
}


def _format_dt(d: date, t: time) -> str:
    """Format a date + time as an iCalendar DATETIME value (local time)."""
    dt = datetime.combine(d, t)
    return dt.strftime("%Y%m%dT%H%M%S")


def _escape(text: str) -> str:
    """Escape special characters for iCalendar text values."""
    # A bare CR would start a new content line in some parsers (property injection).
    return (
        text.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\\n")
        .replace("\r", "\\n")
        .replace("\n", "\\n")
    )


def _rrule(rule: str | None) -> str | None:
    if not rule:
        return None
    normalized = rule.strip().lower()
    if normalized == "daily":
        return "FREQ=DAILY"
    if normalized == "monthly":
        return "FREQ=MONTHLY"
    if normalized == "weekdays":
        return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"
    if normalized == "weekly":
        return "FREQ=WEEKLY"
    if normalized.startswith("weekly:"):
        day = normalized.split(":", 1)[1]
        byday = _RECURRENCE_BYDAY.get(day)
        if byday:
            return f"FREQ=WEEKLY;BYDAY={byday}"
    return None


def _as_date(value) -> date | None:
    if isinstance(value, date):
        return value
    if isinstance(value, str) and value:
        try:
            return date.fromisoformat(value[:10])
        except ValueError:
            return None
    return None


def _dt_prop(name: str, d: date, t: time, tzid: str | None) -> str:
    """DTSTART/DTEND/EXDATE line: wall time in ``tzid``, or floating without one."""
    if tzid:
        return f"{name};TZID={tzid}:{_format_dt(d, t)}"
    return f"{name}:{_format_dt(d, t)}"


def _until(last_day: date, tzid: str | None) -> str:
    """RRULE UNTIL for the last day of a series (UTC when DTSTART has a TZID)."""
    end_local = datetime.combine(last_day, time(23, 59, 59))
    if not tzid:
        return end_local.strftime("%Y%m%dT%H%M%S")
    return end_local.replace(tzinfo=ZoneInfo(tzid)).astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def generate_ics(
    events: list[dict],
    calendar_name: str = "Timeora",
    *,
    tzid: str | None = None,
    refresh_minutes: int | None = None,
) -> str:
    """Generate a valid .ics string from a list of event dicts.

    Each event dict should have: id, title, date, start_time, duration_minutes.
    """
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        f"PRODID:-//{calendar_name}//EN",
        f"X-WR-CALNAME:{_escape(calendar_name)}",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
    ]
    if tzid:
        try:
            ZoneInfo(tzid)
        except Exception:  # noqa: BLE001 - unknown zone: fall back to floating times
            tzid = None
    if tzid:
        lines.append(f"X-WR-TIMEZONE:{tzid}")
    if refresh_minutes:
        # Hint for subscribing clients (Apple/Outlook honour it; Google polls on its own).
        lines.append(f"REFRESH-INTERVAL;VALUE=DURATION:PT{int(refresh_minutes)}M")
        lines.append(f"X-PUBLISHED-TTL:PT{int(refresh_minutes)}M")

    now_stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")

    for ev in events:
        ev_date = ev.get("date")
        if isinstance(ev_date, str):
            ev_date = date.fromisoformat(ev_date)

        ev_time = ev.get("start_time")
        if isinstance(ev_time, str):
            parts = ev_time.split(":")
            ev_time = time(int(parts[0]), int(parts[1]),
                          int(parts[2]) if len(parts) > 2 else 0)

        duration = int(ev.get("duration_minutes", 60))
        end_dt = datetime.combine(ev_date, ev_time) + timedelta(minutes=duration)

        uid = ev.get("id", str(uuid4()))
        title = _escape(ev.get("title", "Untitled"))
        participants = ev.get("participants", "")
        description = ev.get("description", "")
        location_url = ev.get("location_url")
        recurrence_rule = _rrule(ev.get("recurrence_rule"))

        lines.append("BEGIN:VEVENT")
        lines.append(f"UID:{uid}")
        lines.append(f"DTSTAMP:{now_stamp}")
        lines.append(_dt_prop("DTSTART", ev_date, ev_time, tzid))
        lines.append(_dt_prop("DTEND", end_dt.date(), end_dt.time(), tzid))
        lines.append(f"SUMMARY:{title}")
        description_parts = [description] if description else []
        if participants:
            description_parts.append(f"Participants: {participants}")
        if description_parts:
            lines.append(f"DESCRIPTION:{_escape(chr(10).join(description_parts))}")
        if location_url:
            lines.append(f"URL:{location_url}")
        if recurrence_rule:
            until = _as_date(ev.get("recurrence_until"))
            if until:
                recurrence_rule += f";UNTIL={_until(until, tzid)}"
            lines.append(f"RRULE:{recurrence_rule}")
            for skipped in ev.get("recurrence_exdates") or []:
                skipped_day = _as_date(skipped)
                if skipped_day:
                    lines.append(_dt_prop("EXDATE", skipped_day, ev_time, tzid))
        reminder = ev.get("reminder_minutes")
        if isinstance(reminder, int) and reminder >= 0:
            lines.extend([
                "BEGIN:VALARM",
                "ACTION:DISPLAY",
                f"DESCRIPTION:{title}",
                f"TRIGGER:-PT{reminder}M",
                "END:VALARM",
            ])
        lines.append("END:VEVENT")

    lines.append("END:VCALENDAR")
    return "\r\n".join(lines)
