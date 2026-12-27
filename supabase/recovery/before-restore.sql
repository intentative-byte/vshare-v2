-- Run once in a brand-new project, BEFORE restoring a backup into it.
--
-- A new Supabase project gives visitors and members full rights on every table
-- and function as it is created. A backup lists what was granted, not what was
-- taken away, so restoring without this step would hand server-only functions
-- to everybody. The restore puts the project's own defaults back at its end.
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
