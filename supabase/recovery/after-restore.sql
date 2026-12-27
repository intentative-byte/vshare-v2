-- Run once after restoring a backup made with `supabase db dump`.
--
-- That tool leaves out Supabase's own "auth" schema, and with it two triggers
-- of ours on auth.users. Without them everything looks right, but nobody new
-- gets a profile. Safe to run twice.
create or replace trigger on_auth_user_created
after insert on auth.users
for each row execute function app.handle_new_user();

create or replace trigger users_record_conversion
after update on auth.users
for each row execute function app.record_conversion();
