from datetime import date as Date, datetime as DateTime, time as Time
from typing import Literal

from urllib.parse import urlparse

import json

from pydantic import BaseModel, Field, field_validator, model_validator

MAX_JSON_OBJECT_BYTES = 10_000
MAX_EXTERNAL_IDS = 10


def _bounded_json_object(value: dict | None) -> dict | None:
    """Reject free-form objects that would bloat storage or prompts."""
    if value is None:
        return value
    if len(json.dumps(value, default=str)) > MAX_JSON_OBJECT_BYTES:
        raise ValueError(f"object must serialise to at most {MAX_JSON_OBJECT_BYTES} bytes")
    return value


def _bounded_external_ids(value: dict[str, str] | None) -> dict[str, str] | None:
    if value is None:
        return value
    if len(value) > MAX_EXTERNAL_IDS:
        raise ValueError(f"at most {MAX_EXTERNAL_IDS} external ids")
    for key, item in value.items():
        if len(key) > 64 or len(str(item)) > 512:
            raise ValueError("external id keys are at most 64 and values at most 512 characters")
    return value

_KNOWN_CATEGORIES = {
    "meeting",
    "personal",
    "focus",
    "health",
    "social",
    "other",
}


def _normalize_tags(value: list[str] | None) -> list[str] | None:
    if value is None:
        return None
    normalized: list[str] = []
    seen: set[str] = set()
    for raw_tag in value:
        tag = raw_tag.strip()
        if len(tag) > 40:
            raise ValueError("tags are at most 40 characters")
        key = tag.casefold()
        if not tag or key in seen:
            continue
        seen.add(key)
        normalized.append(tag)
    return normalized


