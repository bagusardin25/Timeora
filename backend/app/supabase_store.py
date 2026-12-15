import asyncio
from datetime import date, datetime, time, timedelta

import httpx
from fastapi import HTTPException, status

from app.core import conflicts as conflicts_engine
from app.core.recurrence import occurrences_between
from app.config import settings
from app.http_client import supabase_client
from app.models import (
    AlternativeSlot,
    EventCreate,
    EventResponse,
    EventUpdate,
)
from app.storage_normalization import json_object, string_list

_HEADERS = lambda: {
    "apikey": settings.SUPABASE_SERVICE_ROLE_KEY,
    "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
    "Content-Type": "application/json",
}
REST_TIMEOUT = httpx.Timeout(8.0, connect=3.0)
EVENT_PAGE_SIZE = 500
READ_RETRY_ATTEMPTS = 2
READ_RETRY_BACKOFF_SECONDS = 0.2
_RETRYABLE_READ_STATUSES = {502, 503, 504}
_SAFE_RETRY_METHODS = {"get", "head", "options"}


def is_configured() -> bool:
    return bool(settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY)


def _base() -> str:
    if not is_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database not connected",
        )
    return f"{settings.SUPABASE_URL.rstrip('/')}/rest/v1"


async def _request(method: str, url: str, **kwargs) -> httpx.Response:
    method_name = method.lower()
    attempts = READ_RETRY_ATTEMPTS if method_name in _SAFE_RETRY_METHODS else 1

    for attempt in range(attempts):
        try:
            client = supabase_client()
            resp = await getattr(client, method_name)(url, timeout=REST_TIMEOUT, **kwargs)
        except httpx.TimeoutException as exc:
            if attempt < attempts - 1:
                await asyncio.sleep(READ_RETRY_BACKOFF_SECONDS * (2**attempt))
                continue
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail="Database request timed out",
            ) from exc
        except httpx.RequestError as exc:
            if attempt < attempts - 1:
                await asyncio.sleep(READ_RETRY_BACKOFF_SECONDS * (2**attempt))
                continue
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Database request failed",
            ) from exc

        if (
            method_name in _SAFE_RETRY_METHODS
            and resp.status_code in _RETRYABLE_READ_STATUSES
            and attempt < attempts - 1
        ):
            await asyncio.sleep(READ_RETRY_BACKOFF_SECONDS * (2**attempt))
            continue
        return resp

    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail="Database request failed",
    )


def _parse_time(value) -> time:
    if isinstance(value, time):
        return value
    if isinstance(value, str):
        parts = value.split(":")
        return time(int(parts[0]), int(parts[1]), int(parts[2]) if len(parts) > 2 else 0)
    raise ValueError(f"Invalid time value: {value}")


def _parse_date(value) -> date:
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, str):
        return date.fromisoformat(value[:10])
    raise ValueError(f"Invalid date value: {value}")


def _row_to_event(row: dict) -> EventResponse:
    return EventResponse(
        id=str(row["id"]),
        user_id=str(row["user_id"]),
        title=row["title"],
        date=_parse_date(row["date"]),
        start_time=_parse_time(row["start_time"]),
        duration_minutes=int(row["duration_minutes"]),
        participants=row.get("participants") or "",
        recurrence_rule=row.get("recurrence_rule"),
        category=row.get("category"),
        description=row.get("description") or "",
        location_url=row.get("location_url"),
        priority=row.get("priority") or "normal",
        tags=string_list(row.get("tags")),
        reminder_minutes=row.get("reminder_minutes"),
        external_ids=json_object(row.get("external_ids")),
        recurrence_until=row.get("recurrence_until"),
        recurrence_exdates=list(row.get("recurrence_exdates") or []),
        sync_status=row.get("sync_status") or "not_synced",
        last_synced_at=row.get("last_synced_at"),
    )


def _serialize_event_payload(data: dict) -> dict:
    payload = dict(data)
    if "date" in payload and hasattr(payload["date"], "isoformat"):
        payload["date"] = payload["date"].isoformat()
    if payload.get("recurrence_until") is not None and hasattr(payload["recurrence_until"], "isoformat"):
        payload["recurrence_until"] = payload["recurrence_until"].isoformat()
    if "start_time" in payload and hasattr(payload["start_time"], "isoformat"):
        payload["start_time"] = payload["start_time"].isoformat()
    return payload


def _events_as_dicts(events: list[EventResponse]) -> list[dict]:
    return [event.model_dump(mode="json") for event in events]


