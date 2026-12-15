"""P1: account-level preferences and working hours that drive availability."""

from __future__ import annotations

import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.auth import get_current_user
from app.main import app
from app.models import UserPreferences
from app.rate_limit import limiter
from app.routers import analytics as analytics_routes


class PreferenceModelTests(unittest.TestCase):
    def test_valid_preferences(self):
        prefs = UserPreferences(timezone="Asia/Makassar", locale="id", default_duration=45, work_start="08:30", work_end="17:00")
        self.assertEqual(prefs.timezone, "Asia/Makassar")

    def test_rejects_bad_values(self):
        for bad in (
            {"timezone": "Mars/Olympus"},
            {"locale": "fr"},
            {"default_duration": 2},
            {"work_start": "25:00"},
            {"work_start": "18:00", "work_end": "09:00"},
        ):
            with self.assertRaises(ValidationError, msg=bad):
                UserPreferences(**bad)

    def test_blank_timezone_means_unset(self):
        self.assertIsNone(UserPreferences(timezone="  ").timezone)


class PreferenceEndpointTests(unittest.TestCase):
    def setUp(self):
        limiter.reset()
        self.client = TestClient(app)
        app.dependency_overrides[get_current_user] = lambda: {"id": "user-p", "email": "p@example.com"}

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_get_returns_stored_fields(self):
        with patch("app.routers.me.data_access.get_preferences", AsyncMock(return_value={"locale": "id", "work_start": "08:00"})):
            body = self.client.get("/api/me/preferences").json()
        self.assertEqual(body["locale"], "id")
        self.assertEqual(body["work_start"], "08:00")
        self.assertIsNone(body["timezone"])

    def test_put_sends_only_the_fields_that_changed(self):
        save = AsyncMock(return_value={"locale": "id", "default_duration": 30})
        with patch("app.routers.me.data_access.save_preferences", save):
            resp = self.client.put("/api/me/preferences", json={"default_duration": 30})
        self.assertEqual(resp.status_code, 200, resp.text)
        user_id, email, changes = save.await_args.args
        self.assertEqual((user_id, email, changes), ("user-p", "p@example.com", {"default_duration": 30}))

    def test_put_validates(self):
        resp = self.client.put("/api/me/preferences", json={"work_start": "18:00", "work_end": "08:00"})
        self.assertEqual(resp.status_code, 422)


class WorkingHoursHeatmapTests(unittest.IsolatedAsyncioTestCase):
    async def test_hours_follow_working_day(self):
        with patch.object(analytics_routes.data_access, "get_preferences", AsyncMock(return_value={"work_start": "07:00", "work_end": "15:30"})):
            hours = await analytics_routes._working_hours("u")
        self.assertEqual(hours, list(range(7, 16)))

    async def test_missing_or_broken_preferences_use_the_default(self):
        with patch.object(analytics_routes.data_access, "get_preferences", AsyncMock(return_value={})):
            self.assertIsNone(await analytics_routes._working_hours("u"))
        with patch.object(analytics_routes.data_access, "get_preferences", AsyncMock(side_effect=RuntimeError("db down"))):
            self.assertIsNone(await analytics_routes._working_hours("u"))


if __name__ == "__main__":
    unittest.main()
