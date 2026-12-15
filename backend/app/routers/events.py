from __future__ import annotations

from datetime import date as DateType, datetime, time, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response, status

from app.auth import get_current_user
from app import data_access
from app.core.recurrence import expand_recurrence
from app.event_ids import base_event_id
from app.integrations.events import notify_event_change
from app.config import settings
from app.models import (
    ConflictCheckRequest,
    ConflictCheckResponse,
    EventCreate,
    EventResponse,
    EventUpdate,
)
from app.rate_limit import MINUTE, enforce
from app.user_time import today_in, user_timezone

router = APIRouter()
MAX_EVENT_LOOKBACK_DAYS = 1
# Keeps date arithmetic (lookback, +1 day boundaries) far from date.min/max.
MIN_QUERY_DATE = DateType(1900, 1, 1)
MAX_QUERY_DATE = DateType(2200, 12, 31)
EVENT_WRITES_PER_MINUTE = 120


def _parse_query_date(value: str | None, field_name: str) -> DateType | None:
    if value is None:
        return None
    try:
        parsed = DateType.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{field_name} must be a valid YYYY-MM-DD date",
        ) from exc
    if not MIN_QUERY_DATE <= parsed <= MAX_QUERY_DATE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{field_name} must be between {MIN_QUERY_DATE} and {MAX_QUERY_DATE}",
        )
    return parsed


def _limit_writes(user_id: str) -> None:
    enforce(f"events:write:{user_id}", EVENT_WRITES_PER_MINUTE, MINUTE, "Too many calendar changes")


def _event_overlaps_range(
    event: EventResponse,
    range_start: DateType | None,
    range_end: DateType | None,
) -> bool:
    event_start = datetime.combine(event.date, event.start_time)
    event_end = event_start + timedelta(minutes=event.duration_minutes)

    if range_start is not None:
        start_boundary = datetime.combine(range_start, time.min)
        if event_end <= start_boundary:
            return False

    if range_end is not None:
        end_boundary = datetime.combine(range_end + timedelta(days=1), time.min)
        if event_start >= end_boundary:
            return False

    return True


def _expand_events(
    events: list[EventResponse],
    range_start: DateType,
    range_end: DateType,
) -> list[EventResponse]:
    """Expand recurring events into concrete instances within the date range."""
    expanded: list[EventResponse] = []
    expansion_start = range_start - timedelta(days=MAX_EVENT_LOOKBACK_DAYS)
    for event in events:
        if not event.recurrence_rule:
            if _event_overlaps_range(event, range_start, range_end):
                expanded.append(event)
            continue

        event_dict = event.model_dump(mode="json")
        instances = expand_recurrence(event_dict, expansion_start, range_end)
        for inst in instances:
            inst_date = DateType.fromisoformat(inst["date"])
            inst_id = f"{event.id}_{inst_date.isoformat()}"
            instance = EventResponse(
                id=inst_id,
                user_id=event.user_id,
                title=event.title,
                date=inst_date,
                start_time=event.start_time,
                duration_minutes=event.duration_minutes,
                participants=event.participants,
                recurrence_rule=event.recurrence_rule,
                category=event.category,
                description=event.description,
                location_url=event.location_url,
                priority=event.priority,
                tags=event.tags,
                reminder_minutes=event.reminder_minutes,
                external_ids=event.external_ids,
                sync_status=event.sync_status,
                last_synced_at=event.last_synced_at,
            )
            if _event_overlaps_range(instance, range_start, range_end):
                expanded.append(instance)
    expanded.sort(key=lambda e: (e.date, e.start_time))
    return expanded


