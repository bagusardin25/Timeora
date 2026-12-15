import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import cors_origins, settings, validate_settings
from app.database import close_pool, init_pool
from app.http_client import close_http_clients
from app.middleware import BodySizeLimitMiddleware, SecurityHeadersMiddleware
from app.routers import (
    analytics,
    assistant,
    auth,
    events,
    export,
    health,
    integrations,
    me,
    parse,
)


@asynccontextmanager
async def lifespan(_app):
    # Refuse to serve with an unsafe configuration (e.g. local auth in production).
    for warning in validate_settings():
        print(f"[config] warning: {warning}")
    await init_pool()
    # Prefetch Supabase JWKS off the request path (ES256 verify uses blocking I/O).
    from app.auth import warm_jwks_cache

    await asyncio.to_thread(warm_jwks_cache)
    yield
    await close_http_clients()
    await close_pool()


_docs_enabled = not settings.is_production

app = FastAPI(
    title="Timeora API",
    version="2.0.0",
    description="Your Intelligent Time Companion",
    lifespan=lifespan,
    docs_url="/docs" if _docs_enabled else None,
    redoc_url="/redoc" if _docs_enabled else None,
    openapi_url="/openapi.json" if _docs_enabled else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Accept-Language", "X-Timezone"],
)
# Added last = outermost: size limits apply before CORS or routing do any work.
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(BodySizeLimitMiddleware)

app.include_router(health.router, prefix="/api", tags=["health"])
app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(events.router, prefix="/api/events", tags=["events"])
app.include_router(parse.router, prefix="/api", tags=["parse"])
app.include_router(assistant.router, prefix="/api", tags=["assistant"])
app.include_router(analytics.router, prefix="/api", tags=["analytics"])
app.include_router(export.router, prefix="/api", tags=["export"])
app.include_router(integrations.router, prefix="/api", tags=["integrations"])
app.include_router(me.router, prefix="/api", tags=["me"])


@app.get("/")
def root():
    return {"name": "Timeora API", "version": "2.0.0", "status": "running"}
