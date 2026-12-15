-- Keep seven days of pg_cron diagnostics while draining expired history in
-- bounded batches. Frequent small runs avoid a single unbounded delete during
-- maintenance and still catch up safely after a backlog.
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
    '*/15 * * * *',
    $command$
      with stale_runs as (
        select details.runid
        from cron.job_run_details as details
        where details.end_time < pg_catalog.now() - interval '7 days'
        order by details.end_time asc
        limit 500
      )
      delete from cron.job_run_details as details
      using stale_runs
      where details.runid = stale_runs.runid;
    $command$
  );
end
$migration$;