@router.get("", response_model=list[EventResponse])
async def list_events(
    from_date: str | None = Query(None, alias="from", description="Filter from date (YYYY-MM-DD)"),
    to_date: str | None = Query(None, alias="to", description="Filter to date (YYYY-MM-DD)"),
    q: str | None = Query(None, description="Search query for title"),
    expand: bool = Query(False, description="Expand recurring events into instances"),
    user: dict = Depends(get_current_user),
):
    fd = _parse_query_date(from_date, "from")
    td = _parse_query_date(to_date, "to")
    if fd and td and fd > td:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="from must be on or before to",
        )
    # Expansion materialises one object per occurrence: an unbounded range
    # turned a single daily event into millions of instances (CPU + memory DoS).
    if expand and fd and td and (td - fd).days > settings.MAX_EXPAND_RANGE_DAYS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"expand=true supports at most {settings.MAX_EXPAND_RANGE_DAYS} days per request",
        )

    # Prefer a date-bounded DB query so dashboard loads do not pull full history.
    # Look back one day so overnight events that end after midnight are included.
    if fd is not None and td is not None:
        lookback_start = fd - timedelta(days=MAX_EVENT_LOOKBACK_DAYS)
        if expand:
            events = await data_access.list_events_for_calendar(
                user["id"], lookback_start, td
            )
        else:
            events = await data_access.list_events_window(
                user["id"], lookback_start, td
            )
    else:
        events = await data_access.list_events(user["id"])

    if q:
        q_lower = q.lower()
        events = [e for e in events if q_lower in e.title.lower()]

    if expand and fd and td:
        return _expand_events(events, fd, td)

    if fd or td:
        events = [e for e in events if _event_overlaps_range(e, fd, td)]

    return events


@router.post("", response_model=EventResponse, status_code=status.HTTP_201_CREATED)
async def create_event(
    body: EventCreate,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
):
    _limit_writes(user["id"])
    event = await data_access.create_event(user["id"], body)
    background_tasks.add_task(
        notify_event_change,
        user["id"],
        "event.created",
        event.model_dump(mode="json"),
    )
    return event


SEARCH_FIELDS = ("title", "description", "participants", "location_url", "category")


def _search_text(event: EventResponse) -> str:
    parts = [str(getattr(event, field, "") or "") for field in SEARCH_FIELDS]
    parts.extend(event.tags or [])
    return " ".join(parts).casefold()


@router.get("/search", response_model=list[EventResponse])
async def search_events(
    q: str = Query(..., min_length=2, max_length=100, description="Words to find"),
    limit: int = Query(20, ge=1, le=50),
    user: dict = Depends(get_current_user),
    tz: str = Depends(user_timezone),
):
    """Find events by title, notes, people, link, category or tag.

    Every word must match (in any field). Upcoming events come first,
    soonest first, then past ones, most recent first.
    """
    enforce(f"search:{user['id']}", 60, MINUTE, "Too many searches; slow down a little")
    words = [w for w in q.casefold().split() if w]
    events = await data_access.list_events(user["id"])
    matches = [e for e in events if all(w in _search_text(e) for w in words)]
    today = today_in(tz)
    upcoming = sorted((e for e in matches if e.date >= today), key=lambda e: (e.date, e.start_time))
    past = sorted((e for e in matches if e.date < today), key=lambda e: (e.date, e.start_time), reverse=True)
    return (upcoming + past)[:limit]


@router.get("/{event_id}", response_model=EventResponse)
async def get_event(event_id: str, user: dict = Depends(get_current_user)):
    return await data_access.get_event(event_id, user["id"])


@router.put("/{event_id}", response_model=EventResponse)
async def update_event(
    event_id: str,
    body: EventUpdate,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
):
    _limit_writes(user["id"])
    event = await data_access.update_event(event_id, user["id"], body)
    background_tasks.add_task(
        notify_event_change,
        user["id"],
        "event.updated",
        event.model_dump(mode="json"),
    )
    return event


@router.delete("/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_event(
    event_id: str,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
):
    """Soft-delete an event (sets deleted_at)."""
    event = await data_access.get_event(event_id, user["id"])
    _limit_writes(user["id"])
    await data_access.delete_event(event_id, user["id"])
    background_tasks.add_task(
        notify_event_change,
        user["id"],
        "event.deleted",
        event.model_dump(mode="json"),
    )


