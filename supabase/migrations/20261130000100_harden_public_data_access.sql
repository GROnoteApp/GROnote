-- Harden exposed application tables and function privileges.
revoke all on table public.plants, public.plant_logs, public.feed_reminders, public.user_plant_locations,
  public.gronote_usernames, public.govee_sensor_readings, public.feed_email_templates
  from anon, authenticated;

grant select, insert, update, delete on table public.plants, public.plant_logs,
  public.feed_reminders, public.user_plant_locations to authenticated;

revoke all on table public.gronote_usernames, public.govee_sensor_readings,
  public.feed_email_templates from anon, authenticated;

-- The invoker-scoped username RPC needs these grants; RLS still limits each row to its owner.
grant select, insert, update on table public.gronote_usernames to authenticated;

revoke all on all sequences in schema public from anon, authenticated;

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.trg_set_updated_at() from public, anon, authenticated;

alter function public.set_updated_at() set search_path = '';
alter function public.trg_set_updated_at() set search_path = '';

revoke all on function public.gronote_claim_username(text) from public, anon;
grant execute on function public.gronote_claim_username(text) to authenticated;
