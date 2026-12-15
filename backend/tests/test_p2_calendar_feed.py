"""P2: private calendar subscription feed and richer ICS output."""

from __future__ import annotations

import unittest
from datetime import date, time
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.auth import get_current_user
from app.config import settings
from app.core.ics_export import generate_ics
from app.main import app
from app.models import EventResponse
from app.rate_limit import limiter

TOKEN = "A" * 43


def _series() -> EventResponse:
    return EventResponse(
        id="s1",
        user_id="u1",
        title="Standup",
        date=date(2027, 1, 4),
        start_time=time(9, 0),
        duration_minutes=15,
        participants="",
        recurrence_rule="weekdays",
        recurrence_until=date(2027, 1, 29),
        recurrence_exdates=[date(2027, 1, 6)],
        reminder_minutes=10,
    )


class IcsOutputTests(unittest.TestCase):
    def test_timezone_until_exdate_and_alarm(self):
        body = generate_ics([_series().model_dump(mode="json")], tzid="Asia/Jakarta")
        self.assertIn("X-WR-TIMEZONE:Asia/Jakarta", body)
        self.assertIn("DTSTART;TZID=Asia/Jakarta:20270104T090000", body)
        # 23:59:59 WIB on the last day, in UTC as RFC 5545 requires with TZID.
        self.assertIn("RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20270129T165959Z", body)
        self.assertIn("EXDATE;TZID=Asia/Jakarta:20270106T090000", body)
        self.assertIn("TRIGGER:-PT10M", body)

    def test_unknown_zone_falls_back_to_floating_time(self):
        body = generate_ics([_series().model_dump(mode="json")], tzid="Mars/Olympus")
        self.assertIn("DTSTART:20270104T090000", body)
        self.assertNotIn("TZID", body)


class FeedEndpointTests(unittest.TestCase):
    def setUp(self):
        limiter.reset()
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.clear()

    def _login(self):
        app.dependency_overrides[get_current_user] = lambda: {"id": "u1", "email": "u@example.com"}

    def test_turning_the_feed_on_returns_https_and_webcal_links(self):
        self._login()
        with (
            patch("app.routers.feeds.data_access.set_feed_token", AsyncMock()) as save,
            patch.object(settings, "PUBLIC_API_URL", "https://api.example.test"),
        ):
            resp = self.client.post("/api/me/calendar-feed")
        self.assertEqual(resp.status_code, 200, resp.text)
        token = save.await_args.args[2]
        self.assertGreaterEqual(len(token), 40)
        self.assertEqual(resp.json()["url"], f"https://api.example.test/api/feeds/{token}.ics")
        self.assertEqual(resp.json()["webcal_url"], f"webcal://api.example.test/api/feeds/{token}.ics")

    def test_feed_off_has_no_link(self):
        self._login()
        with patch("app.routers.feeds.data_access.get_feed_token", AsyncMock(return_value=None)):
            resp = self.client.get("/api/me/calendar-feed")
        self.assertEqual(resp.json(), {"url": None, "webcal_url": None})

    def test_subscription_serves_the_owners_calendar_without_login(self):
        with (
            patch("app.routers.feeds.data_access.user_for_feed_token", AsyncMock(return_value="u1")),
            patch("app.routers.feeds.data_access.get_preferences", AsyncMock(return_value={"timezone": "Asia/Jakarta"})),
            patch("app.routers.feeds.data_access.list_events_for_calendar", AsyncMock(return_value=[_series()])) as listed,
        ):
            resp = self.client.get(f"/api/feeds/{TOKEN}.ics")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.headers["content-type"].startswith("text/calendar"))
        self.assertEqual(resp.headers["referrer-policy"], "no-referrer")
        self.assertIn("SUMMARY:Standup", resp.text)
        self.assertEqual(listed.await_args.args[0], "u1")

    def test_unknown_or_malformed_tokens_are_404(self):
        with patch("app.routers.feeds.data_access.user_for_feed_token", AsyncMock(return_value=None)) as lookup:
            unknown = self.client.get(f"/api/feeds/{TOKEN}.ics")
            malformed = self.client.get("/api/feeds/short.ics")
        self.assertEqual((unknown.status_code, malformed.status_code), (404, 404))
        lookup.assert_awaited_once()  # malformed tokens never reach the database

    def test_feed_polling_is_rate_limited(self):
        with (
            patch.object(settings, "FEED_REQUESTS_PER_HOUR", 2),
            patch("app.routers.feeds.data_access.user_for_feed_token", AsyncMock(return_value=None)),
        ):
            codes = [self.client.get(f"/api/feeds/{TOKEN}.ics").status_code for _ in range(3)]
        self.assertEqual(codes, [404, 404, 429])


if __name__ == "__main__":
    unittest.main()
