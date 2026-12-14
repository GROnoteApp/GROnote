-- Explicitly deny browser API access to server-only tables; service_role retains backend access.
drop policy if exists "No direct API access to feed email templates" on public.feed_email_templates;
create policy "No direct API access to feed email templates"
  on public.feed_email_templates for all to anon, authenticated
  using (false) with check (false);

drop policy if exists "No direct API access to Govee sensor readings" on public.govee_sensor_readings;
create policy "No direct API access to Govee sensor readings"
  on public.govee_sensor_readings for all to anon, authenticated
  using (false) with check (false);
