-- Keep the active-session, verified-email and MFA gate reproducible from Git.
-- This is a forward reconciliation of the already-active production RLS guard.
create or replace function private.gronote_session_security_ok()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
  v_session_id uuid;
  v_claims jsonb;
begin
  v_user_id := auth.uid();
  v_claims := auth.jwt();

  if v_user_id is null then
    return false;
  end if;

  -- Require a verified email before any client session can access GROnote data.
  if not exists (
    select 1
    from auth.users u
    where u.id = v_user_id
      and u.email_confirmed_at is not null
  ) then
    return false;
  end if;

  v_session_id := nullif(v_claims ->> 'session_id', '')::uuid;
  if v_session_id is null then
    return false;
  end if;

  if not exists (
    select 1
    from auth.sessions s
    where s.id = v_session_id
      and s.user_id = v_user_id
  ) then
    return false;
  end if;

  if exists (
    select 1
    from auth.mfa_factors f
    where f.user_id = v_user_id
      and f.status = 'verified'
  ) and coalesce(v_claims ->> 'aal', 'aal1') <> 'aal2' then
    return false;
  end if;

  return true;
end;
$function$;

-- Only authenticated clients need schema usage to evaluate their RLS policy.
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

revoke all on function private.gronote_session_security_ok() from public, anon, service_role;
grant execute on function private.gronote_session_security_ok() to authenticated;

-- Enforce the session/MFA guard as a restrictive policy, so it ANDs with
-- each table's separate owner-scoping policy rather than replacing it.
alter table public.plants enable row level security;
drop policy if exists "Require active session and enrolled MFA" on public.plants;
create policy "Require active session and enrolled MFA" on public.plants
  as restrictive for all to authenticated
  using (private.gronote_session_security_ok())
  with check (private.gronote_session_security_ok());

alter table public.plant_logs enable row level security;
drop policy if exists "Require active session and enrolled MFA" on public.plant_logs;
create policy "Require active session and enrolled MFA" on public.plant_logs
  as restrictive for all to authenticated
  using (private.gronote_session_security_ok())
  with check (private.gronote_session_security_ok());

alter table public.feed_reminders enable row level security;
drop policy if exists "Require active session and enrolled MFA" on public.feed_reminders;
create policy "Require active session and enrolled MFA" on public.feed_reminders
  as restrictive for all to authenticated
  using (private.gronote_session_security_ok())
  with check (private.gronote_session_security_ok());

alter table public.user_plant_locations enable row level security;
drop policy if exists "Require active session and enrolled MFA" on public.user_plant_locations;
create policy "Require active session and enrolled MFA" on public.user_plant_locations
  as restrictive for all to authenticated
  using (private.gronote_session_security_ok())
  with check (private.gronote_session_security_ok());

alter table public.gronote_usernames enable row level security;
drop policy if exists "Require active session and enrolled MFA" on public.gronote_usernames;
create policy "Require active session and enrolled MFA" on public.gronote_usernames
  as restrictive for all to authenticated
  using (private.gronote_session_security_ok())
  with check (private.gronote_session_security_ok());

alter table public.govee_sensor_readings enable row level security;
drop policy if exists "Require active session and enrolled MFA" on public.govee_sensor_readings;
create policy "Require active session and enrolled MFA" on public.govee_sensor_readings
  as restrictive for all to authenticated
  using (private.gronote_session_security_ok())
  with check (private.gronote_session_security_ok());

alter table public.feed_email_templates enable row level security;
drop policy if exists "Require active session and enrolled MFA" on public.feed_email_templates;
create policy "Require active session and enrolled MFA" on public.feed_email_templates
  as restrictive for all to authenticated
  using (private.gronote_session_security_ok())
  with check (private.gronote_session_security_ok());

alter table storage.objects enable row level security;
drop policy if exists "Require active session and enrolled MFA" on storage.objects;
create policy "Require active session and enrolled MFA" on storage.objects
  as restrictive for all to authenticated
  using (private.gronote_session_security_ok())
  with check (private.gronote_session_security_ok());
