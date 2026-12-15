import json
from datetime import date, datetime, time, timedelta

from fastapi import HTTPException

from app.core import conflicts as conflicts_engine
from app.core.recurrence import occurrences_between
from app.database import ensure_pool
from app.models import (
    AlternativeSlot,
    EventCreate,
    EventResponse,
    EventUpdate,
)
from app.storage_normalization import json_object, string_list
from app import supabase_store


def _use_supabase_rest() -> bool:
    return supabase_store.is_configured()


def db_available() -> bool:
    if _use_supabase_rest():
        return True
    from app.database import get_pool

    return get_pool() is not None


async def upsert_user(user_id: str, email: str) -> None:
    if _use_supabase_rest():
        await supabase_store.upsert_user(user_id, email)
        return
    pool = await ensure_pool()
    if pool is not None:
        async with pool.acquire() as conn:
            await conn.execute(
                "INSERT INTO users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
                user_id,
                email,
            )
        return


_USER_DATA_TABLES = (
    "sync_logs",
    "webhook_subscriptions",
    "integrations",
    "reminder_deliveries",
    "calendar_feeds",
    "events",
    "user_preferences",
)
_PREFERENCE_FIELDS = ("timezone", "locale", "default_duration", "work_start", "work_end", "email_reminders")


def _preferences_row(row) -> dict:
    prefs = {field: row[field] for field in _PREFERENCE_FIELDS if row[field] is not None}
    for field in ("work_start", "work_end"):
        value = prefs.get(field)
        if value is not None and not isinstance(value, str):
            prefs[field] = value.strftime("%H:%M")
        elif isinstance(value, str):
            prefs[field] = value[:5]
    return prefs


async def get_preferences(user_id: str) -> dict:
    """Stored preferences (only the fields the user has set)."""
    if _use_supabase_rest():
        return await supabase_store.get_preferences(user_id)
    pool = await ensure_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Database not connected")
    row = await pool.fetchrow(
        "SELECT timezone, locale, default_duration, work_start, work_end, email_reminders"
        " FROM user_preferences WHERE user_id = $1",
        user_id,
    )
    return _preferences_row(row) if row else {}


async def save_preferences(user_id: str, email: str, prefs: dict) -> dict:
    """Merge ``prefs`` into the stored row and return the full stored set."""
    await upsert_user(user_id, email)  # the FK needs the mirror row
    merged = {**await get_preferences(user_id), **prefs}
    if _use_supabase_rest():
        await supabase_store.save_preferences(user_id, merged)
        return merged
    pool = await ensure_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Database not connected")
    from datetime import time as _time

    def _t(value):
        return _time.fromisoformat(value) if isinstance(value, str) else value

    await pool.execute(
        """
        INSERT INTO user_preferences
            (user_id, timezone, locale, default_duration, work_start, work_end, email_reminders, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
            timezone = EXCLUDED.timezone,
            locale = EXCLUDED.locale,
            default_duration = EXCLUDED.default_duration,
            work_start = EXCLUDED.work_start,
            work_end = EXCLUDED.work_end,
            email_reminders = EXCLUDED.email_reminders,
            updated_at = NOW()
        """,
        user_id,
        merged.get("timezone"),
        merged.get("locale"),
        merged.get("default_duration"),
        _t(merged.get("work_start")),
        _t(merged.get("work_end")),
        merged.get("email_reminders"),
    )
    return merged


# --- Calendar subscription feed ---------------------------------------------


async def get_feed_token(user_id: str) -> str | None:
    if _use_supabase_rest():
        return await supabase_store.get_feed_token(user_id)
    pool = await ensure_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Database not connected")
    return await pool.fetchval("SELECT token FROM calendar_feeds WHERE user_id = $1", user_id)


