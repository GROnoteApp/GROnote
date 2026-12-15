-- Sample stale-bucket cleanup so normal rate-limit requests do not all
-- perform an expiry-index scan. The cleanup remains bounded and opportunistic.
create or replace function public.consume_edge_rate_limit(
  p_key text, p_max_attempts integer, p_window_seconds integer
)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare
  v_now timestamptz := pg_catalog.now();
  v_attempts integer;
begin
  if p_key is null
     or pg_catalog.length(p_key) < 8
     or pg_catalog.length(p_key) > 128
     or p_max_attempts is null
     or p_max_attempts < 1
     or p_max_attempts > 10000
     or p_window_seconds is null
     or p_window_seconds < 1
     or p_window_seconds > 86400 then
    raise exception 'Invalid rate limit arguments';
  end if;

  -- Run the bounded cleanup on approximately 1% of calls. This keeps stale
  -- rows reclaimable while avoiding an index scan on every authenticated or
  -- unauthenticated request that consults the rate limiter.
  if pg_catalog.random() < 0.01 then
    with stale_buckets as (
      select rate_key
      from private.edge_rate_limits
      where updated_at < v_now - pg_catalog.make_interval(days => 1)
      order by updated_at
      limit 100
      for update skip locked
    )
    delete from private.edge_rate_limits as limits
    using stale_buckets
    where limits.rate_key = stale_buckets.rate_key;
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
