-- Restored from the already-applied Supabase migration history.
-- Require an active Auth session and AAL2 whenever the account has verified MFA.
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

revoke all on function private.gronote_session_security_ok() from public, anon, authenticated;

do $migration$
declare
  v_table text;
begin
  foreach v_table in array array[
    'plants',
    'plant_logs',
    'user_plant_locations',
    'feed_reminders',
    'gronote_usernames',
    'govee_sensor_readings',
    'feed_email_templates'
  ]
  loop
    execute format(
      'alter table public.%I enable row level security',
      v_table
    );
    execute format(
      'drop policy if exists %I on public.%I',
      'Require active session and enrolled MFA',
      v_table
    );
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (private.gronote_session_security_ok()) with check (private.gronote_session_security_ok())',
      'Require active session and enrolled MFA',
      v_table
    );
  end loop;
end;
$migration$;