async def set_feed_token(user_id: str, email: str, token: str) -> None:
    """Create the account's feed or replace its token (old links stop working)."""
    await upsert_user(user_id, email)
    if _use_supabase_rest():
        await supabase_store.set_feed_token(user_id, token)
        return
    pool = await ensure_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Database not connected")
    await pool.execute(
        """
        INSERT INTO calendar_feeds (user_id, token, created_at) VALUES ($1, $2, NOW())
        ON CONFLICT (user_id) DO UPDATE SET token = EXCLUDED.token, created_at = NOW()
        """,
        user_id,
        token,
    )


async def delete_feed(user_id: str) -> None:
    if _use_supabase_rest():
        await supabase_store.delete_feed(user_id)
        return
    pool = await ensure_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Database not connected")
    await pool.execute("DELETE FROM calendar_feeds WHERE user_id = $1", user_id)


async def user_for_feed_token(token: str) -> str | None:
    if _use_supabase_rest():
        return await supabase_store.user_for_feed_token(token)
    pool = await ensure_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Database not connected")
    user_id = await pool.fetchval("SELECT user_id FROM calendar_feeds WHERE token = $1", token)
    return str(user_id) if user_id else None


# --- Email reminders -------------------------------------------------------


async def reminder_candidates(start_date: date, end_date: date, limit: int) -> list[dict]:
    """Live events with a reminder that may fire between the two dates.

    Each row is the event plus ``owner_email``, ``owner_timezone`` and
    ``owner_locale``; accounts that turned email reminders off are left out.
    Recurring series are included when they can still occur in the window.
    """
    if _use_supabase_rest():
        return await supabase_store.reminder_candidates(start_date, end_date, limit)
    pool = await ensure_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Database not connected")
    rows = await pool.fetch(
        """
        SELECT e.*, u.email AS owner_email, p.timezone AS owner_timezone, p.locale AS owner_locale
        FROM events e
        JOIN users u ON u.id = e.user_id
        LEFT JOIN user_preferences p ON p.user_id = e.user_id
        WHERE e.reminder_minutes IS NOT NULL
          AND e.deleted_at IS NULL
          AND COALESCE(p.email_reminders, TRUE)
          AND (
            (e.date >= $1 AND e.date <= $2)
            OR (
              e.recurrence_rule IS NOT NULL AND e.date <= $2
              AND (e.recurrence_until IS NULL OR e.recurrence_until >= $1)
            )
          )
        ORDER BY e.date, e.start_time
        LIMIT $3
        """,
        start_date,
        end_date,
        limit,
    )
    result = []
    for row in rows:
        event = _row_to_event(row).model_dump(mode="json")
        event.update(
            owner_email=row["owner_email"],
            owner_timezone=row["owner_timezone"],
            owner_locale=row["owner_locale"],
        )
        result.append(event)
    return result


async def claim_reminder(event_id: str, user_id: str, occurrence_date: date, fire_at: datetime) -> bool:
    """Record that this reminder is being sent; False if someone already did."""
    if _use_supabase_rest():
        return await supabase_store.claim_reminder(event_id, user_id, occurrence_date, fire_at)
    pool = await ensure_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Database not connected")
    claimed = await pool.fetchval(
        """
        INSERT INTO reminder_deliveries (event_id, occurrence_date, fire_at, user_id)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT DO NOTHING
        RETURNING event_id
        """,
        event_id,
        occurrence_date,
        fire_at,
        user_id,
    )
    return claimed is not None


async def release_reminder(event_id: str, occurrence_date: date, fire_at: datetime) -> None:
    """Drop a claim whose email failed so the next run can retry it."""
    if _use_supabase_rest():
        await supabase_store.release_reminder(event_id, occurrence_date, fire_at)
        return
    pool = await ensure_pool()
    if pool is None:
        return
    await pool.execute(
        "DELETE FROM reminder_deliveries WHERE event_id = $1 AND occurrence_date = $2 AND fire_at = $3",
        event_id,
        occurrence_date,
        fire_at,
    )


