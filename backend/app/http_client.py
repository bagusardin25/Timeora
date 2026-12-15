"""Shared outbound HTTP clients.

Creating an ``httpx.AsyncClient`` per query meant a fresh TCP + TLS handshake
to Supabase for every database call. One pooled client per event loop keeps
connections alive; keying by loop keeps tests (one loop per ``asyncio.run``)
from reusing a client bound to a closed loop.
"""

from __future__ import annotations

import asyncio
import weakref
from contextlib import asynccontextmanager

import httpx

SUPABASE_TIMEOUT = httpx.Timeout(8.0, connect=3.0)
_LIMITS = httpx.Limits(max_connections=100, max_keepalive_connections=20, keepalive_expiry=30.0)

_clients: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient]" = weakref.WeakKeyDictionary()


def supabase_client() -> httpx.AsyncClient:
    loop = asyncio.get_running_loop()
    client = _clients.get(loop)
    if client is None or getattr(client, "is_closed", False):
        client = httpx.AsyncClient(timeout=SUPABASE_TIMEOUT, limits=_LIMITS, trust_env=False)
        _clients[loop] = client
    return client


@asynccontextmanager
async def pooled_supabase_client():
    """``async with`` form of :func:`supabase_client` that leaves the pool open."""
    yield supabase_client()


async def close_http_clients() -> None:
    loop = asyncio.get_running_loop()
    client = _clients.pop(loop, None)
    if client is not None and not client.is_closed:
        await client.aclose()