def _alternatives_from_engine(
    events: list[EventResponse],
    event_date: date,
    start_time: time,
    duration_minutes: int,
    count: int = 3,
) -> list[AlternativeSlot]:
    raw = conflicts_engine.find_alternatives(
        _events_as_dicts(events),
        event_date,
        start_time,
        duration_minutes,
        count=count,
    )
    slots: list[AlternativeSlot] = []
    for alt in raw:
        hours, minutes = alt["start_time"].split(":", 1)
        slots.append(
            AlternativeSlot(
                start_time=time(int(hours), int(minutes)),
                duration_minutes=alt["duration_minutes"],
                reason=alt.get("reason", ""),
            )
        )
    return slots


async def upsert_user(user_id: str, email: str) -> None:
    url = f"{_base()}/users"
    headers = {**_HEADERS(), "Prefer": "resolution=merge-duplicates"}
    resp = await _request(
        "post",
        url,
        json={"id": user_id, "email": email},
        headers=headers,
    )
    if resp.status_code not in (200, 201):
        print(f"[supabase_store] upsert user failed: {resp.status_code} {resp.text[:200]}")


async def get_preferences(user_id: str) -> dict:
    resp = await _request(
        "get",
        f"{_base()}/user_preferences",
        params={"user_id": f"eq.{user_id}", "select": "timezone,locale,default_duration,work_start,work_end,email_reminders"},
        headers=_HEADERS(),
    )
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Failed to load preferences")
    rows = resp.json()
    if not rows:
        return {}
    row = rows[0]
    prefs = {key: value for key, value in row.items() if value is not None}
    for field in ("work_start", "work_end"):
        if isinstance(prefs.get(field), str):
            prefs[field] = prefs[field][:5]
    return prefs


async def save_preferences(user_id: str, prefs: dict) -> None:
    payload = {"user_id": user_id, **prefs, "updated_at": datetime.utcnow().isoformat() + "Z"}
    headers = {**_HEADERS(), "Prefer": "resolution=merge-duplicates,return=minimal"}
    resp = await _request("post", f"{_base()}/user_preferences", json=payload, headers=headers)
    if resp.status_code not in (200, 201, 204):
        print(f"[supabase_store] save preferences failed: HTTP {resp.status_code} {resp.text[:200]}")
        raise HTTPException(status_code=502, detail="Failed to save preferences")


async def get_feed_token(user_id: str) -> str | None:
    resp = await _request(
        "get", f"{_base()}/calendar_feeds", params={"user_id": f"eq.{user_id}", "select": "token"}, headers=_HEADERS()
    )
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Failed to load calendar feed")
    rows = resp.json()
    return rows[0]["token"] if rows else None


async def set_feed_token(user_id: str, token: str) -> None:
    headers = {**_HEADERS(), "Prefer": "resolution=merge-duplicates,return=minimal"}
    resp = await _request(
        "post",
        f"{_base()}/calendar_feeds",
        json={"user_id": user_id, "token": token, "created_at": datetime.utcnow().isoformat() + "Z"},
        headers=headers,
    )
    if resp.status_code not in (200, 201, 204):
        raise HTTPException(status_code=502, detail="Failed to save calendar feed")


async def delete_feed(user_id: str) -> None:
    resp = await _request(
        "delete", f"{_base()}/calendar_feeds", params={"user_id": f"eq.{user_id}"}, headers=_HEADERS()
    )
    if resp.status_code not in (200, 204):
        raise HTTPException(status_code=502, detail="Failed to delete calendar feed")


async def user_for_feed_token(token: str) -> str | None:
    resp = await _request(
        "get", f"{_base()}/calendar_feeds", params={"token": f"eq.{token}", "select": "user_id"}, headers=_HEADERS()
    )
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Failed to load calendar feed")
    rows = resp.json()
    return str(rows[0]["user_id"]) if rows else None


