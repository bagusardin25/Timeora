-- Mirror of supabase/migrations/20261215100000_user_preferences.sql.
CREATE TABLE IF NOT EXISTS user_preferences (
    user_id           UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    timezone          TEXT,
    locale            TEXT,
    default_duration  INTEGER,
    work_start        TIME,
    work_end          TIME,
    updated_at        TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
