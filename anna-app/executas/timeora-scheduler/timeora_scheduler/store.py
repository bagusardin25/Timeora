"""Event persistence through Anna's ``storage/*`` reverse RPCs.

One JSON value per calendar day (``events/day/YYYY-MM-DD`` -> list of
events), so checking a new event for conflicts costs a single read.
``scope="tool"`` is the Executa's private per-user bucket, which every
installed Executa may use without extra manifest declarations.
"""

from __future__ import annotations

from typing import Any, Callable

from .rpc import InvokeContext, ReverseRpcError, ToolError, log

SCOPE = "tool"
KEY_PREFIX = "events/day/"
MAX_EVENTS_PER_DAY = 100
WRITE_ATTEMPTS = 3

DayUpdate = Callable[[list[dict[str, Any]]], list[dict[str, Any]]]


def day_key(day: str) -> str:
    return f"{KEY_PREFIX}{day}"


def _call(ctx: InvokeContext, method: str, params: dict[str, Any]) -> Any:
    try:
        return ctx.call(method, params)
    except ReverseRpcError as exc:
        # Expected operational failure (quota, upstream outage): tell the user, don't crash.
        raise ToolError(f"Calendar storage is unavailable right now ({exc.method}: {exc.message})") from exc


def _read(ctx: InvokeContext, day: str) -> tuple[list[dict[str, Any]], str | None]:
    result = _call(ctx, "storage/get", {"scope": SCOPE, "key": day_key(day)}) or {}
    if not result.get("exists"):
        return [], None
    value = result.get("value")
    events = [ev for ev in value if isinstance(ev, dict)] if isinstance(value, list) else []
    return events, result.get("etag")


def get_day(ctx: InvokeContext, day: str) -> list[dict[str, Any]]:
    return _read(ctx, day)[0]


def update_day(ctx: InvokeContext, day: str, update: DayUpdate) -> list[dict[str, Any]]:
    """Read-modify-write one day with optimistic concurrency (``if_match`` on the etag).

    ``update`` receives the current events and returns the new list (or raises
    ``ToolError``). Two saves racing on the same day would otherwise silently
    drop one of the events.
    """
    for attempt in range(1, WRITE_ATTEMPTS + 1):
        events, etag = _read(ctx, day)
        new_events = update(list(events))
        if len(new_events) > MAX_EVENTS_PER_DAY:
            raise ToolError(f"A day can hold at most {MAX_EVENTS_PER_DAY} events")
        ordered = sorted(new_events, key=lambda ev: (str(ev.get("start_time")), str(ev.get("title"))))
        params: dict[str, Any] = {"scope": SCOPE, "key": day_key(day), "value": ordered}
        if etag:
            params["if_match"] = etag
        try:
            ctx.call("storage/set", params)
            return ordered
        except ReverseRpcError as exc:
            if not etag or attempt == WRITE_ATTEMPTS:
                raise ToolError(
                    f"Calendar storage is unavailable right now ({exc.method}: {exc.message})"
                ) from exc
            log(f"[store] write to {day} lost a race (attempt {attempt}), retrying")
    raise ToolError("Calendar storage is busy, please try again")
