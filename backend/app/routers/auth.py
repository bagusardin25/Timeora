import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials

from app.auth import get_current_user, security
from app.config import settings
from app import data_access, local_auth
from app.rate_limit import HOUR, MINUTE, client_ip, enforce
from app.models import (
    AuthResponse,
    ChangePasswordRequest,
    LoginRequest,
    LoginResponse,
    RefreshRequest,
    RefreshResponse,
    RegisterRequest,
)

router = APIRouter()
AUTH_PROVIDER_TIMEOUT = httpx.Timeout(8.0, connect=3.0)

# Brute force / credential stuffing: per-account limits hold even when an
# attacker rotates IPs; per-IP limits slow down spraying across accounts.
LOGIN_PER_ACCOUNT = (10, 15 * MINUTE)
LOGIN_PER_IP = (30, 5 * MINUTE)
REGISTER_PER_IP = (5, HOUR)
REFRESH_PER_IP = (120, 5 * MINUTE)


def _limit_login(request: Request, email: str) -> None:
    enforce(f"login:ip:{client_ip(request)}", *LOGIN_PER_IP, "Too many sign-in attempts")
    enforce(f"login:acct:{email.strip().lower()}", *LOGIN_PER_ACCOUNT, "Too many sign-in attempts")


def _raise_if_provider_throttled(resp: httpx.Response) -> None:
    """Pass GoTrue rate limiting through instead of reporting bad credentials."""
    if resp.status_code == 429:
        retry_after = resp.headers.get("retry-after", "60")
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Authentication is temporarily rate limited. Please try again shortly.",
            headers={"Retry-After": retry_after},
        )


def _supabase_headers() -> dict[str, str]:
    return {
        "apikey": settings.SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }


async def _ensure_user_row(user_id: str, email: str) -> None:
    try:
        await data_access.upsert_user(user_id, email)
    except Exception as exc:
        print(f"[auth] skipped user mirror upsert for {user_id}: {exc}")


async def _post_supabase(url: str, payload: dict) -> httpx.Response:
    try:
        async with httpx.AsyncClient(
            timeout=AUTH_PROVIDER_TIMEOUT,
            trust_env=False,
        ) as client:
            return await client.post(
                url,
                json=payload,
                headers=_supabase_headers(),
            )
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Authentication provider timed out",
        ) from exc
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Authentication provider unavailable",
        ) from exc


# --------------------------------------------------------------------------- #
# Local dev auth (SUPABASE_URL empty). Mirrors the data layer's Supabase-or-
# direct-Postgres switch: no Supabase calls, tokens issued/verified locally.
# --------------------------------------------------------------------------- #
async def _register_local(body: RegisterRequest) -> AuthResponse:
    if await local_auth.get_user_by_email(body.email):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")
    try:
        user = await local_auth.create_user(body.email, body.password)
    except local_auth.DuplicateUserError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered") from exc
    access, refresh = local_auth.issue_tokens(user["id"], user["email"])
    return AuthResponse(access_token=access, refresh_token=refresh)


async def _login_local(body: LoginRequest) -> LoginResponse:
    user = await local_auth.get_user_by_email(body.email)
    if not user:
        local_auth.burn_password_check(body.password)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    if not local_auth.verify_password(body.password, user.get("password_hash")):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    access, refresh = local_auth.issue_tokens(user["id"], user["email"])
    return LoginResponse(access_token=access, refresh_token=refresh)


async def _refresh_local(body: RefreshRequest) -> RefreshResponse:
    try:
        payload = local_auth.decode_refresh(body.refresh_token)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Could not refresh session") from exc
    access, refresh = local_auth.issue_tokens(payload["sub"], payload.get("email", ""))
    return RefreshResponse(access_token=access, refresh_token=refresh)


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def register(body: RegisterRequest, request: Request):
    enforce(f"register:ip:{client_ip(request)}", *REGISTER_PER_IP, "Too many sign-up attempts")
    if local_auth.enabled():
        return await _register_local(body)
    url = f"{settings.SUPABASE_URL}/auth/v1/admin/users"
    payload = {
        "email": body.email,
        "password": body.password,
        "email_confirm": True,
    }
    if body.name:
        # Lands in the JWT's user_metadata, which the web app reads for display.
        payload["user_metadata"] = {"full_name": body.name}

    resp = await _post_supabase(url, payload)
    _raise_if_provider_throttled(resp)

    if resp.status_code not in (200, 201):
        provider_detail = ""
        try:
            err = resp.json()
            for field in ("msg", "error_description", "message"):
                if isinstance(err.get(field), str):
                    provider_detail = err[field]
                    break
        except Exception:
            pass
        # Never echo provider internals to the client; keep them in the logs.
        print(f"[auth] register rejected by provider: HTTP {resp.status_code} {provider_detail[:200]}")
        if resp.status_code == 422 or "already" in provider_detail.lower():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")
        if "password" in provider_detail.lower():
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password does not meet requirements")
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Registration failed")

    data = resp.json()
    user = data.get("user") or data
    user_id = user.get("id")
    email = user.get("email", body.email)

    if user_id:
        await _ensure_user_row(user_id, email)

    login_url = f"{settings.SUPABASE_URL}/auth/v1/token?grant_type=password"
    login_resp = await _post_supabase(
        login_url,
        {"email": body.email, "password": body.password},
    )

    if login_resp.status_code == 200:
        login_data = login_resp.json()
        return AuthResponse(
            access_token=login_data["access_token"],
            refresh_token=login_data.get("refresh_token"),
        )

    return AuthResponse(
        message="Account created. Please sign in with your new credentials."
    )


