-- Explicitly document the default-deny boundary for backend-only security records.
drop policy if exists "Deny browser access to rate limit records" on private.edge_rate_limits;
create policy "Deny browser access to rate limit records"
  on private.edge_rate_limits for all to anon, authenticated
  using (false) with check (false);

drop policy if exists "Deny browser access to archived pg_net responses" on private.pg_net_http_response_archive;
create policy "Deny browser access to archived pg_net responses"
  on private.pg_net_http_response_archive for all to anon, authenticated
  using (false) with check (false);
