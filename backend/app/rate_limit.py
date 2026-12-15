"""In-process sliding-window rate limiting.

Good for a single API instance (today's Railway deploy). With several replicas
each process keeps its own counters, so the effective limit is multiplied by
the replica count; move the store to Redis before scaling out (see SECURITY.md).
"""

from __future__ import annotations

import math
import threading
import time
from collections import OrderedDict, deque

from fastapi import HTTPException, Request, status

from app.config import settings

MINUTE = 60.0
HOUR = 60 * MINUTE
DAY = 24 * HOUR

_MAX_KEYS = 100_000


class SlidingWindowLimiter:
    def __init__(self, max_keys: int = _MAX_KEYS) -> None:
        self._hits: OrderedDict[str, deque[float]] = OrderedDict()
        self._lock = threading.Lock()
        self._max_keys = max_keys

    def hit(self, key: str, limit: int, window: float, now: float | None = None) -> float | None:
        """Record one hit. Return seconds to wait if over the limit, else None."""
        now = time.monotonic() if now is None else now
        with self._lock:
            hits = self._hits.get(key)
            if hits is None:
                hits = deque()
                self._hits[key] = hits
                if len(self._hits) > self._max_keys:
                    self._hits.popitem(last=False)  # evict the oldest key
            else:
                self._hits.move_to_end(key)
            cutoff = now - window
            while hits and hits[0] <= cutoff:
                hits.popleft()
            if len(hits) >= limit:
                return max(hits[0] + window - now, 0.0)
            hits.append(now)
            return None

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = SlidingWindowLimiter()


def client_ip(request: Request) -> str:
    """Best-effort client IP.

    Behind Vercel's proxy and Railway's edge the left-most X-Forwarded-For
    entry is the browser's address. Direct callers can spoof that header, so
    per-account and per-user limits are what actually bound abuse; per-IP
    limits only slow down spraying.
    """
    forwarded = request.headers.get("x-forwarded-for", "")
    first = forwarded.split(",")[0].strip()
    if first:
        return first[:64]
    return request.client.host if request.client else "unknown"


def enforce(key: str, limit: int, window: float, message: str = "Too many requests") -> None:
    if not settings.RATE_LIMIT_ENABLED:
        return
    retry_after = limiter.hit(key, limit, window)
    if retry_after is not None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"{message}. Try again in {math.ceil(retry_after)} seconds.",
            headers={"Retry-After": str(math.ceil(retry_after))},
        )


def enforce_ai_quota(user_id: str) -> None:
    """Bound paid LLM calls per user (each request may hit two providers)."""
    enforce(f"ai:min:{user_id}", settings.AI_REQUESTS_PER_MINUTE, MINUTE, "AI request limit reached")
    enforce(f"ai:day:{user_id}", settings.AI_REQUESTS_PER_DAY, DAY, "Daily AI request limit reached")


def allow(key: str, limit: int, window: float) -> bool:
    """Non-raising variant for background work (e.g. email quotas)."""
    if not settings.RATE_LIMIT_ENABLED:
        return True
    return limiter.hit(key, limit, window) is None
