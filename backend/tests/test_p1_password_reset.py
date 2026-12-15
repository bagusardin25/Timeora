"""P1: forgot/reset password and optional email confirmation."""

from __future__ import annotations

import unittest
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

from app import local_auth
from app.config import settings
from app.models import ForgotPasswordRequest, LoginRequest, RegisterRequest, ResetPasswordRequest
from app.rate_limit import limiter
from app.routers import auth as auth_routes


class _Resp:
    def __init__(self, status_code: int, body=None):
        self.status_code = status_code
        self._body = body if body is not None else {}
        self.headers = {}
        self.text = ""

    def json(self):
        return self._body


def _request(ip: str = "198.51.100.20"):
    from starlette.requests import Request

    return Request({"type": "http", "method": "POST", "path": "/", "headers": [], "client": (ip, 1)})


SUPABASE = dict(AUTH_MODE="supabase", SUPABASE_URL="https://t.supabase.co", RATE_LIMIT_ENABLED=False,
                PUBLIC_APP_URL="https://app.example.com")


class ForgotPasswordTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        limiter.reset()

    async def test_same_answer_whether_or_not_the_account_exists(self):
        for provider_status in (200, 404, 500):
            with (
                patch.multiple(settings, **SUPABASE),
                patch.object(auth_routes, "_post_supabase", AsyncMock(return_value=_Resp(provider_status))) as post,
            ):
                body = await auth_routes.forgot_password(ForgotPasswordRequest(email="A@Example.com"), _request())
            self.assertEqual(body, {"detail": auth_routes._FORGOT_MESSAGE})
            url, payload = post.await_args.args
            self.assertIn("/auth/v1/recover?redirect_to=https%3A%2F%2Fapp.example.com%2Freset-password", url)
            self.assertEqual(payload, {"email": "a@example.com"})

    async def test_rate_limited_per_account(self):
        with (
            patch.multiple(settings, **{**SUPABASE, "RATE_LIMIT_ENABLED": True}),
            patch.object(auth_routes, "_post_supabase", AsyncMock(return_value=_Resp(200))),
        ):
            for i in range(auth_routes.FORGOT_PER_ACCOUNT[0]):
                await auth_routes.forgot_password(ForgotPasswordRequest(email="victim@example.com"), _request(f"10.1.1.{i}"))
            with self.assertRaises(HTTPException) as caught:
                await auth_routes.forgot_password(ForgotPasswordRequest(email="victim@example.com"), _request("10.9.9.9"))
        self.assertEqual(caught.exception.status_code, 429)


class ResetPasswordTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        limiter.reset()

    async def test_recovery_session_can_reset(self):
        call = AsyncMock(return_value=_Resp(200))
        with (
            patch.multiple(settings, **SUPABASE),
            patch.object(auth_routes, "_decode_token", return_value={"sub": "u1", "amr": [{"method": "recovery"}]}),
            patch.object(auth_routes, "_supabase_user_call_json", call),
        ):
            resp = await auth_routes.reset_password(
                ResetPasswordRequest(token="recovery-access-token", new_password="brand-new-pass"), _request()
            )
        self.assertEqual(resp.status_code, 204)
        method, url, token, payload = call.await_args.args
        self.assertEqual((method, token, payload), ("PUT", "recovery-access-token", {"password": "brand-new-pass"}))

    async def test_ordinary_session_token_cannot_skip_the_current_password(self):
        call = AsyncMock(return_value=_Resp(200))
        with (
            patch.multiple(settings, **SUPABASE),
            patch.object(auth_routes, "_decode_token", return_value={"sub": "u1", "amr": [{"method": "password"}]}),
            patch.object(auth_routes, "_supabase_user_call_json", call),
        ):
            with self.assertRaises(HTTPException) as caught:
                await auth_routes.reset_password(
                    ResetPasswordRequest(token="stolen-access-token", new_password="brand-new-pass"), _request()
                )
        self.assertEqual(caught.exception.status_code, 400)
        call.assert_not_awaited()

    async def test_garbage_token_is_rejected(self):
        with patch.multiple(settings, **SUPABASE):
            with self.assertRaises(HTTPException) as caught:
                await auth_routes.reset_password(ResetPasswordRequest(token="not-a-jwt-at-all", new_password="brand-new-pass"), _request())
        self.assertEqual(caught.exception.status_code, 400)

    async def test_local_mode_reset_token_round_trip(self):
        with patch.multiple(settings, AUTH_MODE="local", ENVIRONMENT="development", LOCAL_AUTH_SECRET="x" * 40, RATE_LIMIT_ENABLED=False):
            token = local_auth.issue_reset_token("u1", "u@example.com")
            access, _ = local_auth.issue_tokens("u1", "u@example.com")
            with patch.object(local_auth, "update_password", AsyncMock()) as update:
                resp = await auth_routes.reset_password(ResetPasswordRequest(token=token, new_password="brand-new-pass"), _request())
                self.assertEqual(resp.status_code, 204)
                update.assert_awaited_once_with("u1", "brand-new-pass")
                # A normal access token is not a reset token.
                with self.assertRaises(HTTPException):
                    await auth_routes.reset_password(ResetPasswordRequest(token=access, new_password="brand-new-pass"), _request())


class EmailConfirmationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        limiter.reset()

    async def test_confirmation_mode_uses_public_signup_and_returns_no_session(self):
        post = AsyncMock(return_value=_Resp(200, {"id": "u1"}))
        with (
            patch.multiple(settings, **{**SUPABASE, "AUTH_REQUIRE_EMAIL_CONFIRMATION": True}),
            patch.object(auth_routes, "_post_supabase", post),
        ):
            resp = await auth_routes.register(RegisterRequest(email="a@example.com", password="long-enough-1", name="Rina"), _request())
        url, payload = post.await_args.args
        self.assertIn("/auth/v1/signup?redirect_to=", url)
        self.assertEqual(payload["data"], {"full_name": "Rina"})
        self.assertIsNone(resp.access_token)
        self.assertIn("confirm", resp.message)
        self.assertTrue(resp.requires_confirmation)

    async def test_unconfirmed_login_gets_a_clear_message(self):
        with (
            patch.multiple(settings, **SUPABASE),
            patch.object(auth_routes, "_post_supabase", AsyncMock(return_value=_Resp(400, {"error_code": "email_not_confirmed"}))),
        ):
            with self.assertRaises(HTTPException) as caught:
                await auth_routes.login(LoginRequest(email="a@example.com", password="x"), _request())
        self.assertEqual(caught.exception.status_code, 403)


if __name__ == "__main__":
    unittest.main()
