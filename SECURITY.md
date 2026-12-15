# Security

## Reporting a vulnerability

Please report security issues privately through GitHub's **Security → Report a
vulnerability** on this repository, not in public issues. Include steps to
reproduce and the affected endpoint or file. You should get a first reply
within 7 days.

## Production checklist

Set these on the API service (Railway) before serving real users:

| Setting | Value | Why |
|---|---|---|
| `ENVIRONMENT` | `production` | Refuses local auth, requires Supabase settings, hides `/docs`, `/redoc`, `/openapi.json`. The API will not start with an unsafe combination. |
| `AUTH_MODE` | `supabase` (default) | Local auth is opt-in only and refused in production. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | project values | Required in production. The service-role key must never reach the browser. |
| `CORS_ORIGINS` | the exact frontend origin(s), `https://` | Bearer-token API; no wildcard. |
| `INTEGRATION_ENCRYPTION_KEY`, `INTEGRATION_SIGNING_KEY` | long random values, kept stable | Encrypt stored provider tokens and sign webhooks. |

And on Supabase:

- Apply `supabase/migrations/20261215090000_enable_rls_users_events.sql`. Every
  table must have Row Level Security on; the API uses the service role, which
  bypasses RLS, so the anon/publishable key can read nothing.
- Check **Advisors → Security** shows no "RLS disabled" warnings.

## What the API enforces

- **Auth:** Supabase JWTs only (HS256 with the project secret, or ES256/RS256 via
  JWKS); `aud`, `iss`, `exp`, `sub` required; unknown `kid` → 401 with at most one
  JWKS refetch per minute. Every data query is scoped to the token's user id.
- **Abuse limits** (per API process): sign-in 10 / 15 min per account and 30 / 5 min
  per IP, sign-up 5 / hour per IP, AI parsing 20 / min and 300 / day per user,
  calendar writes 120 / min per user, ICS import 10 / hour and 500 events per
  file, notification email 20 / hour per user to at most 10 recipients.
- **Input limits:** 1 MB request bodies (2 MB for ICS upload), bounded string,
  list and object sizes on every model, recurrence expansion capped at 400 days
  per request and 1,000 instances per series.
- **Webhooks:** HTTPS only, public addresses only (no private, loopback,
  link-local or metadata IPs), no redirects, HMAC-SHA256 signatures.
- **Privacy:** account deletion (`DELETE /api/auth/me`) erases all events,
  integrations, webhooks and logs, then the login; logout revokes every session
  of the account. Logs never contain request text, AI output or tokens.

## Known limitations

- Rate-limit counters live in each API process. With more than one replica,
  move them to a shared store (e.g. Redis) or the effective limits multiply.
- The web app keeps tokens in `localStorage`. The CSP restricts where scripts
  can send data, but an HttpOnly refresh-token cookie through the same-origin
  `/backend-api` proxy would remove the remaining exposure.
- Sign-up uses Supabase's admin API with email confirmation skipped. Switching
  to confirmed sign-up (with CAPTCHA) prevents registering other people's
  addresses.
- Postgres TLS is required but the certificate is not verified (`sslmode=require`);
  pin Supabase's CA certificate to verify it.
