-- 034 (fix after the 6d merge): the CMS logo never showed after saving it.
--
-- Cause: 033 created platform_settings and granted SELECT to `authenticated` only. The server reads the logo path with
-- the service role (src/lib/media/platform.ts: one cross-request cache shared by every user, so it cannot use a user's
-- session). 009 gave service_role "all tables" — the tables that existed THEN; later tables get it only through the
-- project's default privileges. A local Supabase stack has those defaults, the production project does not, so in
-- production the read failed ("permission denied for table platform_settings", Vercel logs on /settings and /admins),
-- the shells got no path, and a logo that WAS saved (set_platform_logo succeeded) looked unsaved ("C" mark).
--
-- Fix: SELECT only, for service_role only, on this one table. Writes stay with set_platform_logo / clear_platform_logo
-- (033); anon still has nothing. No data changes. Does not need to run alone. Safe to run again. Run after 033.
--
-- Rollback (puts back the broken 033 state):
--   revoke select on public.platform_settings from service_role;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.platform_settings to service_role;
  end if;
end $$;
