from fastapi import APIRouter

from app import data_access

router = APIRouter()


@router.get("/health")
def health():
    # Public endpoint: report readiness only, never hosts or storage topology.
    return {
        "status": "ok",
        "service": "timeora-api",
        "auth": "jwt-signature-verified",
        "db": "connected" if data_access.db_available() else "disconnected",
    }
