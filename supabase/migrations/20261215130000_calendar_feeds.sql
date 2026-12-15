-- Private calendar subscription links (webcal). One per account; rotating
-- replaces the token, deleting turns the feed off. The token is a 256-bit
-- random capability: anyone with the link can read the calendar, which is
-- the point of a subscription link (same model as Google's secret address).
CREATE TABLE IF NOT EXISTS public.calendar_feeds (
    user_id     UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    token       TEXT NOT NULL UNIQUE,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.calendar_feeds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.calendar_feeds FROM anon, authenticated;