async def reminder_candidates(start_date: date, end_date: date, limit: int) -> list[dict]:
    lo, hi = start_date.isoformat(), end_date.isoformat()
    params = [
        ("select", "*"),
        ("reminder_minutes", "not.is.null"),
        ("deleted_at", "is.null"),
        (
            "or",
            f"(and(date.gte.{lo},date.lte.{hi}),"
            f"and(recurrence_rule.not.is.null,date.lte.{hi},"
            f"or(recurrence_until.is.null,recurrence_until.gte.{lo})))",
        ),
        ("order", "date.asc,start_time.asc"),
        ("limit", str(limit)),
    ]
    resp = await _request("get", f"{_base()}/events", params=params, headers=_HEADERS())
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Failed to fetch reminder events")
    rows = resp.json()
    if not rows:
        return []
    owner_ids = sorted({str(row["user_id"]) for row in rows})
    id_filter = f"in.({','.join(owner_ids)})"
    users = await _request(
        "get", f"{_base()}/users", params={"id": id_filter, "select": "id,email"}, headers=_HEADERS()
    )
    prefs = await _request(
        "get",
        f"{_base()}/user_preferences",
        params={"user_id": id_filter, "select": "user_id,timezone,locale,email_reminders"},
        headers=_HEADERS(),
    )
    if users.status_code != 200 or prefs.status_code != 200:
        raise HTTPException(status_code=502, detail="Failed to fetch reminder owners")
    emails = {str(u["id"]): u.get("email") for u in users.json()}
    settings_by_user = {str(p["user_id"]): p for p in prefs.json()}
    result = []
    for row in rows:
        owner = str(row["user_id"])
        owner_prefs = settings_by_user.get(owner, {})
        if owner_prefs.get("email_reminders") is False or not emails.get(owner):
            continue
        event = _row_to_event(row).model_dump(mode="json")
        event.update(
            owner_email=emails[owner],
            owner_timezone=owner_prefs.get("timezone"),
            owner_locale=owner_prefs.get("locale"),
        )
        result.append(event)
    return result


async def claim_reminder(event_id: str, user_id: str, occurrence_date: date, fire_at: datetime) -> bool:
    headers = {**_HEADERS(), "Prefer": "resolution=ignore-duplicates,return=representation"}
    resp = await _request(
        "post",
        f"{_base()}/reminder_deliveries",
        json={
            "event_id": event_id,
            "user_id": user_id,
            "occurrence_date": occurrence_date.isoformat(),
            "fire_at": fire_at.isoformat(),
        },
        headers=headers,
    )
    if resp.status_code not in (200, 201):
        raise HTTPException(status_code=502, detail="Failed to record reminder")
    return bool(resp.json())


async def release_reminder(event_id: str, occurrence_date: date, fire_at: datetime) -> None:
    await _request(
        "delete",
        f"{_base()}/reminder_deliveries",
        params={
            "event_id": f"eq.{event_id}",
            "occurrence_date": f"eq.{occurrence_date.isoformat()}",
            "fire_at": f"eq.{fire_at.isoformat()}",
        },
        headers=_HEADERS(),
    )


async def delete_user_data(user_id: str, tables: tuple[str, ...]) -> None:
    for table in (*tables, "users"):
        column = "id" if table == "users" else "user_id"
        resp = await _request(
            "delete",
            f"{_base()}/{table}",
            params={column: f"eq.{user_id}"},
            headers=_HEADERS(),
        )
        if resp.status_code not in (200, 204):
            print(f"[supabase_store] delete {table} failed: HTTP {resp.status_code} {resp.text[:200]}")
            raise HTTPException(status_code=502, detail="Failed to delete account data")


async def _fetch_event_rows(params: list[tuple[str, str]]) -> list[dict]:
    url = f"{_base()}/events"
    rows: list[dict] = []
    offset = 0
    while True:
        page_params = [
            *params,
            ("limit", str(EVENT_PAGE_SIZE)),
            ("offset", str(offset)),
        ]
        resp = await _request("get", url, params=page_params, headers=_HEADERS())
        if resp.status_code != 200:
            raise HTTPException(status_code=502, detail="Failed to fetch events")
        page = resp.json()
        if not isinstance(page, list):
            raise HTTPException(status_code=502, detail="Invalid events response")
        rows.extend(page)
        if len(page) < EVENT_PAGE_SIZE:
            return rows
        offset += EVENT_PAGE_SIZE


async def list_events(user_id: str) -> list[EventResponse]:
    params = [
        ("user_id", f"eq.{user_id}"),
        ("deleted_at", "is.null"),
        ("order", "date.asc,start_time.asc"),
        ("select", "*"),
    ]
    rows = await _fetch_event_rows(params)
    return [_row_to_event(row) for row in rows]


async def list_events_window(
    user_id: str,
    start_date: date,
    end_date: date,
) -> list[EventResponse]:
    params = [
        ("user_id", f"eq.{user_id}"),
        ("deleted_at", "is.null"),
        ("date", f"gte.{start_date.isoformat()}"),
        ("date", f"lte.{end_date.isoformat()}"),
        ("order", "date.asc,start_time.asc"),
        ("select", "*"),
    ]
    rows = await _fetch_event_rows(params)
    return [_row_to_event(row) for row in rows]


