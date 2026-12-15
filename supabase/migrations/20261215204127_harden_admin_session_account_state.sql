-- Privileged administrator requests must stop working when the account is
-- deleted or currently banned, even if a previously issued JWT is still valid.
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
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= pg_catalog.now())
      and s.id = p_session_id
      and (s.not_after is null or s.not_after > pg_catalog.now())
  );
$function$;

revoke all on function public.gronote_admin_session_is_active(uuid, uuid) from public, anon, authenticated;
grant execute on function public.gronote_admin_session_is_active(uuid, uuid) to service_role;
