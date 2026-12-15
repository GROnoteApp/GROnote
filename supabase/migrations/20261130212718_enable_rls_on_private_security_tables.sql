-- Defence in depth for backend-only data created during security hardening.
alter table private.edge_rate_limits enable row level security;
alter table private.pg_net_http_response_archive enable row level security;
revoke all on table private.edge_rate_limits, private.pg_net_http_response_archive from public, anon, authenticated;
revoke all on schema private from public, anon, authenticated;
