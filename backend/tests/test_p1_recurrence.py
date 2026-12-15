"""P1: recurring series with an end date, skipped occurrences and overrides."""

from __future__ import annotations

import unittest
from datetime import date, time
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.auth import get_current_user
from app.core import conflicts as conflicts_engine
from app.core.recurrence import expand_recurrence, occurrences_between
from app.event_ids import split_instance_id
from app.main import app
from app.models import EventResponse
from app.rate_limit import limiter


def _series(**overrides) -> EventResponse:
    base = dict(
        id="series-1",
        user_id="u1",
        title="Standup",
        date=date(2027, 1, 4),  # Monday
        start_time=time(9, 0),
        duration_minutes=15,
        participants="",
        recurrence_rule="weekdays",
    )
    base.update(overrides)
    return EventResponse(**base)


class ExpansionTests(unittest.TestCase):
    def test_until_and_exdates(self):
        series = _series(recurrence_until=date(2027, 1, 8), recurrence_exdates=[date(2027, 1, 6)]).model_dump(mode="json")
        dates = [i["date"] for i in expand_recurrence(series, date(2027, 1, 1), date(2027, 1, 31))]
        self.assertEqual(dates, ["2027-01-04", "2027-01-05", "2027-01-07", "2027-01-08"])

    def test_occurrences_between_ids(self):
        series = _series().model_dump(mode="json")
        one_off = {**_series(id="once", recurrence_rule=None).model_dump(mode="json"), "date": "2027-01-05"}
        plain = occurrences_between([series, one_off], date(2027, 1, 5), date(2027, 1, 5))
        tagged = occurrences_between([series, one_off], date(2027, 1, 5), date(2027, 1, 5), instance_ids=True)
        self.assertEqual({e["id"] for e in plain}, {"series-1", "once"})
        self.assertIn("series-1_2027-01-05", {e["id"] for e in tagged})

    def test_split_instance_id(self):
        self.assertEqual(split_instance_id("team_sync_2027-01-05"), ("team_sync", date(2027, 1, 5)))
        self.assertEqual(split_instance_id("plain-id"), ("plain-id", None))

    def test_conflicts_now_see_recurring_occurrences(self):
        series = _series().model_dump(mode="json")
        day = date(2027, 1, 13)  # a Wednesday, nine days after the anchor
        self.assertEqual(conflicts_engine.check_conflicts([series], day, time(9, 5), 30), [])  # the old blind spot
        hits = conflicts_engine.check_conflicts(occurrences_between([series], day, day), day, time(9, 5), 30)
        self.assertEqual([h["title"] for h in hits], ["Standup"])


class OccurrenceEndpointTests(unittest.TestCase):
    def setUp(self):
        limiter.reset()
        self.client = TestClient(app)
        app.dependency_overrides[get_current_user] = lambda: {"id": "u1", "email": "u@example.com"}

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_delete_one_occurrence(self):
        set_exdates = AsyncMock(return_value=_series(recurrence_exdates=[date(2027, 1, 6)]))
        with (
            patch("app.routers.events.data_access.get_event", AsyncMock(return_value=_series())),
            patch("app.routers.events.data_access.set_recurrence_exdates", set_exdates),
            patch("app.routers.events.notify_event_change", AsyncMock()),
        ):
            resp = self.client.delete("/api/events/series-1_2027-01-06/occurrences/2027-01-06")
        self.assertEqual(resp.status_code, 204, resp.text)
        set_exdates.assert_awaited_once_with("series-1", "u1", [date(2027, 1, 6)])

    def test_rejects_dates_that_are_not_occurrences(self):
        with patch("app.routers.events.data_access.get_event", AsyncMock(return_value=_series())):
            saturday = self.client.delete("/api/events/series-1/occurrences/2027-01-09")
        self.assertEqual(saturday.status_code, 404)

    def test_override_one_occurrence(self):
        calls = []

        async def set_exdates(event_id, user_id, dates):
            calls.append(list(dates))
            return _series(recurrence_exdates=dates)

        created = _series(id="new-1", recurrence_rule=None, date=date(2027, 1, 6), start_time=time(10, 0))
        with (
            patch("app.routers.events.data_access.get_event", AsyncMock(return_value=_series())),
            patch("app.routers.events.data_access.set_recurrence_exdates", set_exdates),
            patch("app.routers.events.data_access.create_event", AsyncMock(return_value=created)) as create,
            patch("app.routers.events.notify_event_change", AsyncMock()),
        ):
            resp = self.client.put("/api/events/series-1/occurrences/2027-01-06", json={"start_time": "10:00"})
        self.assertEqual(resp.status_code, 200, resp.text)
        standalone = create.await_args.args[1]
        self.assertEqual((standalone.date, standalone.start_time, standalone.recurrence_rule), (date(2027, 1, 6), time(10, 0), None))
        self.assertEqual(calls, [[date(2027, 1, 6)]])

    def test_override_rolls_back_when_the_new_slot_conflicts(self):
        from fastapi import HTTPException

        calls = []

        async def set_exdates(event_id, user_id, dates):
            calls.append(list(dates))
            return _series(recurrence_exdates=dates)

        with (
            patch("app.routers.events.data_access.get_event", AsyncMock(return_value=_series())),
            patch("app.routers.events.data_access.set_recurrence_exdates", set_exdates),
            patch("app.routers.events.data_access.create_event", AsyncMock(side_effect=HTTPException(409, "conflict"))),
        ):
            resp = self.client.put("/api/events/series-1/occurrences/2027-01-06", json={"start_time": "14:00"})
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(calls, [[date(2027, 1, 6)], []])  # skipped, then restored


if __name__ == "__main__":
    unittest.main()