def _normalize_category(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip().lower()
    if not normalized:
        return None
    if normalized in _KNOWN_CATEGORIES:
        return normalized
    return "other"


def _normalize_title(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip()
    if not normalized:
        raise ValueError("title cannot be blank")
    return normalized


def _normalize_request_text(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip()
    if not normalized:
        raise ValueError("text cannot be blank")
    return normalized


def _validate_location_url(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip()
    if not normalized:
        return None
    if any(char.isspace() for char in normalized):
        raise ValueError("location_url must use http or https")
    if "://" not in normalized:
        if normalized.startswith("//"):
            normalized = f"https:{normalized}"
        else:
            host = normalized.split("/", 1)[0]
            if "." not in host:
                raise ValueError("location_url must use http or https")
            normalized = f"https://{normalized}"
    parsed = urlparse(normalized)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("location_url must use http or https")
    if parsed.username or parsed.password:
        raise ValueError("location_url must use http or https")
    return normalized


class EventCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    date: Date
    start_time: Time
    duration_minutes: int = Field(..., ge=5, le=1440)
    participants: str = Field("", max_length=1000)
    recurrence_rule: str | None = Field(None, max_length=64)
    category: str | None = Field(None, max_length=50)
    description: str = Field("", max_length=5000)
    location_url: str | None = Field(None, max_length=2048)
    priority: Literal["low", "normal", "important"] = "normal"
    tags: list[str] = Field(default_factory=list, max_length=20)
    reminder_minutes: int | None = Field(None, ge=0, le=10080)
    external_ids: dict[str, str] = Field(default_factory=dict)
    recurrence_until: Date | None = None

    _external_ids = field_validator("external_ids")(_bounded_external_ids)
    _title = field_validator("title")(_normalize_title)
    _location_url = field_validator("location_url")(_validate_location_url)
    _tags = field_validator("tags")(_normalize_tags)
    _category = field_validator("category")(_normalize_category)


class EventUpdate(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=200)
    date: Date | None = None
    start_time: Time | None = None
    duration_minutes: int | None = Field(None, ge=5, le=1440)
    participants: str | None = Field(None, max_length=1000)
    recurrence_rule: str | None = Field(None, max_length=64)
    category: str | None = Field(None, max_length=50)
    description: str | None = Field(None, max_length=5000)
    location_url: str | None = Field(None, max_length=2048)
    priority: Literal["low", "normal", "important"] | None = None
    tags: list[str] | None = Field(None, max_length=20)
    reminder_minutes: int | None = Field(None, ge=0, le=10080)
    recurrence_until: Date | None = None

    _title = field_validator("title")(_normalize_title)
    _location_url = field_validator("location_url")(_validate_location_url)
    _tags = field_validator("tags")(_normalize_tags)
    _category = field_validator("category")(_normalize_category)


class EventResponse(BaseModel):
    id: str
    user_id: str
    title: str
    date: Date
    start_time: Time
    duration_minutes: int
    participants: str
    recurrence_rule: str | None = None
    category: str | None = None
    description: str = ""
    location_url: str | None = None
    priority: Literal["low", "normal", "important"] = "normal"
    tags: list[str] = Field(default_factory=list)
    reminder_minutes: int | None = None
    external_ids: dict[str, str] = Field(default_factory=dict)
    recurrence_until: Date | None = None
    recurrence_exdates: list[Date] = Field(default_factory=list)
    sync_status: str = "not_synced"
    last_synced_at: DateTime | None = None

    _category = field_validator("category")(_normalize_category)


class ParsedEvent(BaseModel):
    title: str
    date: Date
    start_time: Time
    duration_minutes: int = Field(..., ge=5, le=1440)
    participants: str = ""


class ParseRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)

    _text = field_validator("text")(_normalize_request_text)


class ConflictCheckRequest(BaseModel):
    date: Date
    start_time: Time
    duration_minutes: int = Field(..., ge=5, le=1440)


class AlternativeSlot(BaseModel):
    start_time: Time
    duration_minutes: int
    reason: str = ""


class ConflictCheckResponse(BaseModel):
    conflict: bool
    conflicting_event_title: str | None = None
    alternatives: list[AlternativeSlot] = []


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(..., min_length=8, max_length=128)
    name: str | None = Field(None, max_length=100)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str | None) -> str | None:
        cleaned = (value or "").strip()
        return cleaned or None


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=10, max_length=4096)
    new_password: str = Field(..., min_length=8, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class AuthResponse(BaseModel):
    access_token: str | None = None
    refresh_token: str | None = None
    token_type: str = "bearer"
    message: str | None = None
    requires_confirmation: bool = False


class LoginResponse(BaseModel):
    access_token: str
    refresh_token: str | None = None
    token_type: str = "bearer"


class RefreshRequest(BaseModel):
    refresh_token: str = Field(..., min_length=1, max_length=4096)


class RefreshResponse(BaseModel):
    access_token: str
    refresh_token: str | None = None
    token_type: str = "bearer"


class ParseResponseV2(BaseModel):
    """Hybrid AI + fallback parse result."""
    intent: str = "create"
    title: str
    date: Date
    start_time: Time
    duration_minutes: int = Field(60, ge=5, le=1440)
    participants: str = ""
    source: str = "ai"
    start_at: str | None = None
    end_at: str | None = None
    warnings: list[str] = []
    recurrence: str | None = None


class AssistantRequest(BaseModel):
    text: str | None = Field(None, max_length=1000)
    confirm: bool = False
    event_id: str | None = Field(None, max_length=64)
    action: str | None = Field(None, max_length=32)
    new_date: str | None = Field(None, max_length=32)
    new_time: str | None = Field(None, max_length=16)
    selected_event_id: str | None = Field(None, max_length=64)
    context_event_id: str | None = Field(None, max_length=64)
    event_data: dict | None = None

    _text = field_validator("text")(_normalize_request_text)
    _event_data = field_validator("event_data")(_bounded_json_object)


class AssistantResponse(BaseModel):
    intent: str
    result: dict | list | None = None
    message: str
    requires_confirmation: bool = False
    executed: bool = False
    clarification: dict | None = None
    events: list[dict] = Field(default_factory=list)
    suggested_actions: list[str] = Field(default_factory=list)


class InsightAction(BaseModel):
    type: str
    label: str
    description: str


class WeeklyInsight(BaseModel):
    """Weekly analytics summary."""
    hours_per_day: dict[str, float]
    total_hours: float
    deep_work_blocks: list[dict]
    fragmentation_score: float
    suggestion: str
    actions: list[InsightAction] = []


class InsightActionResponse(BaseModel):
    action_type: str
    message: str
    event: EventResponse | None = None


class AvailabilityCell(BaseModel):
    day: str
    hour: int
    score: float
    date: str


class AvailabilitySlot(BaseModel):
    day: str
    start_hour: int
    end_hour: int
    duration_hours: int


class AvailabilityHeatmap(BaseModel):
    days: list[str]
    hours: list[int]
    cells: list[AvailabilityCell]
    best_slots: list[AvailabilitySlot]
    availability_pct: float


WebhookEventType = Literal[
    "event.created",
    "event.updated",
    "event.deleted",
    "event.restored",
]


class WebhookSubscriptionCreate(BaseModel):
    url: str = Field(..., min_length=8, max_length=2048)
    event_types: list[WebhookEventType] = Field(
        default_factory=lambda: [
            "event.created",
            "event.updated",
            "event.deleted",
        ],
        min_length=1,
        max_length=4,
    )
    description: str = Field("", max_length=200)


class WebhookSubscriptionResponse(BaseModel):
    id: str
    url: str
    event_types: list[str]
    description: str = ""
    active: bool = True
    created_at: DateTime | None = None


class WebhookSubscriptionCreated(WebhookSubscriptionResponse):
    signing_secret: str


class IntegrationConnectRequest(BaseModel):
    access_token: str = Field(..., min_length=8, max_length=10000)
    refresh_token: str | None = Field(None, max_length=10000)
    metadata: dict = Field(default_factory=dict)

    _metadata = field_validator("metadata")(_bounded_json_object)


class IntegrationResponse(BaseModel):
    provider: str
    connected: bool
    enabled: bool
    configured: bool = False
    status: str = "available"
    metadata: dict = Field(default_factory=dict)
    updated_at: DateTime | None = None


class IcsImportResult(BaseModel):
    imported: int
    skipped: int
    errors: list[str] = Field(default_factory=list)
    events: list[EventResponse] = Field(default_factory=list)



_HHMM_RE = r"^([01]\d|2[0-3]):[0-5]\d$"


class UserPreferences(BaseModel):
    """Account-level settings; every field optional so partial saves work."""

    timezone: str | None = Field(None, max_length=64)
    locale: Literal["en", "id"] | None = None
    default_duration: int | None = Field(None, ge=5, le=480)
    work_start: str | None = Field(None, pattern=_HHMM_RE)
    work_end: str | None = Field(None, pattern=_HHMM_RE)
    # Email reminders for events that have a reminder set (None = on).
    email_reminders: bool | None = None

    @field_validator("timezone")
    @classmethod
    def _valid_timezone(cls, value: str | None) -> str | None:
        cleaned = (value or "").strip()
        if not cleaned:
            return None
        from zoneinfo import ZoneInfo

        try:
            ZoneInfo(cleaned)
        except Exception as exc:  # noqa: BLE001
            raise ValueError("timezone must be an IANA name such as Asia/Jakarta") from exc
        return cleaned

    @model_validator(mode="after")
    def _working_hours_order(self) -> "UserPreferences":
        if self.work_start and self.work_end and self.work_start >= self.work_end:
            raise ValueError("work_end must be after work_start")
        return self