async def delete_user_data(user_id: str) -> None:
    """Hard-delete everything stored for a user (account deletion / erasure).

    Child tables are cleared explicitly instead of relying on ON DELETE
    CASCADE, in case a deployed schema predates those constraints.
    """
    if _use_supabase_rest():
        await supabase_store.delete_user_data(user_id, _USER_DATA_TABLES)
        return
    pool = await ensure_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Database not connected")
    async with pool.acquire() as conn:
        async with conn.transaction():
            for table in _USER_DATA_TABLES:
                await conn.execute(f"DELETE FROM {table} WHERE user_id = $1", user_id)  # noqa: S608 - constant names
            await conn.execute("DELETE FROM users WHERE id = $1", user_id)


def _row_to_event(row) -> EventResponse:
    return EventResponse(
        id=str(row["id"]),
        user_id=str(row["user_id"]),
        title=row["title"],
        date=row["date"],
        start_time=row["start_time"],
        duration_minutes=row["duration_minutes"],
        participants=row.get("participants", ""),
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


async def _events_as_dicts(user_id: str) -> list[dict]:
    events = await list_events(user_id)
    return [e.model_dump(mode="json") for e in events]


def _alternatives_from_engine(
    event_dicts: list[dict],
    event_date,
    start_time: time,
    duration_minutes: int,
) -> list[AlternativeSlot]:
    raw = conflicts_engine.find_alternatives(
        event_dicts, event_date, start_time, duration_minutes
    )
    slots: list[AlternativeSlot] = []
    for alt in raw:
        parts = alt["start_time"].split(":")
        slots.append(
            AlternativeSlot(
                start_time=time(int(parts[0]), int(parts[1])),
                duration_minutes=alt["duration_minutes"],
                reason=alt.get("reason", ""),
            )
        )
    return slots


async def _conflict_detail(
    user_id: str,
    event_date,
    start_time: time,
    duration_minutes: int,
    exclude_id: str | None = None,
) -> tuple[str, list[AlternativeSlot]] | None:
    # Recurring series only exist on their anchor date in storage: expand them
    # around the target day so a weekly standup blocks its slot every week.
    event_dicts = occurrences_between(
        await _events_as_dicts(user_id), event_date - timedelta(days=1), event_date + timedelta(days=1)
    )
    hits = conflicts_engine.check_conflicts(
        event_dicts,
        event_date,
        start_time,
        duration_minutes,
        exclude_id=exclude_id,
    )
    if not hits:
        return None
    title = hits[0].get("title", "Existing event")
    alts = _alternatives_from_engine(
        event_dicts, event_date, start_time, duration_minutes
    )
    return title, alts


async def list_events(user_id: str) -> list[EventResponse]:
    if _use_supabase_rest():
        return await supabase_store.list_events(user_id)
    pool = await ensure_pool()
    if pool is not None:
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                "SELECT * FROM events WHERE user_id = $1 AND (deleted_at IS NULL) ORDER BY date, start_time",
                user_id,
            )
            return [_row_to_event(r) for r in rows]
    return await supabase_store.list_events(user_id)


async def list_events_window(
    user_id: str,
    start_date: date,
    end_date: date,
) -> list[EventResponse]:
    if _use_supabase_rest():
        return await supabase_store.list_events_window(user_id, start_date, end_date)
    pool = await ensure_pool()
    if pool is not None:
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT *
                FROM events
                WHERE user_id = $1
                  AND date >= $2
                  AND date <= $3
                  AND (deleted_at IS NULL)
                ORDER BY date, start_time
                """,
                user_id,
                start_date,
                end_date,
            )
            return [_row_to_event(r) for r in rows]
    return await supabase_store.list_events_window(user_id, start_date, end_date)


async def list_events_for_calendar(
    user_id: str,
    start_date: date,
    end_date: date,
) -> list[EventResponse]:
    """Windowed events plus recurring masters needed for expansion."""
    if _use_supabase_rest():
        return await supabase_store.list_events_for_calendar(
            user_id, start_date, end_date
        )
    pool = await ensure_pool()
    if pool is not None:
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT *
                FROM events
                WHERE user_id = $1
                  AND (deleted_at IS NULL)
                  AND (
                    (date >= $2 AND date <= $3)
                    OR (recurrence_rule IS NOT NULL AND date <= $3)
                  )
                ORDER BY date, start_time
                """,
                user_id,
                start_date,
                end_date,
            )
            return [_row_to_event(r) for r in rows]
    return await supabase_store.list_events_for_calendar(
        user_id, start_date, end_date
    )


