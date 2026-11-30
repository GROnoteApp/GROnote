-- Rate-limit public-facing Edge Functions without exposing rate-limit records to users.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.edge_rate_limits (
  rate_key text primary key,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts >= 0),
  updated_at timestamptz not null default now()
);
revoke all on table private.edge_rate_limits from public, anon, authenticated;
create or replace function public.consume_edge_rate_limit(
  p_key text, p_max_attempts integer, p_window_seconds integer
)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare
  v_now timestamptz := pg_catalog.now();
  v_attempts integer;
begin
  if p_key is null or pg_catalog.length(p_key) < 8
     or p_max_attempts < 1 or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate limit arguments';
  end if;
  insert into private.edge_rate_limits(rate_key, window_started_at, attempts, updated_at)
  values (pg_catalog.md5(p_key), v_now, 1, v_now)
  on conflict (rate_key) do update
    set window_started_at = case
          when private.edge_rate_limits.window_started_at + pg_catalog.make_interval(secs => p_window_seconds) <= v_now
          then v_now else private.edge_rate_limits.window_started_at end,
        attempts = case
          when private.edge_rate_limits.window_started_at + pg_catalog.make_interval(secs => p_window_seconds) <= v_now
          then 1 else private.edge_rate_limits.attempts + 1 end,
        updated_at = v_now
  returning attempts into v_attempts;
  return v_attempts <= p_max_attempts;
end;
$function$;
revoke all on function public.consume_edge_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_edge_rate_limit(text, integer, integer) to service_role;
