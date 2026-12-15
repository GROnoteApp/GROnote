-- pg_net is non-relocatable. Its queue was verified empty before this migration.
-- Preserve recent response diagnostics, then reinstall with the extension registered
-- in the non-exposed extensions schema. The net schema/API is recreated for pg_cron.
create table if not exists private.pg_net_http_response_archive as
select * from net._http_response;

drop extension pg_net;
create extension pg_net with schema extensions;
