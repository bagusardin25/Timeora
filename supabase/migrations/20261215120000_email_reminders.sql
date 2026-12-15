-- Server-side email reminders.
-- email_reminders: NULL means "on" (the default); FALSE opts the account out.
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS email_reminders BOOLEAN DEFAULT NULL;

-- One row per reminder sent. The primary key is the lock that keeps two API
-- replicas (or an overlapping cron run) from mailing the same reminder twice.
-- fire_at is part of the key so rescheduling an event earns a fresh reminder.
CREATE TABLE IF NOT EXISTS public.reminder_deliveries (
    event_id         UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    occurrence_date  DATE NOT NULL,
    fire_at          TIMESTAMPTZ NOT NULL,
    user_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    created_at       TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (event_id, occurrence_date, fire_at)
);

-- The reminder scan reads only live events that have a reminder set.
CREATE INDEX IF NOT EXISTS idx_events_reminder_scan
    ON public.events (date)
    WHERE reminder_minutes IS NOT NULL AND deleted_at IS NULL;

ALTER TABLE public.reminder_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reminder_deliveries FROM anon, authenticated;
