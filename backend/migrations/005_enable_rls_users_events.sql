-- Mirror of supabase/migrations/20261215090000_enable_rls_users_events.sql
-- for self-hosted Postgres. RLS is harmless when the API connects as the
-- table owner (owners bypass RLS unless FORCE ROW LEVEL SECURITY is set).

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
