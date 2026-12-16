-- Keep future application objects created by the Supabase migration role private by default.
-- Current migrations execute as postgres; existing object grants are unchanged.
alter default privileges for role postgres in schema public
  revoke all on tables from public, anon, authenticated;

alter default privileges for role postgres in schema public
  revoke all on sequences from public, anon, authenticated;

alter default privileges for role postgres in schema public
  revoke all on functions from public, anon, authenticated;
