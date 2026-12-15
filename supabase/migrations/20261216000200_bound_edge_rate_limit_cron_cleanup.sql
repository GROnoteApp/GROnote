-- Replace the legacy unbounded daily rate-limit cleanup with a bounded,
-- frequent maintenance job. A backlog is drained gradually without a single
-- cron invocation scanning and deleting an unbounded number of rows.
do $migration$
declare
  v_job_id bigint;
begin
  select jobid
    into v_job_id
  from cron.job
  where jobname = 'cleanup-expired-edge-rate-limits';

  if v_job_id is null then
    raise exception 'Required cron job not found: cleanup-expired-edge-rate-limits';
  end if;

  perform cron.alter_job(
    job_id := v_job_id,
    schedule := '*/15 * * * *',
    command := $command$
      with stale_buckets as (
        select rate_key
        from private.edge_rate_limits
        where updated_at < pg_catalog.now() - interval '2 days'
        order by updated_at asc
        limit 500
        for update skip locked
      )
      delete from private.edge_rate_limits as limits
      using stale_buckets
      where limits.rate_key = stale_buckets.rate_key;
    $command$
  );
end
$migration$;
