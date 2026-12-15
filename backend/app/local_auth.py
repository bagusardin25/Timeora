"""Local development authentication (no Supabase).

Active only when ``AUTH_MODE=local`` is set explicitly and ``ENVIRONMENT`` is
not production — never inferred from a missing ``SUPABASE_URL``, so a
misconfigured production deploy fails closed instead of accepting local
tokens. Stores users with PBKDF2-hashed passwords (stdlib ``hashlib``) in the
local Postgres ``users`` table and issues/verifies HS256 JWTs signed with
``LOCAL_AUTH_SECRET`` (or a random per-process secret when that is blank).
"""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import sys
import threading
import time
import uuid

import jwt

from app.config import settings
from app.database import ensure_pool

LOCAL_ISSUER = "timeora-local"
LOCAL_AUDIENCE = "authenticated"
REQUIRED_CLAIMS = ["aud", "exp", "iss", "sub"]

_ACCESS_TTL_SECONDS = 60 * 60 * 12          # 12 hours — generous for local dev
_REFRESH_TTL_SECONDS = 60 * 60 * 24 * 30    # 30 days
_PBKDF2_ITERATIONS = 200_000
_MIN_SECRET_LENGTH = 32
# Random per-process secret used when LOCAL_AUTH_SECRET is blank: tokens stop
# working after a restart, but no guessable secret ever ships in the repo.
_ephemeral_secret: str | None = None
_ephemeral_lock = threading.Lock()
# Hash of a random password, verified against when the email is unknown so a
# login attempt costs the same either way (no timing-based user enumeration).
_DUMMY_HASH: str | None = None


class DuplicateUserError(Exception):
    """Raised when registering an email that already exists locally."""


def enabled() -> bool:
    """True only for an explicit ``AUTH_MODE=local`` outside production."""
    return settings.AUTH_MODE.strip().lower() == "local" and not settings.is_production


def _secret() -> str:
    global _ephemeral_secret
    configured = settings.LOCAL_AUTH_SECRET
    if configured:
        if len(configured) < _MIN_SECRET_LENGTH:
            raise RuntimeError(f"LOCAL_AUTH_SECRET must be at least {_MIN_SECRET_LENGTH} characters")
        return configured
    with _ephemeral_lock:
        if _ephemeral_secret is None:
            _ephemeral_secret = secrets.token_urlsafe(48)
            print(
                "[local_auth] LOCAL_AUTH_SECRET is blank: using a random per-process secret; "
                "local sessions end when the API restarts.",
                file=sys.stderr,
            )
        return _ephemeral_secret


# --------------------------------------------------------------------------- #
# Password hashing — PBKDF2-HMAC-SHA256 from the standard library.
# Stored format: "pbkdf2_sha256$<iterations>$<salt_hex>$<hash_hex>".
# --------------------------------------------------------------------------- #
def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${salt.hex()}${digest.hex()}"


def burn_password_check(password: str) -> None:
    """Spend the same PBKDF2 work as a real check (used for unknown emails)."""
    global _DUMMY_HASH
    if _DUMMY_HASH is None:
        _DUMMY_HASH = hash_password(secrets.token_urlsafe(16))
    verify_password(password, _DUMMY_HASH)


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        return False
    try:
        algo, iterations, salt_hex, hash_hex = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), bytes.fromhex(salt_hex), int(iterations)
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(digest.hex(), hash_hex)


# --------------------------------------------------------------------------- #
# Token issue / verify (HS256, signed with the local secret).
# --------------------------------------------------------------------------- #
def _encode(claims: dict) -> str:
    return jwt.encode(claims, _secret(), algorithm="HS256")


def issue_tokens(user_id: str, email: str) -> tuple[str, str]:
    now = int(time.time())
    base = {
        "sub": str(user_id),
        "email": email,
        "aud": LOCAL_AUDIENCE,
        "iss": LOCAL_ISSUER,
        "role": "authenticated",
    }
    access = _encode({**base, "iat": now, "exp": now + _ACCESS_TTL_SECONDS})
    refresh = _encode({**base, "typ": "refresh", "iat": now, "exp": now + _REFRESH_TTL_SECONDS})
    return access, refresh


def decode_token(token: str) -> dict:
    """Verify a locally-issued token. Raises ``jwt`` exceptions on failure."""
    return jwt.decode(
        token,
        key=_secret(),
        algorithms=["HS256"],
        audience=LOCAL_AUDIENCE,
        issuer=LOCAL_ISSUER,
        options={"require": REQUIRED_CLAIMS},
    )


def decode_refresh(token: str) -> dict:
    payload = decode_token(token)
    if payload.get("typ") != "refresh":
        raise jwt.InvalidTokenError("Not a refresh token")
    return payload


# --------------------------------------------------------------------------- #
# User store (local Postgres via the shared asyncpg pool).
# --------------------------------------------------------------------------- #
async def _pool():
    pool = await ensure_pool()
    if pool is None:
        raise RuntimeError(
            "Local auth needs a database connection but the pool is unavailable. "
            "Check DATABASE_URL and that local Postgres is running."
        )
    return pool


async def get_user_by_email(email: str) -> dict | None:
    pool = await _pool()
    row = await pool.fetchrow(
        "SELECT id, email, password_hash FROM users WHERE lower(email) = lower($1)",
        email,
    )
    return dict(row) if row else None


async def create_user(email: str, password: str) -> dict:
    pool = await _pool()
    user_id = str(uuid.uuid4())
    try:
        row = await pool.fetchrow(
            "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3) "
            "RETURNING id, email",
            user_id,
            email,
            hash_password(password),
        )
    except Exception as exc:  # asyncpg.UniqueViolationError et al.
        if "unique" in str(exc).lower() or "duplicate" in str(exc).lower():
            raise DuplicateUserError(email) from exc
        raise
    return {"id": str(row["id"]), "email": row["email"]}


async def get_user_by_id(user_id: str) -> dict | None:
    pool = await _pool()
    row = await pool.fetchrow(
        "SELECT id, email, password_hash FROM users WHERE id = $1",
        user_id,
    )
    return dict(row) if row else None


async def update_password(user_id: str, new_password: str) -> None:
    pool = await _pool()
    await pool.execute(
        "UPDATE users SET password_hash = $2 WHERE id = $1",
        user_id,
        hash_password(new_password),
    )


_RESET_TTL_SECONDS = 30 * 60


def issue_reset_token(user_id: str, email: str) -> str:
    now = int(time.time())
    return _encode({
        "sub": str(user_id),
        "email": email,
        "aud": LOCAL_AUDIENCE,
        "iss": LOCAL_ISSUER,
        "typ": "reset",
        "iat": now,
        "exp": now + _RESET_TTL_SECONDS,
    })


def decode_reset(token: str) -> dict:
    payload = decode_token(token)
    if payload.get("typ") != "reset":
        raise jwt.InvalidTokenError("Not a reset token")
    return payload
