# Deploying Timeora

Runbook for the production setup: web on Vercel, API on Railway, data and auth on Supabase. Values belong in each platform's secret settings, never in the repository.

## 1. Database migrations (Supabase)

Apply the files in `supabase/migrations/` in filename order. All of them are idempotent (`IF NOT EXISTS`).

| Migration | Adds |
| --- | --- |
| `20261215090000_enable_rls_users_events` | Row-level security on `users` and `events` (API uses the service role) |
| `20261215100000_user_preferences` | Account preferences (timezone, language, working hours) |
| `20261215110000_recurrence_exceptions` | Series end date and skipped occurrences |
| `20261215120000_email_reminders` | Email reminder opt-out and the delivery log that prevents double sends |
| `20261215130000_calendar_feeds` | Private calendar subscription links |

Local Postgres (`AUTH_MODE=local`) uses the same changes from `backend/migrations/`.

Code from these releases runs before the migrations do: new columns are only written when a value is set. Features that need a new table (preferences, reminders, subscription links) return errors until it exists.

## 2. API (Railway)

Required:

| Variable | Notes |
| --- | --- |
| `ENVIRONMENT=production` | Turns on fail-closed checks: no local auth, no API docs |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` | |
| `CORS_ORIGINS` | The web app's https origin(s), comma-separated |
| `PUBLIC_APP_URL` | Web app URL, used in password-reset and confirmation links |
| `PUBLIC_API_URL` | This API's public https URL, used in calendar subscription links |
| `OPENROUTER_API_KEY` or `OPENAI_API_KEY` | AI parsing and assistant. Prefer providers/models with no data retention: prompts contain calendar data |
| `INTEGRATION_ENCRYPTION_KEY`, `INTEGRATION_SIGNING_KEY` | Long random strings; needed for webhooks |

Email (password reset uses Supabase SMTP; everything below uses Resend):

| Variable | Notes |
| --- | --- |
| `INTEGRATION_RESEND_API_KEY`, `INTEGRATION_RESEND_FROM_EMAIL` | Sender must be a verified Resend domain |
| `INTEGRATION_EMAIL_NOTIFICATIONS_ENABLED=true` | Optional: mail participants when events change |
| `REMINDERS_ENABLED=true` | Email reminders for events that have a reminder |
| `REMINDERS_LOOP_SECONDS=60` | Run reminders inside the API. Safe with several replicas: every reminder is claimed once in the database |
| `REMINDERS_CRON_SECRET` | Alternative to the loop: call `POST /api/internal/reminders/run` every minute with header `X-Cron-Secret` |
| `AUTH_REQUIRE_EMAIL_CONFIRMATION=true` | Optional; needs Supabase SMTP |

Rate limits are kept in process memory. With more than one API replica, each replica counts separately: move them to Redis before scaling out.

## 3. Supabase Auth

- **URL configuration**: set the site URL to the web app, and add `<web app>/reset-password` and `<web app>/login` to the redirect allow-list.
- **SMTP**: configure a custom SMTP sender. The built-in sender is heavily rate limited, so password-reset and confirmation emails fail under real load.

## 4. Web app (Vercel)

| Variable | Notes |
| --- | --- |
| `API_PROXY_TARGET` | The API's URL; the app proxies `/backend-api/*` to it |
| `NEXT_PUBLIC_SITE_URL` | Canonical site URL for metadata; must match the production domain |

## 5. After deploying

- Sign up and finish onboarding, then confirm the settings show up on a second device.
- Request a password reset and follow the email link.
- Create an event with a reminder a few minutes ahead and wait for the email.
- Create a subscription link (Integrations), add it to Google Calendar, and check that events appear. Google refreshes subscribed calendars on its own schedule, which can take hours.
