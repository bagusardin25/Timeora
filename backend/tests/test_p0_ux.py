"""P0 UX fixes: user timezone, change password, display name at sign-up."""

from __future__ import annotations

import unittest
from datetime import date, datetime
from unittest.mock import AsyncMock, MagicMock, patch
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from fastapi.testclient import TestClient

from app.auth import get_current_user
from app.config import settings
from app.main import app
from app.models import ChangePasswordRequest, RegisterRequest
from app.rate_limit import limiter
from app.routers import auth as auth_routes
from app.user_time import resolve_timezone, today_in


class _Resp:
    def __init__(self, status_code: int, body=None):
        self.status_code = status_code
        self._body = body or {}
        self.headers = {}
        self.text = ""

    def json(self):
        return self._body


def _request():
    from starlette.requests import Request

    return Request({"type": "http", "method": "POST", "path": "/", "headers": [], "client": ("192.0.2.1", 1)})


class TimezoneTests(unittest.TestCase):
    def test_resolve_timezone_accepts_iana_names_only(self):
        with patch.object(settings, "INTEGRATION_DEFAULT_TIMEZONE", "Asia/Jakarta"):
            self.assertEqual(resolve_timezone("America/New_York"), "America/New_York")
            for bad in (None, "", "Mars/Olympus", "../../etc/passwd", "x" * 200, "/etc/localtime"):
                self.assertEqual(resolve_timezone(bad), "Asia/Jakarta", bad)

    def test_today_follows_the_users_zone(self):
        east, west = "Pacific/Kiritimati", "Pacific/Pago_Pago"  # UTC+14 vs UTC-11
        self.assertEqual(today_in(east), datetime.now(ZoneInfo(east)).date())
        self.assertEqual(today_in(west), datetime.now(ZoneInfo(west)).date())
        self.assertNotEqual(today_in(east), today_in(west))  # 25 hours apart: always different days


class TimezoneEndpointTests(unittest.TestCase):
    def setUp(self):
        limiter.reset()
        self.client = TestClient(app)
        app.dependency_overrides[get_current_user] = lambda: {"id": "user-tz", "email": "tz@example.com"}

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_parse_uses_the_x_timezone_header(self):
        captured = {}

        async def fake_parse(text, *, today=None, timezone=None):
            captured.update(today=today, timezone=timezone)
            return {"intent": "create", "title": "t", "date": today.isoformat(), "start_time": "09:00", "duration_minutes": 30}

        with patch("app.routers.parse.parse_event_with_ai", fake_parse):
            resp = self.client.post("/api/parse", json={"text": "rapat besok"}, headers={"X-Timezone": "Pacific/Kiritimati"})
        self.assertEqual(resp.status_code, 200, resp.text)
        self.assertEqual(captured["timezone"], "Pacific/Kiritimati")
        self.assertEqual(captured["today"], today_in("Pacific/Kiritimati"))

    def test_assistant_uses_the_x_timezone_header(self):
        captured = {}

        async def fake_parse(text, *, today=None, timezone=None):
            captured.update(today=today, timezone=timezone)
            return {"intent": "help"}

        with patch("app.routers.assistant.parse_assistant_command", fake_parse):
            resp = self.client.post("/api/assistant", json={"text": "help"}, headers={"X-Timezone": "Pacific/Pago_Pago"})
        self.assertEqual(resp.status_code, 200, resp.text)
        self.assertEqual(captured["today"], today_in("Pacific/Pago_Pago"))

    def test_invalid_timezone_falls_back_instead_of_failing(self):
        captured = {}

        async def fake_parse(text, *, today=None, timezone=None):
            captured.update(timezone=timezone)
            return {"intent": "create", "title": "t", "date": today.isoformat(), "start_time": "09:00", "duration_minutes": 30}

        with patch("app.routers.parse.parse_event_with_ai", fake_parse):
            resp = self.client.post("/api/parse", json={"text": "x"}, headers={"X-Timezone": "Not/AZone"})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(captured["timezone"], resolve_timezone(None))

    def test_analytics_reference_date_uses_the_users_today(self):
        from app.routers import analytics as analytics_routes

        self.assertEqual(analytics_routes._reference_date(None, "Pacific/Kiritimati"), today_in("Pacific/Kiritimati"))
        self.assertEqual(analytics_routes._reference_date("2027-01-02", "UTC"), date(2027, 1, 2))


class ChangePasswordTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        limiter.reset()

    def _creds(self):
        return HTTPAuthorizationCredentials(scheme="Bearer", credentials="user-token")

    async def test_supabase_change_rechecks_current_password(self):
        put = AsyncMock(return_value=_Resp(200))
        client = MagicMock()
        client.__aenter__ = AsyncMock(return_value=MagicMock(put=put))
        client.__aexit__ = AsyncMock(return_value=None)
        with (
            patch.multiple(settings, AUTH_MODE="supabase", SUPABASE_URL="https://t.supabase.co", RATE_LIMIT_ENABLED=False),
            patch.object(auth_routes, "_post_supabase", AsyncMock(return_value=_Resp(200))) as check,
            patch.object(auth_routes.httpx, "AsyncClient", return_value=client),
        ):
            resp = await auth_routes.change_password(
                ChangePasswordRequest(current_password="old-pass-1", new_password="new-pass-123"),
                self._creds(),
                {"id": "u1", "email": "u@example.com"},
            )
        self.assertEqual(resp.status_code, 204)
        self.assertEqual(check.await_args.args[1], {"email": "u@example.com", "password": "old-pass-1"})
        self.assertEqual(put.await_args.kwargs["json"], {"password": "new-pass-123"})
        self.assertEqual(put.await_args.kwargs["headers"]["Authorization"], "Bearer user-token")

    async def test_wrong_current_password_is_rejected(self):
        with (
            patch.multiple(settings, AUTH_MODE="supabase", SUPABASE_URL="https://t.supabase.co", RATE_LIMIT_ENABLED=False),
            patch.object(auth_routes, "_post_supabase", AsyncMock(return_value=_Resp(400))),
        ):
            with self.assertRaises(HTTPException) as caught:
                await auth_routes.change_password(
                    ChangePasswordRequest(current_password="wrong", new_password="new-pass-123"),
                    self._creds(),
                    {"id": "u1", "email": "u@example.com"},
                )
        self.assertEqual(caught.exception.status_code, 400)
        self.assertEqual(caught.exception.detail, "Current password is incorrect")

    async def test_new_password_must_differ(self):
        with patch.multiple(settings, AUTH_MODE="supabase", RATE_LIMIT_ENABLED=False):
            with self.assertRaises(HTTPException) as caught:
                await auth_routes.change_password(
                    ChangePasswordRequest(current_password="same-pass-1", new_password="same-pass-1"),
                    self._creds(),
                    {"id": "u1", "email": "u@example.com"},
                )
        self.assertEqual(caught.exception.status_code, 400)

    async def test_local_mode_updates_the_hash(self):
        from app import local_auth

        stored = local_auth.hash_password("old-pass-1")
        with (
            patch.multiple(settings, AUTH_MODE="local", ENVIRONMENT="development", RATE_LIMIT_ENABLED=False),
            patch.object(local_auth, "get_user_by_id", AsyncMock(return_value={"id": "u1", "password_hash": stored})),
            patch.object(local_auth, "update_password", AsyncMock()) as update,
        ):
            resp = await auth_routes.change_password(
                ChangePasswordRequest(current_password="old-pass-1", new_password="new-pass-123"),
                self._creds(),
                {"id": "u1", "email": "u@example.com"},
            )
        self.assertEqual(resp.status_code, 204)
        update.assert_awaited_once_with("u1", "new-pass-123")

    def test_new_password_policy(self):
        from pydantic import ValidationError

        with self.assertRaises(ValidationError):
            ChangePasswordRequest(current_password="x", new_password="short")


class RegisterNameTests(unittest.IsolatedAsyncioTestCase):
    async def test_name_is_stored_in_user_metadata(self):
        provider = AsyncMock(side_effect=[_Resp(200, {"id": "u1", "email": "a@example.com"}), _Resp(200, {"access_token": "a", "refresh_token": "r"})])
        with (
            patch.multiple(settings, AUTH_MODE="supabase", RATE_LIMIT_ENABLED=False, SUPABASE_URL="https://t.supabase.co"),
            patch.object(auth_routes, "_post_supabase", provider),
            patch.object(auth_routes, "_ensure_user_row", AsyncMock()),
        ):
            await auth_routes.register(
                RegisterRequest(email="a@example.com", password="long-enough-1", name="  Rina Putri "), _request()
            )
        payload = provider.await_args_list[0].args[1]
        self.assertEqual(payload["user_metadata"], {"full_name": "Rina Putri"})

    def test_blank_name_is_dropped(self):
        self.assertIsNone(RegisterRequest(email="a@example.com", password="long-enough-1", name="   ").name)


if __name__ == "__main__":
    unittest.main()
