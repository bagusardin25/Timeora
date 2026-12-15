from __future__ import annotations

import asyncio
from typing import Any

from app.integrations.email import send_event_email
from app.integrations.webhooks import deliver_event_webhooks


async def notify_event_change(
    user_id: str,
    event_type: str,
    event: dict,
    *,
    send_email: bool = True,
) -> None:
    tasks = [deliver_event_webhooks(user_id, event_type, event)]
    if send_email:
        tasks.append(send_event_email(user_id, event_type, event))
    results = await asyncio.gather(*tasks, return_exceptions=True)
    for result in results:
        if isinstance(result, Exception):
            print(f"[integrations] event notification failed: {result}")


# Strong references so fire-and-forget tasks are not garbage-collected mid-flight.
_pending_notifications: set[asyncio.Task[Any]] = set()


def schedule_event_notification(user_id: str, event_type: str, event: dict) -> None:
    """Notify webhooks/email after a mutation outside a route's BackgroundTasks.

    Used by the AI assistant and insight actions so every way of changing a
    calendar triggers the same integrations as the REST endpoints. Same
    durability as BackgroundTasks: in-process, lost if the API restarts.
    """
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    task = loop.create_task(notify_event_change(user_id, event_type, event))
    _pending_notifications.add(task)
    task.add_done_callback(_pending_notifications.discard)