@router.post("/login", response_model=LoginResponse)
async def login(body: LoginRequest, request: Request):
    _limit_login(request, body.email)
    if local_auth.enabled():
        return await _login_local(body)
    url = f"{settings.SUPABASE_URL}/auth/v1/token?grant_type=password"
    payload = {"email": body.email, "password": body.password}

    resp = await _post_supabase(url, payload)
    _raise_if_provider_throttled(resp)

    if resp.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials",
        )

    data = resp.json()
    user_id = data["user"]["id"]
    email = data["user"]["email"]

    await _ensure_user_row(user_id, email)

    return LoginResponse(
        access_token=data["access_token"],
        refresh_token=data.get("refresh_token"),
    )


@router.post("/refresh", response_model=RefreshResponse)
async def refresh_session(body: RefreshRequest, request: Request):
    """Refresh an expired session using a Supabase refresh token."""
    enforce(f"refresh:ip:{client_ip(request)}", *REFRESH_PER_IP, "Too many session refreshes")
    if local_auth.enabled():
        return await _refresh_local(body)
    url = f"{settings.SUPABASE_URL}/auth/v1/token?grant_type=refresh_token"
    resp = await _post_supabase(url, {"refresh_token": body.refresh_token})
    _raise_if_provider_throttled(resp)

    if resp.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not refresh session",
        )

    data = resp.json()
    return RefreshResponse(
        access_token=data["access_token"],
        refresh_token=data.get("refresh_token"),
    )


async def _supabase_user_call(method: str, url: str, access_token: str | None = None) -> httpx.Response:
    headers = _supabase_headers()
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"
    try:
        async with httpx.AsyncClient(timeout=AUTH_PROVIDER_TIMEOUT, trust_env=False) as client:
            return await client.request(method, url, headers=headers)
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Authentication provider unavailable",
        ) from exc


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    user: dict = Depends(get_current_user),
):
    """Revoke every refresh token of this user (sign out everywhere)."""
    if not local_auth.enabled():
        url = f"{settings.SUPABASE_URL}/auth/v1/logout?scope=global"
        resp = await _supabase_user_call("POST", url, access_token=credentials.credentials)
        if resp.status_code not in (200, 204, 401, 404):
            print(f"[auth] logout failed for {user['id']}: HTTP {resp.status_code}")
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Could not sign out")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(user: dict = Depends(get_current_user)):
    """Permanently delete the account and all of its data (right to erasure).

    Data goes first: if removing the auth user then fails, the account is
    empty and a retry finishes the job, rather than leaving orphaned data
    nobody can reach.
    """
    enforce(f"delete-account:{user['id']}", 5, HOUR, "Too many account deletion attempts")
    await data_access.delete_user_data(user["id"])
    if not local_auth.enabled():
        url = f"{settings.SUPABASE_URL}/auth/v1/admin/users/{user['id']}"
        resp = await _supabase_user_call("DELETE", url)
        if resp.status_code not in (200, 204, 404):
            print(f"[auth] auth-user deletion failed for {user['id']}: HTTP {resp.status_code}")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Your data was deleted, but closing the account failed. Please try again.",
            )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    body: ChangePasswordRequest,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    user: dict = Depends(get_current_user),
):
    """Change the password after re-checking the current one.

    A stolen access token alone must not be enough to lock the owner out.
    """
    enforce(f"change-password:{user['id']}", 5, HOUR, "Too many password change attempts")
    if body.new_password == body.current_password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Choose a new password")

    if local_auth.enabled():
        record = await local_auth.get_user_by_id(user["id"])
        if not record or not local_auth.verify_password(body.current_password, record.get("password_hash")):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")
        await local_auth.update_password(user["id"], body.new_password)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    email = user.get("email") or ""
    check = await _post_supabase(
        f"{settings.SUPABASE_URL}/auth/v1/token?grant_type=password",
        {"email": email, "password": body.current_password},
    )
    _raise_if_provider_throttled(check)
    if check.status_code != 200:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")

    headers = {**_supabase_headers(), "Authorization": f"Bearer {credentials.credentials}"}
    try:
        async with httpx.AsyncClient(timeout=AUTH_PROVIDER_TIMEOUT, trust_env=False) as client:
            resp = await client.put(
                f"{settings.SUPABASE_URL}/auth/v1/user",
                json={"password": body.new_password},
                headers=headers,
            )
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Authentication provider unavailable",
        ) from exc
    _raise_if_provider_throttled(resp)
    if resp.status_code != 200:
        print(f"[auth] password change rejected for {user['id']}: HTTP {resp.status_code}")
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password does not meet requirements")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
