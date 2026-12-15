-- Mirror of supabase/migrations/20261215110000_recurrence_exceptions.sql.
ALTER TABLE events ADD COLUMN IF NOT EXISTS recurrence_until DATE DEFAULT NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS recurrence_exdates DATE[] NOT NULL DEFAULT '{}';
