-- Recurring series can end (recurrence_until) and skip single occurrences
-- (recurrence_exdates), e.g. "cancel only this Monday's standup".
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS recurrence_until DATE DEFAULT NULL;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS recurrence_exdates DATE[] NOT NULL DEFAULT '{}';
