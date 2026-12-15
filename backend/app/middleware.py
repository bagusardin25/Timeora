"""ASGI middleware: request-size limits and API response headers."""

from __future__ import annotations

import json

from app.config import settings

UPLOAD_PATHS = ("/api/events/import-ics",)

SECURITY_HEADERS = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
    (b"cross-origin-resource-policy", b"same-site"),
]
# Per-user JSON must never be stored by browsers, CDNs or proxies.
NO_STORE = (b"cache-control", b"no-store")


async def _send_413(send, limit: int) -> None:
    body = json.dumps({"detail": f"Request body exceeds {limit} bytes"}).encode()
    await send(
        {
            "type": "http.response.start",
            "status": 413,
            "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())],
        }
    )
    await send({"type": "http.response.body", "body": body})


class BodySizeLimitMiddleware:
    """Reject bodies over the limit before FastAPI buffers or parses them.

    FastAPI reads and parses the body before auth dependencies run, so without
    this an unauthenticated multi-GB request is held in memory.
    """

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope.get("path", "")
        limit = settings.MAX_UPLOAD_BYTES if path.startswith(UPLOAD_PATHS) else settings.MAX_REQUEST_BYTES

        for name, value in scope.get("headers", []):
            if name == b"content-length":
                try:
                    declared = int(value)
                except ValueError:
                    return await _send_413(send, limit)
                if declared > limit:
                    return await _send_413(send, limit)

        received = 0
        response_started = False
        rejected = False

        async def limited_receive():
            # Chunked bodies have no Content-Length: count as they stream in.
            # FastAPI swallows exceptions raised while it reads the body, so
            # answer 413 here and tell the app the client went away instead.
            nonlocal received, response_started, rejected
            if rejected:
                return {"type": "http.disconnect"}
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    rejected = True
                    if not response_started:
                        response_started = True
                        await _send_413(send, limit)
                    return {"type": "http.disconnect"}
            return message

        async def tracking_send(message):
            nonlocal response_started
            if rejected:
                return  # the 413 is already on the wire
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, limited_receive, tracking_send)
        except Exception:
            if not rejected:
                raise


class SecurityHeadersMiddleware:
    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        is_api = scope.get("path", "").startswith("/api/")

        async def with_headers(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                present = {name.lower() for name, _ in headers}
                for name, value in SECURITY_HEADERS:
                    if name not in present:
                        headers.append((name, value))
                if is_api and b"cache-control" not in present:
                    headers.append(NO_STORE)
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, with_headers)
