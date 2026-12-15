-- Keep the private Edge Function rate-limit table bounded.
-- The longest configured rate-limit window is 24 hours, so retaining rows for
-- 48 hours ensures an active bucket is never removed by this cleanup.
do $migration$
begin
  if exists (
    select 1
    from cron.job
    where jobname = 'cleanup-expired-edge-rate-limits'
  ) then
    perform cron.unschedule('cleanup-expired-edge-rate-limits');
  end if;

  perform cron.schedule(
    'cleanup-expired-edge-rate-limits',
    '15 4 * * *',
    $command$
      delete from private.edge_rate_limits
      where updated_at < pg_catalog.now() - interval '2 days';
    $command$
  );
end
$migration$;
