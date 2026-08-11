"""Local development authentication (no Supabase).

Active only when ``SUPABASE_URL`` is empty. Stores users with PBKDF2-hashed
passwords (stdlib ``hashlib`` — no extra dependency) in the local Postgres
``users`` table and issues/verifies HS256 JWTs signed with a local secret.
Production (``SUPABASE_URL`` set) never touches any of this — the router and
token verifier branch on :func:`enabled` and keep using Supabase GoTrue.
"""

from __future__ import annotations

import hashlib
import hmac
import os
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
# Used only when SUPABASE_JWT_SECRET is left blank, so local dev works with zero
# config. Not a secret worth protecting — local tokens never leave the machine.
_DEV_FALLBACK_SECRET = "timeora-local-dev-secret-change-me"


class DuplicateUserError(Exception):
    """Raised when registering an email that already exists locally."""


def enabled() -> bool:
    """True when the app should use local auth instead of Supabase GoTrue."""
    return not settings.SUPABASE_URL


def _secret() -> str:
    return settings.SUPABASE_JWT_SECRET or _DEV_FALLBACK_SECRET


# --------------------------------------------------------------------------- #
# Password hashing — PBKDF2-HMAC-SHA256 from the standard library.
# Stored format: "pbkdf2_sha256$<iterations>$<salt_hex>$<hash_hex>".
# --------------------------------------------------------------------------- #
def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${salt.hex()}${digest.hex()}"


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
