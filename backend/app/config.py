from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5432/timeora"
    SUPABASE_DB_PASSWORD: str = ""
    SUPABASE_DB_REGION: str = ""

    SUPABASE_URL: str = ""
    SUPABASE_JWT_SECRET: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""

    OPENROUTER_API_KEY: str = ""
    OPENROUTE_API_KEY: str = ""
    OPENROUTER_MODEL: str = "google/gemma-4-31b-it:free"
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o-mini"

    INTEGRATION_ENCRYPTION_KEY: str = ""
    INTEGRATION_SIGNING_KEY: str = ""
    INTEGRATION_DEFAULT_TIMEZONE: str = "Asia/Jakarta"
    INTEGRATION_ALLOW_HTTP_WEBHOOKS: bool = False
    INTEGRATION_WEBHOOK_MAX_PER_USER: int = 10
    INTEGRATION_WEBHOOK_TIMEOUT_SECONDS: float = 10.0
    INTEGRATION_RESEND_API_KEY: str = ""
    INTEGRATION_RESEND_FROM_EMAIL: str = ""
    INTEGRATION_EMAIL_NOTIFICATIONS_ENABLED: bool = False

    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    # "production" turns on fail-closed checks (no local auth, no API docs).
    ENVIRONMENT: str = "development"
    # "supabase" (default) or "local". Local auth is opt-in only, never inferred
    # from a missing SUPABASE_URL, and refused in production.
    AUTH_MODE: str = "supabase"
    # HS256 secret for local auth tokens. Blank -> random per-process secret.
    LOCAL_AUTH_SECRET: str = ""

    # Public URL of the web app, used in password-reset and confirmation links.
    PUBLIC_APP_URL: str = "http://localhost:3000"
    # Require users to confirm their email before signing in (needs SMTP
    # configured in Supabase Auth). Off: accounts are created confirmed.
    AUTH_REQUIRE_EMAIL_CONFIRMATION: bool = False

    # Server-side email reminders for events with a reminder set (uses the
    # Resend settings above). Runs from POST /api/internal/reminders/run
    # (X-Cron-Secret header) and/or an in-process loop every N seconds.
    REMINDERS_ENABLED: bool = False
    REMINDERS_LOOP_SECONDS: int = 0
    REMINDERS_CRON_SECRET: str = ""
    REMINDERS_BATCH_LIMIT: int = 5000

    # Public base URL of this API, used for calendar subscription links
    # (e.g. https://api.example.com). Blank: derived from the request.
    PUBLIC_API_URL: str = ""
    FEED_REQUESTS_PER_HOUR: int = 120

    # Abuse limits (in-process; see app/rate_limit.py).
    RATE_LIMIT_ENABLED: bool = True
    MAX_REQUEST_BYTES: int = 1024 * 1024
    MAX_UPLOAD_BYTES: int = 2 * 1024 * 1024
    MAX_ICS_EVENTS: int = 500
    MAX_EXPAND_RANGE_DAYS: int = 400
    AI_REQUESTS_PER_MINUTE: int = 20
    AI_REQUESTS_PER_DAY: int = 300
    INTEGRATION_EMAIL_MAX_PER_HOUR: int = 20

    @property
    def openrouter_api_key(self) -> str:
        return self.OPENROUTER_API_KEY or self.OPENROUTE_API_KEY

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.strip().lower() in {"production", "prod"}


settings = Settings()


def cors_origins() -> list[str]:
    return [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]


class ConfigurationError(RuntimeError):
    """Raised at startup when the configuration would be unsafe to serve."""


def validate_settings() -> list[str]:
    """Fail closed on unsafe production config; return warnings for dev."""
    warnings: list[str] = []
    mode = settings.AUTH_MODE.strip().lower()
    if mode not in {"supabase", "local"}:
        raise ConfigurationError(f"AUTH_MODE must be 'supabase' or 'local', got {settings.AUTH_MODE!r}")
    if settings.is_production:
        if mode == "local":
            raise ConfigurationError("AUTH_MODE=local is not allowed when ENVIRONMENT=production")
        missing = [
            name
            for name in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY")
            if not getattr(settings, name)
        ]
        if missing:
            raise ConfigurationError(f"Missing required production settings: {', '.join(missing)}")
        if any(o.startswith("http://") and "localhost" not in o for o in cors_origins()):
            warnings.append("CORS_ORIGINS contains a non-HTTPS origin")
    elif mode == "supabase" and not settings.SUPABASE_URL:
        warnings.append("AUTH_MODE=supabase but SUPABASE_URL is empty: set AUTH_MODE=local for local dev")
    if settings.REMINDERS_ENABLED and not (
        settings.INTEGRATION_RESEND_API_KEY and settings.INTEGRATION_RESEND_FROM_EMAIL
    ):
        warnings.append("REMINDERS_ENABLED but Resend is not configured: no reminder emails will be sent")
    return warnings
