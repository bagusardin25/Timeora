"""P2: event search."""

from __future__ import annotations

import unittest
from datetime import date, time, timedelta
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.auth import get_current_user
from app.main import app
from app.models import EventResponse
from app.rate_limit import limiter
from app.user_time import today_in


def _event(event_id: str, title: str, days: int, **extra) -> EventResponse:
    return EventResponse(
        id=event_id,
        user_id="u1",
        title=title,
        date=today_in("Asia/Jakarta") + timedelta(days=days),
        start_time=time(9, 0),
        duration_minutes=30,
        participants=extra.pop("participants", ""),
        **extra,
    )


EVENTS = [
    _event("past-old", "Budget review", -30),
    _event("past-new", "Budget sync", -2, description="Q1 numbers"),
    _event("soon", "Lunch", 1, participants="rina@example.com"),
    _event("later", "Budget planning", 10, tags=["finance"]),
    _event("other", "Gym", 3),
]


class SearchTests(unittest.TestCase):
    def setUp(self):
        limiter.reset()
        self.client = TestClient(app)
        app.dependency_overrides[get_current_user] = lambda: {"id": "u1", "email": "u@example.com"}
        patcher = patch("app.routers.events.data_access.list_events", AsyncMock(return_value=EVENTS))
        patcher.start()
        self.addCleanup(patcher.stop)

    def tearDown(self):
        app.dependency_overrides.clear()

    def _ids(self, q: str, **params) -> list[str]:
        resp = self.client.get("/api/events/search", params={"q": q, **params}, headers={"X-Timezone": "Asia/Jakarta"})
        self.assertEqual(resp.status_code, 200, resp.text)
        return [e["id"] for e in resp.json()]

    def test_upcoming_first_then_most_recent_past(self):
        self.assertEqual(self._ids("budget"), ["later", "past-new", "past-old"])

    def test_matches_notes_people_and_tags(self):
        self.assertEqual(self._ids("q1"), ["past-new"])
        self.assertEqual(self._ids("rina"), ["soon"])
        self.assertEqual(self._ids("finance"), ["later"])

    def test_every_word_must_match(self):
        self.assertEqual(self._ids("budget planning"), ["later"])

    def test_limit_and_validation(self):
        self.assertEqual(len(self._ids("budget", limit=1)), 1)
        short = self.client.get("/api/events/search", params={"q": "b"})
        self.assertEqual(short.status_code, 422)

    def test_route_is_not_shadowed_by_event_id(self):
        # /events/search must not be treated as an event id lookup.
        self.assertEqual(self._ids("gym"), ["other"])


if __name__ == "__main__":
    unittest.main()
