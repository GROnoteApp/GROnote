-- The pg_net extension normally expires response rows after six hours, but the
-- private snapshot made during the schema move is an independent table. Keep
-- only seven days of archived diagnostics so response bodies and headers do
-- not remain indefinitely.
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
    '17 4 * * *',
    $command$
      delete from private.pg_net_http_response_archive
      where created < pg_catalog.now() - interval '7 days';
    $command$
  );
end
$migration$;
