"""P1: server-side email reminders."""

from __future__ import annotations

import unittest
from datetime import UTC, date, datetime
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.config import settings
from app.core import reminders
from app.main import app
from app.models import UserPreferences


def _event(**overrides) -> dict:
    event = {
        "id": "ev-1",
        "user_id": "u1",
        "title": "Design review",
        "date": "2027-01-04",
        "start_time": "09:00:00",
        "duration_minutes": 30,
        "participants": "",
        "recurrence_rule": None,
        "recurrence_exdates": [],
        "reminder_minutes": 15,
        "location_url": None,
        "owner_email": "owner@example.test",
        "owner_timezone": "Asia/Jakarta",
        "owner_locale": "en",
    }
    event.update(overrides)
    return event


# 09:00 in Jakarta (UTC+7) is 02:00 UTC; a 15-minute reminder fires 01:45 UTC.
AT_FIRE = datetime(2027, 1, 4, 1, 45, tzinfo=UTC)


class RunDueRemindersTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        patcher = patch.multiple(
            settings,
            REMINDERS_ENABLED=True,
            INTEGRATION_RESEND_API_KEY="re_test",
            INTEGRATION_RESEND_FROM_EMAIL="Timeora <reminders@example.test>",
        )
        patcher.start()
        self.addCleanup(patcher.stop)

    async def _run(self, events, now, *, claim=True, send=True):
        with (
            patch.object(reminders.data_access, "reminder_candidates", AsyncMock(return_value=events)),
            patch.object(reminders.data_access, "claim_reminder", AsyncMock(return_value=claim)) as claim_mock,
            patch.object(reminders.data_access, "release_reminder", AsyncMock()) as release_mock,
            patch.object(reminders, "send_plain_email", AsyncMock(return_value=send)) as send_mock,
        ):
            counts = await reminders.run_due_reminders(now)
        return counts, claim_mock, release_mock, send_mock

    async def test_sends_at_the_reminder_moment_in_the_owners_timezone(self):
        counts, claim, _, send = await self._run([_event()], AT_FIRE)
        self.assertEqual(counts["sent"], 1)
        claim.assert_awaited_once_with("ev-1", "u1", date(2027, 1, 4), AT_FIRE)
        to, subject, body = send.await_args.args
        self.assertEqual((to, subject), ("owner@example.test", "Reminder: Design review at 09:00"))
        self.assertIn("In 15 minutes", body)

    async def test_not_before_the_moment_and_not_long_after(self):
        early, *_ = await self._run([_event()], datetime(2027, 1, 4, 1, 40, tzinfo=UTC))
        late, *_ = await self._run([_event()], datetime(2027, 1, 4, 2, 5, tzinfo=UTC))
        self.assertEqual((early["due"], late["due"]), (0, 0))

    async def test_each_reminder_is_sent_once(self):
        counts, _, _, send = await self._run([_event()], AT_FIRE, claim=False)
        self.assertEqual(counts["already_sent"], 1)
        send.assert_not_awaited()

    async def test_a_failed_send_is_released_for_retry(self):
        counts, _, release, _ = await self._run([_event()], AT_FIRE, send=False)
        self.assertEqual(counts["failed"], 1)
        release.assert_awaited_once_with("ev-1", date(2027, 1, 4), AT_FIRE)

    async def test_recurring_occurrence_and_indonesian_copy(self):
        series = _event(date="2026-12-28", recurrence_rule="weekly", owner_locale="id",
                        recurrence_exdates=[])
        counts, claim, _, send = await self._run([series], AT_FIRE)
        self.assertEqual(counts["sent"], 1)
        self.assertEqual(claim.await_args.args[2], date(2027, 1, 4))
        self.assertEqual(send.await_args.args[1], "Pengingat: Design review pukul 09.00")

    async def test_skipped_occurrence_gets_no_reminder(self):
        series = _event(date="2026-12-28", recurrence_rule="weekly", recurrence_exdates=["2027-01-04"])
        counts, *_ = await self._run([series], AT_FIRE)
        self.assertEqual(counts["due"], 0)

    async def test_disabled_does_nothing(self):
        with patch.object(settings, "REMINDERS_ENABLED", False):
            counts, *_ = await self._run([_event()], AT_FIRE)
        self.assertEqual(counts["due"], 0)


class CronEndpointTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_hidden_without_a_configured_secret(self):
        with patch.object(settings, "REMINDERS_CRON_SECRET", ""):
            resp = self.client.post("/api/internal/reminders/run", headers={"X-Cron-Secret": ""})
        self.assertEqual(resp.status_code, 404)

    def test_wrong_secret_is_rejected(self):
        with patch.object(settings, "REMINDERS_CRON_SECRET", "s3cret-value"):
            resp = self.client.post("/api/internal/reminders/run", headers={"X-Cron-Secret": "nope"})
        self.assertEqual(resp.status_code, 404)

    def test_right_secret_runs_the_job(self):
        run = AsyncMock(return_value={"due": 0, "sent": 0, "already_sent": 0, "failed": 0})
        with (
            patch.object(settings, "REMINDERS_CRON_SECRET", "s3cret-value"),
            patch("app.routers.internal.run_due_reminders", run),
        ):
            resp = self.client.post("/api/internal/reminders/run", headers={"X-Cron-Secret": "s3cret-value"})
        self.assertEqual(resp.status_code, 200)
        run.assert_awaited_once()


class PreferenceTests(unittest.TestCase):
    def test_email_reminders_is_an_account_preference(self):
        self.assertFalse(UserPreferences(email_reminders=False).email_reminders)
        self.assertIsNone(UserPreferences().email_reminders)


if __name__ == "__main__":
    unittest.main()