async def list_events_for_calendar(
    user_id: str,
    start_date: date,
    end_date: date,
) -> list[EventResponse]:
    """Events in [start, end], plus recurring masters that start on/before end.

    Recurring series must be included even when the series origin is before
    start_date so expand_recurrence can materialize instances in-range.
    """
    start = start_date.isoformat()
    end = end_date.isoformat()
    params = [
        ("user_id", f"eq.{user_id}"),
        ("deleted_at", "is.null"),
        (
            "or",
            f"(and(date.gte.{start},date.lte.{end}),"
            f"and(recurrence_rule.not.is.null,date.lte.{end}))",
        ),
        ("order", "date.asc,start_time.asc"),
        ("select", "*"),
    ]
    rows = await _fetch_event_rows(params)
    return [_row_to_event(row) for row in rows]


async def has_external_event_id(
    user_id: str, provider: str, external_id: str
) -> bool:
    url = f"{_base()}/events"
    params = {
        "user_id": f"eq.{user_id}",
        f"external_ids->>{provider}": f"eq.{external_id}",
        "deleted_at": "is.null",
        "select": "id",
        "limit": "1",
    }
    resp = await _request("get", url, params=params, headers=_HEADERS())
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Failed to check imported event")
    return bool(resp.json())


async def get_event(event_id: str, user_id: str) -> EventResponse:
    url = f"{_base()}/events"
    params = {
        "id": f"eq.{event_id}",
        "user_id": f"eq.{user_id}",
        "deleted_at": "is.null",
        "select": "*",
    }
    resp = await _request("get", url, params=params, headers=_HEADERS())
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Failed to fetch event")
    rows = resp.json()
    if not rows:
        raise HTTPException(status_code=404, detail="Event not found")
    return _row_to_event(rows[0])


async def _events_for_conflict_check(
    user_id: str,
    event_date: date,
) -> list[EventResponse]:
    """Events around event_date with recurring series expanded to occurrences."""
    window_start, window_end = event_date - timedelta(days=1), event_date + timedelta(days=1)
    events = await list_events_for_calendar(user_id, window_start, window_end)
    dicts = occurrences_between(_events_as_dicts(events), window_start, window_end)
    return [EventResponse(**d) for d in dicts]


def _find_conflict_in_events(
    events: list[EventResponse],
    event_date: date,
    start_time: time,
    duration_minutes: int,
    exclude_id: str | None = None,
) -> dict | None:
    hits = conflicts_engine.check_conflicts(
        _events_as_dicts(events),
        event_date,
        start_time,
        duration_minutes,
        exclude_id=exclude_id,
    )
    if hits:
        hit = hits[0]
        return {
            "id": str(hit.get("id")),
            "title": hit.get("title") or "Existing event",
        }
    return None


async def _find_conflict(
    user_id: str,
    event_date: date,
    start_time: time,
    duration_minutes: int,
    exclude_id: str | None = None,
) -> dict | None:
    events = await _events_for_conflict_check(user_id, event_date)
    return _find_conflict_in_events(
        events,
        event_date,
        start_time,
        duration_minutes,
        exclude_id=exclude_id,
    )


async def _generate_alternatives(
    user_id: str,
    event_date: date,
    start_time: time,
    duration_minutes: int,
    count: int = 3,
) -> list[AlternativeSlot]:
    events = await _events_for_conflict_check(user_id, event_date)
    return _alternatives_from_engine(
        events,
        event_date,
        start_time,
        duration_minutes,
        count=count,
    )


async def create_event(user_id: str, body: EventCreate) -> EventResponse:
    events = await _events_for_conflict_check(user_id, body.date)
    conflict = _find_conflict_in_events(
        events, body.date, body.start_time, body.duration_minutes
    )
    if conflict:
        alts = _alternatives_from_engine(
            events,
            body.date,
            body.start_time,
            body.duration_minutes,
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": "Time slot conflicts with existing event",
                "conflicting_event": conflict["title"],
                "alternatives": [a.model_dump(mode="json") for a in alts],
            },
        )

    payload = _serialize_event_payload(
        {
            "user_id": user_id,
            "title": body.title,
            "date": body.date,
            "start_time": body.start_time,
            "duration_minutes": body.duration_minutes,
            "participants": body.participants,
            "recurrence_rule": body.recurrence_rule,
            "category": body.category,
            "description": body.description,
            "location_url": body.location_url,
            "priority": body.priority,
            "tags": body.tags,
            "reminder_minutes": body.reminder_minutes,
            "external_ids": body.external_ids,
            # Only sent when set, so a database without the column still works.
            **({"recurrence_until": body.recurrence_until.isoformat()} if body.recurrence_until else {}),
        }
    )
    url = f"{_base()}/events"
    headers = {**_HEADERS(), "Prefer": "return=representation"}
    resp = await _request("post", url, json=payload, headers=headers)
    if resp.status_code not in (200, 201):
        # PostgREST error bodies describe the schema; keep them in server logs only.
        print(f"[supabase_store] create event failed: HTTP {resp.status_code} {resp.text[:200]}")
        raise HTTPException(status_code=502, detail="Failed to create event")
    rows = resp.json()
    return _row_to_event(rows[0] if isinstance(rows, list) else rows)


