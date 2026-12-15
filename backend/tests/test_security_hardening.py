"""Regression tests for the December 2026 security audit fixes."""

from __future__ import annotations

import json
import time as time_module
import unittest
from datetime import date, time
from unittest.mock import AsyncMock, Mock, patch

import jwt
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import auth as auth_module
from app import local_auth
from app.auth import get_current_user
from app.config import ConfigurationError, settings, validate_settings
from app.core.ics_export import _escape
from app.core.recurrence import MAX_INSTANCES_PER_SERIES, expand_recurrence
from app.integrations import email as email_module
from app.integrations import events as notify_module
from app.main import app
from app.models import AssistantRequest, EventCreate, LoginRequest, RegisterRequest
from app.rate_limit import SlidingWindowLimiter, enforce, limiter
from app.routers import auth as auth_routes

PUBLIC_DEV_SECRET = "timeora-local-dev-secret-change-me"


def _fake_request(ip: str = "198.51.100.9"):
    from starlette.requests import Request

    return Request({"type": "http", "method": "POST", "path": "/", "headers": [], "client": (ip, 1)})


class _Resp:
    def __init__(self, status_code: int, body=None, headers=None):
        self.status_code = status_code
        self._body = body or {}
        self.headers = headers or {}
        self.text = json.dumps(self._body)

    def json(self):
        return self._body


class LocalAuthFailsClosedTests(unittest.TestCase):
    def test_local_auth_needs_explicit_mode(self):
        with patch.multiple(settings, AUTH_MODE="supabase", SUPABASE_URL="", ENVIRONMENT="development"):
            self.assertFalse(local_auth.enabled(), "an empty SUPABASE_URL must not switch auth modes")
        with patch.multiple(settings, AUTH_MODE="local", ENVIRONMENT="development"):
            self.assertTrue(local_auth.enabled())

    def test_local_auth_refused_in_production(self):
        with patch.multiple(settings, AUTH_MODE="local", ENVIRONMENT="production"):
            self.assertFalse(local_auth.enabled())
            with self.assertRaises(ConfigurationError):
                validate_settings()

    def test_production_requires_supabase_settings(self):
        with patch.multiple(
            settings, AUTH_MODE="supabase", ENVIRONMENT="production", SUPABASE_URL="", SUPABASE_SERVICE_ROLE_KEY=""
        ):
            with self.assertRaises(ConfigurationError):
                validate_settings()

    def test_unknown_auth_mode_rejected(self):
        with patch.object(settings, "AUTH_MODE", "magic"):
            with self.assertRaises(ConfigurationError):
                validate_settings()

    def test_public_dev_secret_no_longer_accepted(self):
        forged = jwt.encode(
            {"sub": "victim", "aud": "authenticated", "iss": local_auth.LOCAL_ISSUER, "exp": int(time_module.time()) + 60},
            PUBLIC_DEV_SECRET,
            algorithm="HS256",
        )
        with patch.multiple(settings, AUTH_MODE="local", ENVIRONMENT="development", LOCAL_AUTH_SECRET="", SUPABASE_JWT_SECRET=""):
            with self.assertRaises(jwt.InvalidSignatureError):
                local_auth.decode_token(forged)
            access, _ = local_auth.issue_tokens("user-1", "u@example.com")
            self.assertEqual(local_auth.decode_token(access)["sub"], "user-1")

    def test_short_local_secret_rejected(self):
        with patch.object(settings, "LOCAL_AUTH_SECRET", "too-short"):
            with self.assertRaises(RuntimeError):
                local_auth.issue_tokens("user-1", "u@example.com")


