-- Migration 004: local development auth
-- Adds a password hash column used ONLY when the backend runs in local auth
-- mode (SUPABASE_URL empty). For Supabase deployments this stays NULL and is
-- harmless — GoTrue continues to own credentials.

ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;