async def has_external_event_id(
    user_id: str, provider: str, external_id: str
) -> bool:
    if _use_supabase_rest():
        return await supabase_store.has_external_event_id(
            user_id, provider, external_id
        )
    pool = await ensure_pool()
    if pool is not None:
        async with pool.acquire() as conn:
            value = await conn.fetchval(
                """
                SELECT EXISTS (
                    SELECT 1
                    FROM events
                    WHERE user_id = $1
                      AND external_ids ->> $2 = $3
                      AND deleted_at IS NULL
                )
                """,
                user_id,
                provider,
                external_id,
            )
        return bool(value)
    return await supabase_store.has_external_event_id(
        user_id, provider, external_id
    )


async def get_event(event_id: str, user_id: str) -> EventResponse:
    if _use_supabase_rest():
        return await supabase_store.get_event(event_id, user_id)
    pool = await ensure_pool()
    if pool is not None:
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT * FROM events WHERE id = $1 AND user_id = $2 AND (deleted_at IS NULL)",
                event_id,
                user_id,
            )
            if not row:
                from fastapi import HTTPException

                raise HTTPException(status_code=404, detail="Event not found")
            return _row_to_event(row)
    return await supabase_store.get_event(event_id, user_id)


async def create_event(user_id: str, body: EventCreate) -> EventResponse:
    if _use_supabase_rest():
        return await supabase_store.create_event(user_id, body)
    detail = await _conflict_detail(
        user_id, body.date, body.start_time, body.duration_minutes
    )
    if detail:
        title, alts = detail
        from fastapi import HTTPException, status

        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": "Time slot conflicts with existing event",
                "conflicting_event": title,
                "alternatives": [a.model_dump(mode="json") for a in alts],
            },
        )

    pool = await ensure_pool()
    if pool is not None:
        async with pool.acquire() as conn:
            extra_columns, extra_values = "", []
            if body.recurrence_until is not None:
                extra_columns, extra_values = ", recurrence_until", [body.recurrence_until]
            placeholders = ", ".join(f"${i}" for i in range(1, 15 + len(extra_values)))
            row = await conn.fetchrow(
                f"""
                INSERT INTO events (
                    user_id, title, date, start_time, duration_minutes,
                    participants, recurrence_rule, category, description,
                    location_url, priority, tags, reminder_minutes, external_ids{extra_columns}
                )
                VALUES ({placeholders})
                RETURNING *
                """,  # noqa: S608 - column names are constants
                user_id,
                body.title,
                body.date,
                body.start_time,
                body.duration_minutes,
                body.participants,
                body.recurrence_rule,
                body.category,
                body.description,
                body.location_url,
                body.priority,
                body.tags,
                body.reminder_minutes,
                json.dumps(body.external_ids),
                *extra_values,
            )
            return _row_to_event(row)
    return await supabase_store.create_event(user_id, body)


