-- Enforce Supabase Auth session expiry at the database boundary.
-- Auth retains expired session rows temporarily for operational recovery, so
-- existence alone is not sufficient when time-boxed or inactivity expiry is enabled.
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

  if not exists (
    select 1
    from auth.users u
    where u.id = v_user_id
      and u.email_confirmed_at is not null
  ) then
    return false;
  end if;

  begin
    v_session_id := nullif(v_claims ->> 'session_id', '')::uuid;
  exception
    when invalid_text_representation then
      return false;
  end;

  if v_session_id is null then
    return false;
  end if;

  if not exists (
    select 1
    from auth.sessions s
    where s.id = v_session_id
      and s.user_id = v_user_id
      and (s.not_after is null or s.not_after > now())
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

revoke all on function private.gronote_session_security_ok() from public, anon, service_role;
grant execute on function private.gronote_session_security_ok() to authenticated;