class JwksKidTests(unittest.TestCase):
    def setUp(self):
        auth_module._last_forced_jwks_refresh = float("-inf")

    def _client(self, kids):
        keys = []
        for kid in kids:
            key = Mock()
            key.key_id = kid
            key.key = f"key-{kid}"
            keys.append(key)
        client = Mock()
        client.get_signing_keys.return_value = keys
        return client

    def test_known_kid_uses_cache_without_refresh(self):
        client = self._client(["a", "b"])
        with patch.object(auth_module, "_jwks_client", return_value=client):
            self.assertEqual(auth_module._signing_key("https://x/jwks.json", "b"), "key-b")
        client.get_signing_keys.assert_called_once_with()

    def test_unknown_kid_is_401_and_refreshes_at_most_once_per_interval(self):
        client = self._client(["a"])
        with patch.object(auth_module, "_jwks_client", return_value=client):
            for _ in range(25):
                with self.assertRaises(jwt.InvalidTokenError):
                    auth_module._signing_key("https://x/jwks.json", "random-kid")
        forced = [c for c in client.get_signing_keys.call_args_list if c.kwargs.get("refresh")]
        self.assertEqual(len(forced), 1, "forged kids must not trigger a JWKS fetch each")

    def test_unknown_kid_maps_to_401_not_503(self):
        token = jwt.encode({"sub": "x"}, "secret", algorithm="HS256", headers={"kid": "nope"})
        with (
            patch.multiple(settings, AUTH_MODE="supabase", SUPABASE_URL="https://t.supabase.co"),
            patch("app.auth.jwt.get_unverified_header", return_value={"alg": "ES256", "kid": "nope"}),
            patch.object(auth_module, "_jwks_client", return_value=self._client(["a"])),
        ):
            with self.assertRaises(jwt.InvalidTokenError):
                auth_module._decode_token(token)


class RateLimiterTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        limiter.reset()

    def tearDown(self):
        limiter.reset()

    def test_sliding_window(self):
        rl = SlidingWindowLimiter()
        self.assertIsNone(rl.hit("k", 2, 10, now=0))
        self.assertIsNone(rl.hit("k", 2, 10, now=1))
        self.assertAlmostEqual(rl.hit("k", 2, 10, now=2), 8)
        self.assertIsNone(rl.hit("k", 2, 10, now=10.5))

    def test_key_count_is_bounded(self):
        rl = SlidingWindowLimiter(max_keys=3)
        for i in range(10):
            rl.hit(f"k{i}", 1, 60, now=0)
        self.assertEqual(len(rl._hits), 3)

    def test_enforce_raises_429_with_retry_after(self):
        with patch.object(settings, "RATE_LIMIT_ENABLED", True):
            enforce("t", 1, 60)
            with self.assertRaises(HTTPException) as caught:
                enforce("t", 1, 60)
        self.assertEqual(caught.exception.status_code, 429)
        self.assertIn("Retry-After", caught.exception.headers)

    async def test_login_is_limited_per_account_across_ips(self):
        failing = AsyncMock(return_value=_Resp(400, {"error": "invalid_grant"}))
        with (
            patch.multiple(settings, AUTH_MODE="supabase", RATE_LIMIT_ENABLED=True, SUPABASE_URL="https://t.supabase.co"),
            patch.object(auth_routes, "_post_supabase", failing),
        ):
            for i in range(auth_routes.LOGIN_PER_ACCOUNT[0]):
                with self.assertRaises(HTTPException) as caught:
                    await auth_routes.login(LoginRequest(email="Victim@Example.com", password="x"), _fake_request(f"10.0.0.{i}"))
                self.assertEqual(caught.exception.status_code, 401)
            with self.assertRaises(HTTPException) as caught:
                await auth_routes.login(LoginRequest(email="victim@example.com", password="x"), _fake_request("10.9.9.9"))
        self.assertEqual(caught.exception.status_code, 429)
        self.assertEqual(failing.await_count, auth_routes.LOGIN_PER_ACCOUNT[0])

    async def test_provider_429_is_not_reported_as_bad_credentials(self):
        throttled = AsyncMock(return_value=_Resp(429, {"msg": "rate limited"}, {"retry-after": "30"}))
        with (
            patch.multiple(settings, AUTH_MODE="supabase", RATE_LIMIT_ENABLED=False, SUPABASE_URL="https://t.supabase.co"),
            patch.object(auth_routes, "_post_supabase", throttled),
        ):
            with self.assertRaises(HTTPException) as caught:
                await auth_routes.login(LoginRequest(email="a@example.com", password="x"), _fake_request())
        self.assertEqual(caught.exception.status_code, 429)
        self.assertEqual(caught.exception.headers["Retry-After"], "30")

    async def test_register_does_not_echo_provider_messages(self):
        provider = AsyncMock(return_value=_Resp(400, {"msg": "internal: duplicate key on auth.users_pkey"}))
        with (
            patch.multiple(settings, AUTH_MODE="supabase", RATE_LIMIT_ENABLED=False, SUPABASE_URL="https://t.supabase.co"),
            patch.object(auth_routes, "_post_supabase", provider),
        ):
            with self.assertRaises(HTTPException) as caught:
                await auth_routes.register(RegisterRequest(email="a@example.com", password="long-enough-1"), _fake_request())
        self.assertNotIn("auth.users", str(caught.exception.detail))

    def test_ai_quota_per_user(self):
        from app.rate_limit import enforce_ai_quota

        with patch.multiple(settings, RATE_LIMIT_ENABLED=True, AI_REQUESTS_PER_MINUTE=3):
            for _ in range(3):
                enforce_ai_quota("user-ai")
            with self.assertRaises(HTTPException) as caught:
                enforce_ai_quota("user-ai")
            enforce_ai_quota("other-user")
        self.assertEqual(caught.exception.status_code, 429)


class HttpHardeningTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        app.dependency_overrides[get_current_user] = lambda: {"id": "user-1", "email": "u@example.com"}

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_oversized_body_rejected_before_parsing(self):
        big = "x" * (settings.MAX_REQUEST_BYTES + 10)
        resp = self.client.post("/api/auth/login", content=big, headers={"content-type": "application/json"})
        self.assertEqual(resp.status_code, 413)

    def test_chunked_oversized_body_rejected(self):
        def chunks():
            for _ in range(5):
                yield b"x" * (settings.MAX_REQUEST_BYTES // 2)

        resp = self.client.post("/api/auth/login", content=chunks(), headers={"content-type": "application/json"})
        self.assertEqual(resp.status_code, 413)

    def test_api_responses_carry_security_headers(self):
        resp = self.client.get("/api/health")
        self.assertEqual(resp.headers["x-content-type-options"], "nosniff")
        self.assertEqual(resp.headers["x-frame-options"], "DENY")
        self.assertEqual(resp.headers["cache-control"], "no-store")

    def test_health_hides_infrastructure(self):
        body = self.client.get("/api/health").json()
        self.assertNotIn("db_host", body)
        self.assertNotIn("db_mode", body)
        self.assertEqual(body["auth"], "jwt-signature-verified")

    def test_expand_range_is_capped(self):
        with patch("app.routers.events.data_access.list_events_for_calendar", AsyncMock(return_value=[])):
            ok = self.client.get("/api/events", params={"from": "2026-01-01", "to": "2026-12-31", "expand": "true"})
            too_long = self.client.get("/api/events", params={"from": "2026-01-02", "to": "9999-12-30", "expand": "true"})
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(too_long.status_code, 400)

    def test_extreme_dates_are_400_not_500(self):
        with patch("app.routers.events.data_access.list_events_window", AsyncMock(return_value=[])):
            resp = self.client.get("/api/events", params={"from": "0001-01-01", "to": "0001-01-02"})
        self.assertEqual(resp.status_code, 400)

    def test_ics_import_caps_event_count(self):
        events = "".join(
            f"BEGIN:VEVENT\r\nUID:{i}@t\r\nDTSTART:20270101T{(i % 24):02d}0000Z\r\nDURATION:PT15M\r\nSUMMARY:E{i}\r\nEND:VEVENT\r\n"
            for i in range(settings.MAX_ICS_EVENTS + 1)
        )
        ics = f"BEGIN:VCALENDAR\r\nVERSION:2.0\r\n{events}END:VCALENDAR\r\n"
        with patch.object(settings, "RATE_LIMIT_ENABLED", False):
            resp = self.client.post("/api/events/import-ics", files={"file": ("big.ics", ics.encode(), "text/calendar")})
        self.assertEqual(resp.status_code, 422)
        self.assertIn("limit", resp.json()["detail"])


class AccountLifecycleTests(unittest.IsolatedAsyncioTestCase):
    async def test_delete_account_removes_data_before_auth_user(self):
        calls: list[str] = []
        delete_data = AsyncMock(side_effect=lambda uid: calls.append("data"))

        async def auth_call(method, url, access_token=None):
            calls.append(f"{method} {url.split('/auth/v1/')[1]}")
            return _Resp(200)

        with (
            patch.multiple(settings, AUTH_MODE="supabase", RATE_LIMIT_ENABLED=False, SUPABASE_URL="https://t.supabase.co"),
            patch.object(auth_routes.data_access, "delete_user_data", delete_data),
            patch.object(auth_routes, "_supabase_user_call", auth_call),
        ):
            resp = await auth_routes.delete_account({"id": "user-9", "email": "u@example.com"})
        self.assertEqual(resp.status_code, 204)
        self.assertEqual(calls, ["data", "DELETE admin/users/user-9"])

    async def test_delete_account_reports_auth_failure(self):
        with (
            patch.multiple(settings, AUTH_MODE="supabase", RATE_LIMIT_ENABLED=False, SUPABASE_URL="https://t.supabase.co"),
            patch.object(auth_routes.data_access, "delete_user_data", AsyncMock()),
            patch.object(auth_routes, "_supabase_user_call", AsyncMock(return_value=_Resp(500))),
        ):
            with self.assertRaises(HTTPException) as caught:
                await auth_routes.delete_account({"id": "user-9", "email": "u@example.com"})
        self.assertEqual(caught.exception.status_code, 502)

    async def test_logout_revokes_sessions_globally(self):
        from fastapi.security import HTTPAuthorizationCredentials

        call = AsyncMock(return_value=_Resp(204))
        with (
            patch.multiple(settings, AUTH_MODE="supabase", SUPABASE_URL="https://t.supabase.co"),
            patch.object(auth_routes, "_supabase_user_call", call),
        ):
            resp = await auth_routes.logout(
                HTTPAuthorizationCredentials(scheme="Bearer", credentials="user-access-token"),
                {"id": "user-9", "email": "u@example.com"},
            )
        self.assertEqual(resp.status_code, 204)
        method, url = call.await_args.args
        self.assertEqual((method, url), ("POST", "https://t.supabase.co/auth/v1/logout?scope=global"))
        self.assertEqual(call.await_args.kwargs["access_token"], "user-access-token")


class AbuseCapTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        limiter.reset()

    async def test_bulk_paths_can_skip_email(self):
        with (
            patch.object(notify_module, "deliver_event_webhooks", AsyncMock()) as hooks,
            patch.object(notify_module, "send_event_email", AsyncMock()) as mail,
        ):
            await notify_module.notify_event_change("u", "event.created", {}, send_email=False)
        hooks.assert_awaited_once()
        mail.assert_not_awaited()

    async def test_email_quota_per_user(self):
        sent = AsyncMock()
        sent.return_value.status_code = 200
        client = AsyncMock()
        client.__aenter__.return_value.post = AsyncMock(return_value=_Resp(200, {"id": "m"}))
        event = {"participants": "a@example.com, b@example.com", "title": "t", "date": "2027-01-01", "start_time": "10:00"}
        with (
            patch.multiple(
                settings,
                RATE_LIMIT_ENABLED=True,
                INTEGRATION_EMAIL_NOTIFICATIONS_ENABLED=True,
                INTEGRATION_RESEND_API_KEY="k",
                INTEGRATION_RESEND_FROM_EMAIL="T <t@example.com>",
                INTEGRATION_EMAIL_MAX_PER_HOUR=2,
            ),
            patch.object(email_module.httpx, "AsyncClient", return_value=client),
            patch.object(email_module, "log_sync", AsyncMock()) as log,
        ):
            for _ in range(4):
                await email_module.send_event_email("spammer", "event.updated", event)
        statuses = [c.args[3] for c in log.await_args_list]
        self.assertEqual(statuses, ["success", "success", "skipped", "skipped"])

    def test_participant_recipients_are_capped(self):
        many = ", ".join(f"p{i}@example.com" for i in range(60))
        self.assertEqual(len(email_module.participant_emails(many)), email_module.MAX_RECIPIENTS)


class InputBoundsTests(unittest.TestCase):
    def test_recurrence_instances_are_capped(self):
        event = {"date": "2000-01-01", "recurrence_rule": "daily", "start_time": "09:00", "duration_minutes": 30}
        out = expand_recurrence(event, date(2000, 1, 1), date(2100, 1, 1))
        self.assertEqual(len(out), MAX_INSTANCES_PER_SERIES)

    def test_ics_escape_handles_carriage_returns(self):
        self.assertEqual(_escape("a\rb\r\nc"), "a\\nb\\nc")

    def test_register_password_policy(self):
        with self.assertRaises(ValidationError):
            RegisterRequest(email="a@example.com", password="short")
        with self.assertRaises(ValidationError):
            RegisterRequest(email="not-an-email", password="long-enough-1")
        RegisterRequest(email="a@example.com", password="long-enough-1")

    def test_free_form_objects_are_bounded(self):
        with self.assertRaises(ValidationError):
            AssistantRequest(confirm=True, event_data={"description": "x" * 20_000})
        with self.assertRaises(ValidationError):
            EventCreate(
                title="t", date=date(2027, 1, 1), start_time=time(9), duration_minutes=30, tags=["x" * 41]
            )
        with self.assertRaises(ValidationError):
            EventCreate(
                title="t", date=date(2027, 1, 1), start_time=time(9), duration_minutes=30, participants="p" * 1001
            )


if __name__ == "__main__":
    unittest.main()
