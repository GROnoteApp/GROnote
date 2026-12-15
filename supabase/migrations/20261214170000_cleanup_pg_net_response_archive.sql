-- Keep the independent pg_net response archive for seven days, but drain
-- expired rows in bounded batches so one scheduled run cannot hold a large
-- delete transaction or monopolize database resources.
create index if not exists pg_net_http_response_archive_created_idx
  on private.pg_net_http_response_archive (created);

do $migration$
begin
  if exists (
    select 1
    from cron.job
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
      )
      delete from private.pg_net_http_response_archive as response
      using stale_responses
      where response.ctid = stale_responses.ctid;
    $command$
  );
end
$migration$;
