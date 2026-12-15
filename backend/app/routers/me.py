"""Endpoints about the signed-in user (preferences)."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app import data_access
from app.auth import get_current_user
from app.models import UserPreferences
from app.rate_limit import MINUTE, enforce

router = APIRouter()


@router.get("/me/preferences", response_model=UserPreferences)
async def get_preferences(user: dict = Depends(get_current_user)):
    return UserPreferences(**await data_access.get_preferences(user["id"]))


@router.put("/me/preferences", response_model=UserPreferences)
async def put_preferences(body: UserPreferences, user: dict = Depends(get_current_user)):
    """Partial update: only the fields present in the body change."""
    enforce(f"preferences:{user['id']}", 30, MINUTE, "Too many preference updates")
    changes = body.model_dump(exclude_unset=True)
    saved = await data_access.save_preferences(user["id"], user.get("email", ""), changes)
    return UserPreferences(**saved)
