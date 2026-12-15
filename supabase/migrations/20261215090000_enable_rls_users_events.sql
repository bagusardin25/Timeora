-- Close direct PostgREST access to user data.
--
-- events and users were the only public tables without Row Level Security.
-- With Supabase's default grants, anyone holding the project's anon or
-- publishable key (designed to be public) could GET /rest/v1/events?select=*
-- and read, change or delete every user's calendar and email address.
--
-- The Timeora API uses the service-role key, which bypasses RLS, so enabling
-- RLS without any policy blocks anon/authenticated access and changes nothing
-- for the API. Add explicit policies later only if the browser ever needs to
-- query these tables directly.

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

-- Belt and braces: these roles never need table privileges here.
REVOKE ALL ON TABLE public.users FROM anon, authenticated;
REVOKE ALL ON TABLE public.events FROM anon, authenticated;
