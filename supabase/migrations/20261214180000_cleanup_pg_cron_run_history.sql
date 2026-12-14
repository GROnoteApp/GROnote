-- Supabase pg_cron does not automatically prune execution history. Keep a
-- bounded seven-day operational window to prevent unbounded database growth.
-- The cleanup runs daily and is safe to reapply if this migration is rerun.
do $migration$
begin
  if exists (
    select 1
    from cron.job
    where jobname = 'cleanup-cron-job-run-details'
  ) then
    perform cron.unschedule('cleanup-cron-job-run-details');
  end if;

  perform cron.schedule(
    'cleanup-cron-job-run-details',
    '0 3 * * *',
    $command$
      delete from cron.job_run_details
      where end_time < pg_catalog.now() - interval '7 days';
    $command$
  );
end
$migration$;
