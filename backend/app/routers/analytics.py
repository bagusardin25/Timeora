"""
Weekly analytics endpoint and actionable insight apply routes.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.auth import get_current_user
from app import data_access
from app.core.analytics import plan_block_focus_time, plan_spread_load, weekly_summary
from app.core.availability import availability_heatmap
from app.core.recurrence import occurrences_between
from app.integrations.events import schedule_event_notification
from app.user_time import default_timezone, today_in, user_timezone
from app.models import (
    AvailabilityHeatmap,
    EventCreate,
    EventUpdate,
    InsightActionResponse,
    WeeklyInsight,
)

router = APIRouter()


def _week_occurrences(events, reference: date) -> list[dict]:
    """Stored events plus recurring occurrences around the reference week."""
    dicts = _events_as_dicts(events)
    monday = reference - timedelta(days=reference.weekday())
    return occurrences_between(dicts, monday - timedelta(days=7), monday + timedelta(days=14))


def _events_as_dicts(events) -> list[dict]:
    event_dicts = []
    for ev in events:
        if hasattr(ev, "model_dump"):
            event_dicts.append(ev.model_dump(mode="json"))
        else:
            event_dicts.append(ev)
    return event_dicts


async def _working_hours(user_id: str) -> list[int] | None:
    """Hours of the user's working day for the heatmap; None = API default."""
    try:
        prefs = await data_access.get_preferences(user_id)
    except Exception:  # noqa: BLE001 - preferences are optional; never fail the heatmap
        return None
    start, end = prefs.get("work_start"), prefs.get("work_end")
    if not start or not end:
        return None
    start_hour = int(start[:2])
    end_hour = int(end[:2]) + (1 if end[3:5] != "00" else 0)
    hours = list(range(start_hour, min(end_hour, 24)))
    return hours or None


def _reference_date(ref_date: str | None, tz: str | None = None) -> date:
    if ref_date:
        try:
            return date.fromisoformat(ref_date)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="date must be a valid YYYY-MM-DD date",
            ) from exc
    return today_in(tz or default_timezone())


@router.get("/analytics/week", response_model=WeeklyInsight)
async def get_weekly_insights(
    ref_date: str | None = Query(None, alias="date", description="YYYY-MM-DD reference date; defaults to today"),
    user: dict = Depends(get_current_user),
    tz: str = Depends(user_timezone),
):
    """Return weekly analytics for the authenticated user."""
    reference = _reference_date(ref_date, tz)
    all_events = await data_access.list_events(user["id"])
    result = weekly_summary(_week_occurrences(all_events, reference), reference_date=reference)
    return WeeklyInsight(**result)


@router.get("/analytics/availability", response_model=AvailabilityHeatmap)
async def get_availability_heatmap(
    ref_date: str | None = Query(None, alias="date", description="YYYY-MM-DD reference date; defaults to today"),
    user: dict = Depends(get_current_user),
    tz: str = Depends(user_timezone),
):
    """Return a weekly hour-by-day availability heatmap."""
    reference = _reference_date(ref_date, tz)
    all_events = await data_access.list_events(user["id"])
    result = availability_heatmap(
        _week_occurrences(all_events, reference),
        reference_date=reference,
        hours=await _working_hours(user["id"]),
    )
    return AvailabilityHeatmap(**result)


@router.post("/analytics/actions/block-focus", response_model=InsightActionResponse)
async def apply_block_focus(
    ref_date: str | None = Query(None, alias="date"),
    user: dict = Depends(get_current_user),
    tz: str = Depends(user_timezone),
):
    """Create a 2-hour focus block on the lightest weekday."""
    reference = _reference_date(ref_date, tz)
    all_events = await data_access.list_events(user["id"])
    event_dicts = _week_occurrences(all_events, reference)

    plan = plan_block_focus_time(event_dicts, reference_date=reference)
    created = await data_access.create_event(
        user["id"],
        EventCreate(
            title=plan["title"],
            date=plan["date"],
            start_time=plan["start_time"],
            duration_minutes=plan["duration_minutes"],
            participants="",
        ),
    )
    schedule_event_notification(user["id"], "event.created", created.model_dump(mode="json"))
    return InsightActionResponse(
        action_type="block_focus_time",
        message=f"Focus block added on {plan['day']} at {plan['start_time'].strftime('%H:%M')}.",
        event=created,
    )


@router.post("/analytics/actions/spread-load", response_model=InsightActionResponse)
async def apply_spread_load(
    ref_date: str | None = Query(None, alias="date"),
    user: dict = Depends(get_current_user),
    tz: str = Depends(user_timezone),
):
    """Move the shortest event from the heaviest weekday to the lightest."""
    reference = _reference_date(ref_date, tz)
    all_events = await data_access.list_events(user["id"])
    event_dicts = _week_occurrences(all_events, reference)

    plan = plan_spread_load(event_dicts, reference_date=reference)
    updated = await data_access.update_event(
        plan["event_id"],
        user["id"],
        EventUpdate(date=plan["date"], start_time=plan["start_time"]),
    )
    schedule_event_notification(user["id"], "event.updated", updated.model_dump(mode="json"))
    return InsightActionResponse(
        action_type="spread_load",
        message=(
            f"Moved \"{plan['title']}\" from {plan['from_day']} to "
            f"{plan['to_day']} at {plan['start_time'].strftime('%H:%M')}."
        ),
        event=updated,
    )
