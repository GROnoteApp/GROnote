-- PostgREST calls from service-role Edge Functions use the exposed public schema.
-- Keep this wrapper callable only by service_role; it reveals no MFA state to users.
create or replace function public.gronote_user_has_verified_mfa(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.gronote_user_has_verified_mfa(p_user_id);
$function$;
revoke all on function public.gronote_user_has_verified_mfa(uuid) from public, anon, authenticated;
grant execute on function public.gronote_user_has_verified_mfa(uuid) to service_role;
