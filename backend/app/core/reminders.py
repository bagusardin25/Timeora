"""Server-side email reminders.

``run_due_reminders`` is safe to call from several places at once (an
in-process loop on every replica, an external cron): each reminder is
claimed in ``reminder_deliveries`` before it is sent, and the primary key
makes the claim succeed exactly once.
"""

from __future__ import annotations

import html
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app import data_access
from app.config import settings
from app.core.recurrence import occurrences_between
from app.integrations.email import resend_configured, send_plain_email
from app.user_time import default_timezone

# A run also catches reminders whose moment passed this recently (missed
# ticks, a restart); older ones are dropped rather than sent late.
LOOKBACK = timedelta(minutes=10)
# Never remind about something that started more than this long ago.
STARTED_GRACE = timedelta(minutes=1)


def _zone(name: str | None) -> ZoneInfo:
    for candidate in (name, default_timezone(), "UTC"):
        if not candidate:
            continue
        try:
            return ZoneInfo(candidate)
        except Exception:  # noqa: BLE001 - bad stored value: fall through
            continue
    return ZoneInfo("UTC")


def _format(event: dict, start_local: datetime, locale: str | None) -> tuple[str, str]:
    title = str(event.get("title") or "Event")
    minutes = int(event.get("reminder_minutes") or 0)
    clock = start_local.strftime("%H.%M" if locale == "id" else "%H:%M")
    day = start_local.strftime("%d/%m/%Y")
    link = f"{settings.PUBLIC_APP_URL.rstrip('/')}/dashboard"
    if locale == "id":
        subject = f"Pengingat: {title} pukul {clock}"
        lead = "Sekarang" if minutes == 0 else f"{minutes} menit lagi"
        footer = "Kamu menerima email ini karena mengaktifkan pengingat untuk event ini. Matikan pengingat email di Profil."
        cta = "Buka kalender"
    else:
        subject = f"Reminder: {title} at {clock}"
        lead = "Starting now" if minutes == 0 else f"In {minutes} minutes"
        footer = "You get this because the event has a reminder. Turn off email reminders in your Profile."
        cta = "Open calendar"
    location = str(event.get("location_url") or "")
    body = (
        f"<p style=\"color:#6d28d9;font-weight:600\">{html.escape(lead)}</p>"
        f"<h2 style=\"margin:4px 0\">{html.escape(title)}</h2>"
        f"<p>{html.escape(day)} &middot; {html.escape(clock)} ({int(event.get('duration_minutes') or 60)} min)</p>"
        + (f"<p><a href=\"{html.escape(location)}\">{html.escape(location)}</a></p>" if location.startswith(("https://", "http://")) else "")
        + f"<p><a href=\"{html.escape(link)}\">{html.escape(cta)}</a></p>"
        f"<p style=\"color:#71717a;font-size:12px\">{html.escape(footer)}</p>"
    )
    return subject, body


async def run_due_reminders(now: datetime | None = None) -> dict[str, int]:
    """Send every reminder that is due now. Returns counts for logging."""
    counts = {"due": 0, "sent": 0, "already_sent": 0, "failed": 0}
    if not settings.REMINDERS_ENABLED or not resend_configured():
        return counts
    now = now or datetime.now(UTC)
    # Wide enough for any UTC offset (-12h..+14h) plus the largest reminder (1 day).
    start, end = (now - timedelta(days=2)).date(), (now + timedelta(days=2)).date()
    candidates = await data_access.reminder_candidates(start, end, settings.REMINDERS_BATCH_LIMIT)

    for event in candidates:
        zone = _zone(event.get("owner_timezone"))
        minutes = int(event.get("reminder_minutes") or 0)
        for occurrence in occurrences_between([event], start, end):
            day = date.fromisoformat(str(occurrence["date"]))
            start_local = datetime.combine(day, time.fromisoformat(str(occurrence["start_time"])), tzinfo=zone)
            fire_at = (start_local - timedelta(minutes=minutes)).astimezone(UTC)
            if not (now - LOOKBACK < fire_at <= now) or start_local < now - STARTED_GRACE:
                continue
            counts["due"] += 1
            series_id = str(event["id"])
            if not await data_access.claim_reminder(series_id, str(event["user_id"]), day, fire_at):
                counts["already_sent"] += 1
                continue
            subject, body = _format(occurrence, start_local, event.get("owner_locale"))
            if await send_plain_email(str(event["owner_email"]), subject, body):
                counts["sent"] += 1
            else:
                counts["failed"] += 1
                await data_access.release_reminder(series_id, day, fire_at)
    return counts
