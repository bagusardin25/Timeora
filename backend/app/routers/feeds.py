"""Private calendar subscription (webcal) feed.

Google Calendar, Apple Calendar and Outlook can subscribe to the feed URL
and keep Timeora's events in sync (read-only) without any OAuth setup.
"""

from __future__ import annotations

import re
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from app import data_access
from app.auth import get_current_user
from app.config import settings
from app.core.ics_export import generate_ics
from app.rate_limit import HOUR, allow, enforce
from app.user_time import resolve_timezone, today_in

router = APIRouter()

_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{32,64}$")
# Subscribers get past months for context and recurring masters for the future.
FEED_PAST_DAYS = 90
FEED_FUTURE_DAYS = 400


class CalendarFeed(BaseModel):
    url: str | None = None
    webcal_url: str | None = None


def _feed_urls(request: Request, token: str | None) -> CalendarFeed:
    if not token:
        return CalendarFeed()
    base = (settings.PUBLIC_API_URL or str(request.base_url)).rstrip("/")
    url = f"{base}/api/feeds/{token}.ics"
    webcal = re.sub(r"^https?://", "webcal://", url)
    return CalendarFeed(url=url, webcal_url=webcal)


@router.get("/me/calendar-feed", response_model=CalendarFeed)
async def get_calendar_feed(request: Request, user: dict = Depends(get_current_user)) -> CalendarFeed:
    return _feed_urls(request, await data_access.get_feed_token(user["id"]))


@router.post("/me/calendar-feed", response_model=CalendarFeed)
async def create_or_rotate_calendar_feed(request: Request, user: dict = Depends(get_current_user)) -> CalendarFeed:
    """Turn the feed on, or replace its link (subscriptions to the old one stop)."""
    enforce(f"feed-rotate:{user['id']}", 10, HOUR, "Too many link changes; try again later")
    token = secrets.token_urlsafe(32)
    await data_access.set_feed_token(user["id"], user.get("email") or "", token)
    return _feed_urls(request, token)


@router.delete("/me/calendar-feed", status_code=204)
async def delete_calendar_feed(user: dict = Depends(get_current_user)) -> Response:
    await data_access.delete_feed(user["id"])
    return Response(status_code=204)


@router.get("/feeds/{token}.ics", include_in_schema=False)
async def calendar_feed(token: str) -> Response:
    """The subscription itself. No login: the unguessable token is the key."""
    if not _TOKEN_RE.fullmatch(token):
        raise HTTPException(status_code=404, detail="Not Found")
    # Calendar apps poll every few minutes to hours; anything far beyond is abuse.
    if not allow(f"feed:{token}", settings.FEED_REQUESTS_PER_HOUR, HOUR):
        raise HTTPException(status_code=429, detail="Too many requests", headers={"Retry-After": "600"})
    user_id = await data_access.user_for_feed_token(token)
    if not user_id:
        raise HTTPException(status_code=404, detail="Not Found")

    prefs = await data_access.get_preferences(user_id)
    tz = resolve_timezone(prefs.get("timezone"))
    today = today_in(tz)
    events = await data_access.list_events_for_calendar(
        user_id, today - timedelta(days=FEED_PAST_DAYS), today + timedelta(days=FEED_FUTURE_DAYS)
    )
    body = generate_ics(
        [event.model_dump(mode="json") for event in events],
        calendar_name="Timeora",
        tzid=tz,
        refresh_minutes=60,
    )
    return Response(
        content=body,
        media_type="text/calendar; charset=utf-8",
        headers={
            "Content-Disposition": 'inline; filename="timeora.ics"',
            "Cache-Control": "private, max-age=300",
            # The URL is a secret: keep it out of referrers and search engines.
            "Referrer-Policy": "no-referrer",
            "X-Robots-Tag": "noindex, nofollow",
        },
    )
