"""Endpoints for schedulers, not for browsers."""

from __future__ import annotations

import hmac

from fastapi import APIRouter, Header, HTTPException

from app.config import settings
from app.core.reminders import run_due_reminders

router = APIRouter(prefix="/api/internal", tags=["internal"], include_in_schema=False)


@router.post("/reminders/run")
async def run_reminders(x_cron_secret: str = Header(default="")) -> dict[str, int]:
    """Send due email reminders. Call every minute from a cron job."""
    secret = settings.REMINDERS_CRON_SECRET
    # Unconfigured or wrong secret: look like there is nothing here.
    if not secret or not hmac.compare_digest(x_cron_secret.encode(), secret.encode()):
        raise HTTPException(status_code=404, detail="Not Found")
    return await run_due_reminders()