async def update_event(
    event_id: str, user_id: str, body: EventUpdate
) -> EventResponse:
    existing = await get_event(event_id, user_id)
    update_data = body.model_dump(exclude_unset=True)
    if not update_data:
        raise HTTPException(status_code=400, detail="No fields to update")

    event_date = body.date if body.date is not None else existing.date
    start_time = body.start_time if body.start_time is not None else existing.start_time
    duration_minutes = (
        body.duration_minutes
        if body.duration_minutes is not None
        else existing.duration_minutes
    )
    events = await _events_for_conflict_check(user_id, event_date)
    conflict = _find_conflict_in_events(
        events,
        event_date,
        start_time,
        duration_minutes,
        exclude_id=event_id,
    )
    if conflict:
        alts = _alternatives_from_engine(
            events,
            event_date,
            start_time,
            duration_minutes,
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": "Time slot conflicts with existing event",
                "conflicting_event": conflict["title"],
                "alternatives": [a.model_dump(mode="json") for a in alts],
            },
        )

    url = f"{_base()}/events"
    params = {"id": f"eq.{event_id}", "user_id": f"eq.{user_id}"}
    headers = {**_HEADERS(), "Prefer": "return=representation"}
    resp = await _request(
        "patch",
        url,
        params=params,
        json=_serialize_event_payload(update_data),
        headers=headers,
    )
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Failed to update event")
    rows = resp.json()
    if not rows:
        raise HTTPException(status_code=404, detail="Event not found")
    return _row_to_event(rows[0])


async def delete_event(event_id: str, user_id: str) -> None:
    """Soft-delete via PATCH deleted_at."""
    url = f"{_base()}/events"
    params = {"id": f"eq.{event_id}", "user_id": f"eq.{user_id}", "deleted_at": "is.null"}
    headers = {**_HEADERS(), "Prefer": "return=representation"}
    resp = await _request(
        "patch",
        url,
        params=params,
        json={"deleted_at": datetime.utcnow().isoformat() + "Z"},
        headers=headers,
    )
    if resp.status_code != 200 or not resp.json():
        raise HTTPException(status_code=404, detail="Event not found")


async def restore_event(event_id: str, user_id: str) -> EventResponse:
    """Restore a soft-deleted event."""
    url = f"{_base()}/events"
    params = {
        "id": f"eq.{event_id}",
        "user_id": f"eq.{user_id}",
        "deleted_at": "not.is.null",
    }
    headers = {**_HEADERS(), "Prefer": "return=representation"}
    resp = await _request(
        "patch",
        url,
        params=params,
        json={"deleted_at": None},
        headers=headers,
    )
    if resp.status_code != 200:
        raise HTTPException(status_code=404, detail="Event not found or not deleted")
    rows = resp.json()
    if not rows:
        raise HTTPException(status_code=404, detail="Event not found or not deleted")
    return _row_to_event(rows[0])


async def check_conflict(
    user_id: str, event_date: date, start_time: time, duration_minutes: int
) -> tuple[bool, str | None, list[AlternativeSlot]]:
    events = await _events_for_conflict_check(user_id, event_date)
    conflict = _find_conflict_in_events(events, event_date, start_time, duration_minutes)
    if not conflict:
        return False, None, []
    alts = _alternatives_from_engine(
        events,
        event_date,
        start_time,
        duration_minutes,
    )
    return True, conflict["title"], alts



async def set_recurrence_exdates(event_id: str, user_id: str, exdates: list[date]) -> EventResponse:
    resp = await _request(
        "patch",
        f"{_base()}/events",
        params={"id": f"eq.{event_id}", "user_id": f"eq.{user_id}", "deleted_at": "is.null"},
        json={"recurrence_exdates": [d.isoformat() for d in exdates]},
        headers={**_HEADERS(), "Prefer": "return=representation"},
    )
    if resp.status_code != 200:
        print(f"[supabase_store] set exdates failed: HTTP {resp.status_code} {resp.text[:200]}")
        raise HTTPException(status_code=502, detail="Failed to update event")
    rows = resp.json()
    if not rows:
        raise HTTPException(status_code=404, detail="Event not found")
    return _row_to_event(rows[0])
