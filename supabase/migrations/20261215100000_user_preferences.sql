-- Account-level preferences so timezone, language, default duration and
-- working hours follow the user across devices (they lived in localStorage).
CREATE TABLE IF NOT EXISTS public.user_preferences (
    user_id           UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    timezone          TEXT,
    locale            TEXT,
    default_duration  INTEGER,
    work_start        TIME,
    work_end          TIME,
    updated_at        TIMESTAMPTZ DEFAULT NOW()
);

-- Only the API (service role) touches this table.
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_preferences FROM anon, authenticated;
