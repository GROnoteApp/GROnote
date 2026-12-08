-- Require privileged administrator API requests to belong to a live Auth session.
-- Supabase validates access-token signatures independently of session revocation;
-- the session row is the authoritative check for sign-out and revoked sessions.
create or replace function public.gronote_admin_session_is_active(
  p_user_id uuid,
  p_session_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from auth.users u
    join auth.sessions s on s.user_id = u.id
    where u.id = p_user_id
      and u.email_confirmed_at is not null
      and s.id = p_session_id
      and (s.not_after is null or s.not_after > now())
  );
$function$;

revoke all on function public.gronote_admin_session_is_active(uuid, uuid) from public, anon, authenticated;
grant execute on function public.gronote_admin_session_is_active(uuid, uuid) to service_role;
