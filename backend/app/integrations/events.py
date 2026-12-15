from __future__ import annotations

import asyncio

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