@router.post("/{event_id}/restore", response_model=EventResponse)
async def restore_event(
    event_id: str,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
):
    """Restore a soft-deleted event."""
    _limit_writes(user["id"])
    event = await data_access.restore_event(event_id, user["id"])
    background_tasks.add_task(
        notify_event_change,
        user["id"],
        "event.restored",
        event.model_dump(mode="json"),
    )
    return event


@router.post("/check-conflict", response_model=ConflictCheckResponse)
async def check_conflict(
    body: ConflictCheckRequest, user: dict = Depends(get_current_user)
):
    if not data_access.db_available():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database not connected",
        )
    conflict, title, alts = await data_access.check_conflict(
        user["id"], body.date, body.start_time, body.duration_minutes
    )
    if conflict:
        return ConflictCheckResponse(
            conflict=True,
            conflicting_event_title=title,
            alternatives=alts,
        )
    return ConflictCheckResponse(conflict=False)



def _occurrence_date(value: str) -> DateType:
    try:
        return DateType.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="occurrence date must be YYYY-MM-DD") from exc


async def _series_with_occurrence(event_id: str, user_id: str, day: DateType) -> EventResponse:
    series = await data_access.get_event(base_event_id(event_id), user_id)
    if not series.recurrence_rule:
        raise HTTPException(status_code=400, detail="Event is not recurring")
    if not expand_recurrence(series.model_dump(mode="json"), day, day):
        raise HTTPException(status_code=404, detail="No occurrence on that date")
    return series


@router.delete("/{event_id}/occurrences/{occurrence_date}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_occurrence(
    event_id: str,
    occurrence_date: str,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
):
    """Skip one occurrence of a recurring series; the rest of the series stays."""
    _limit_writes(user["id"])
    day = _occurrence_date(occurrence_date)
    series = await _series_with_occurrence(event_id, user["id"], day)
    updated = await data_access.set_recurrence_exdates(
        series.id, user["id"], [*series.recurrence_exdates, day]
    )
    background_tasks.add_task(notify_event_change, user["id"], "event.updated", updated.model_dump(mode="json"))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/{event_id}/occurrences/{occurrence_date}", response_model=EventResponse)
async def update_occurrence(
    event_id: str,
    occurrence_date: str,
    body: EventUpdate,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
):
    """Change one occurrence: it becomes a standalone event, skipped in the series."""
    _limit_writes(user["id"])
    day = _occurrence_date(occurrence_date)
    series = await _series_with_occurrence(event_id, user["id"], day)
    changes = body.model_dump(exclude_unset=True)
    standalone = EventCreate(
        title=changes.get("title") or series.title,
        date=changes.get("date") or day,
        start_time=changes.get("start_time") or series.start_time,
        duration_minutes=changes.get("duration_minutes") or series.duration_minutes,
        participants=changes.get("participants", series.participants) or "",
        category=changes.get("category", series.category),
        description=changes.get("description", series.description) or "",
        location_url=changes.get("location_url", series.location_url),
        priority=changes.get("priority") or series.priority,
        tags=changes.get("tags", series.tags) or [],
        reminder_minutes=changes.get("reminder_minutes", series.reminder_minutes),
    )
    previous = list(series.recurrence_exdates)
    # Skip the occurrence first so it cannot conflict with its own replacement.
    updated_series = await data_access.set_recurrence_exdates(series.id, user["id"], [*previous, day])
    try:
        created = await data_access.create_event(user["id"], standalone)
    except Exception:
        await data_access.set_recurrence_exdates(series.id, user["id"], previous)
        raise
    background_tasks.add_task(notify_event_change, user["id"], "event.updated", updated_series.model_dump(mode="json"))
    background_tasks.add_task(notify_event_change, user["id"], "event.created", created.model_dump(mode="json"))
    return created
