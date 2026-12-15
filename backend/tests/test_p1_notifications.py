"""P1: every mutation path notifies webhooks/email, not just the REST routes."""

from __future__ import annotations

import asyncio
import unittest
from datetime import date, time
from unittest.mock import AsyncMock, Mock, patch

from app.core import assistant_tools
from app.integrations import events as notify_module
from app.models import AssistantRequest, EventResponse


def _event(event_id: str = "ev-1") -> EventResponse:
    return EventResponse(
        id=event_id,
        user_id="u1",
        title="Standup",
        date=date(2027, 1, 4),
        start_time=time(9, 0),
        duration_minutes=15,
        participants="",
    )


class AssistantMutationNotificationTests(unittest.IsolatedAsyncioTestCase):
    async def _run(self, body: AssistantRequest, **data_access_mocks):
        scheduled = Mock()
        with (
            patch.object(assistant_tools, "schedule_event_notification", scheduled),
            patch.multiple(assistant_tools.data_access, **data_access_mocks),
        ):
            kind, _ = await assistant_tools.execute_calendar_tool("u1", body)
        return kind, scheduled

    async def test_create_notifies(self):
        kind, scheduled = await self._run(
            AssistantRequest(
                confirm=True,
                action="create",
                event_data={"title": "Standup", "date": "2027-01-04", "start_time": "09:00", "duration_minutes": 15},
            ),
            create_event=AsyncMock(return_value=_event()),
        )
        self.assertEqual(kind, "create")
        self.assertEqual(scheduled.call_args.args[:2], ("u1", "event.created"))

    async def test_cancel_notifies_with_the_deleted_event(self):
        kind, scheduled = await self._run(
            AssistantRequest(confirm=True, action="cancel", event_id="ev-1"),
            get_event=AsyncMock(return_value=_event()),
            delete_event=AsyncMock(),
        )
        self.assertEqual(kind, "cancel")
        user_id, event_type, payload = scheduled.call_args.args
        self.assertEqual((user_id, event_type, payload["title"]), ("u1", "event.deleted", "Standup"))

    async def test_reschedule_and_update_notify(self):
        for body in (
            AssistantRequest(confirm=True, action="reschedule", event_id="ev-1", new_date="2027-01-05", new_time="10:00"),
            AssistantRequest(confirm=True, action="update", event_id="ev-1", event_data={"title": "Daily sync"}),
        ):
            _, scheduled = await self._run(body, update_event=AsyncMock(return_value=_event()))
            self.assertEqual(scheduled.call_args.args[1], "event.updated")


class ScheduleHelperTests(unittest.IsolatedAsyncioTestCase):
    async def test_schedule_runs_notify_in_the_background(self):
        notify = AsyncMock()
        with patch.object(notify_module, "notify_event_change", notify):
            notify_module.schedule_event_notification("u1", "event.updated", {"id": "x"})
            await asyncio.sleep(0)
            await asyncio.gather(*list(notify_module._pending_notifications))
        notify.assert_awaited_once_with("u1", "event.updated", {"id": "x"})

    def test_schedule_without_a_loop_is_a_no_op(self):
        notify_module.schedule_event_notification("u1", "event.updated", {"id": "x"})


if __name__ == "__main__":
    unittest.main()
