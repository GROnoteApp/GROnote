-- Reconcile production cron definitions with the bounded retention policy.
-- Earlier cleanup jobs can still be installed with unbounded DELETE statements;
-- replace them explicitly so every scheduled run is limited to 500 rows.
do $migration$
begin
  if exists (
    select 1 from cron.job
    where jobname = 'cleanup-pg-net-response-archive'
  ) then
    perform cron.unschedule('cleanup-pg-net-response-archive');
  end if;

  perform cron.schedule(
    'cleanup-pg-net-response-archive',
    '*/15 * * * *',
    $command$
      with stale_responses as (
        select response.ctid
        from private.pg_net_http_response_archive as response
        where response.created < pg_catalog.now() - interval '7 days'
        order by response.created asc
        limit 500
        for update skip locked
      )
      delete from private.pg_net_http_response_archive as response
      using stale_responses
      where response.ctid = stale_responses.ctid;
    $command$
  );

  if exists (
    select 1 from cron.job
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
        for update skip locked
      )
      delete from cron.job_run_details as details
      using stale_runs
      where details.runid = stale_runs.runid;
    $command$
  );
end
$migration$;