async def update_event(
    event_id: str, user_id: str, body: EventUpdate
) -> EventResponse:
    if _use_supabase_rest():
        return await supabase_store.update_event(event_id, user_id, body)
    existing = await get_event(event_id, user_id)
    update_data = body.model_dump(exclude_unset=True)
    if not update_data:
        from fastapi import HTTPException

        raise HTTPException(status_code=400, detail="No fields to update")

    event_date = body.date if body.date is not None else existing.date
    start_time = (
        body.start_time if body.start_time is not None else existing.start_time
    )
    duration_minutes = (
        body.duration_minutes
        if body.duration_minutes is not None
        else existing.duration_minutes
    )
    detail = await _conflict_detail(
        user_id,
        event_date,
        start_time,
        duration_minutes,
        exclude_id=event_id,
    )
    if detail:
        title, alts = detail
        from fastapi import HTTPException, status

        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": "Time slot conflicts with existing event",
                "conflicting_event": title,
                "alternatives": [a.model_dump(mode="json") for a in alts],
            },
        )

    pool = await ensure_pool()
    if pool is not None:
        async with pool.acquire() as conn:
            set_clauses = []
            values = []
            idx = 1
            for key, val in update_data.items():
                set_clauses.append(f"{key} = ${idx}")
                values.append(val)
                idx += 1
            set_clauses.append("updated_at = NOW()")
            values.extend([event_id, user_id])
            row = await conn.fetchrow(
                f"UPDATE events SET {', '.join(set_clauses)} WHERE id = ${idx} AND user_id = ${idx+1} RETURNING *",
                *values,
            )
            return _row_to_event(row)
    return await supabase_store.update_event(event_id, user_id, body)


async def delete_event(event_id: str, user_id: str) -> None:
    """Soft-delete: sets deleted_at instead of removing the row."""
    if _use_supabase_rest():
        await supabase_store.delete_event(event_id, user_id)
        return
    pool = await ensure_pool()
    if pool is not None:
        async with pool.acquire() as conn:
            result = await conn.execute(
                "UPDATE events SET deleted_at = NOW() WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL",
                event_id,
                user_id,
            )
            if "0" in result:
                from fastapi import HTTPException

                raise HTTPException(status_code=404, detail="Event not found")
        return
    await supabase_store.delete_event(event_id, user_id)


async def restore_event(event_id: str, user_id: str) -> EventResponse:
    """Restore a soft-deleted event by clearing deleted_at."""
    if _use_supabase_rest():
        return await supabase_store.restore_event(event_id, user_id)
    pool = await ensure_pool()
    if pool is not None:
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                "UPDATE events SET deleted_at = NULL WHERE id = $1 AND user_id = $2 AND deleted_at IS NOT NULL RETURNING *",
                event_id,
                user_id,
            )
            if not row:
                from fastapi import HTTPException

                raise HTTPException(status_code=404, detail="Event not found or not deleted")
            return _row_to_event(row)
    return await supabase_store.restore_event(event_id, user_id)


async def check_conflict(
    user_id: str, event_date: date, start_time: time, duration_minutes: int
):
    if _use_supabase_rest():
        return await supabase_store.check_conflict(
            user_id, event_date, start_time, duration_minutes
        )
    detail = await _conflict_detail(
        user_id, event_date, start_time, duration_minutes
    )
    if not detail:
        return False, None, []
    title, alts = detail
    return True, title, alts



async def set_recurrence_exdates(event_id: str, user_id: str, exdates: list[date]) -> EventResponse:
    """Replace the skipped-occurrence dates of a recurring series."""
    ordered = sorted(set(exdates))
    if _use_supabase_rest():
        return await supabase_store.set_recurrence_exdates(event_id, user_id, ordered)
    pool = await ensure_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Database not connected")
    row = await pool.fetchrow(
        "UPDATE events SET recurrence_exdates = $1::date[], updated_at = NOW() "
        "WHERE id = $2 AND user_id = $3 AND deleted_at IS NULL RETURNING *",
        ordered,
        event_id,
        user_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return _row_to_event(row)


async def list_occurrences(user_id: str, start: date, end: date) -> list[dict]:
    """Events between start and end with recurring series expanded.

    Occurrences carry ``<series>_<date>`` ids and a ``series_id`` so callers
    (the assistant) can act on one occurrence instead of the whole series.
    """
    events = await list_events_for_calendar(user_id, start, end)
    return occurrences_between(
        [e.model_dump(mode="json") for e in events], start, end, instance_ids=True
    )
