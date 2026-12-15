"""The requesting user's timezone and local date.

The API runs on UTC servers, so "today" and "besok" must come from the
user's own timezone, which the web app sends as an IANA name in the
``X-Timezone`` header. Unknown or malformed values fall back to
``INTEGRATION_DEFAULT_TIMEZONE``.
"""

from __future__ import annotations

from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi import Header

from app.config import settings

_MAX_TZ_LENGTH = 64


def default_timezone() -> str:
    return settings.INTEGRATION_DEFAULT_TIMEZONE or "Asia/Jakarta"


def resolve_timezone(name: str | None) -> str:
    candidate = (name or "").strip()
    if candidate and len(candidate) <= _MAX_TZ_LENGTH:
        try:
            ZoneInfo(candidate)
            return candidate
        except Exception:  # noqa: BLE001 - ZoneInfoNotFoundError, ValueError on odd keys
            pass
    return default_timezone()


def today_in(tz: str) -> date:
    return datetime.now(ZoneInfo(tz)).date()


async def user_timezone(x_timezone: str | None = Header(default=None, alias="X-Timezone")) -> str:
    """FastAPI dependency: validated IANA timezone of the caller."""
    return resolve_timezone(x_timezone)
