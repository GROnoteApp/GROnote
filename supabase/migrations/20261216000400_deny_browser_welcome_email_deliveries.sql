-- Explicitly deny browser-role access to the backend-only welcome-email delivery ledger.
-- The table remains service_role-only; this policy documents and enforces the default-deny boundary.
drop policy if exists "Deny browser access to welcome email deliveries" on public.welcome_email_deliveries;
create policy "Deny browser access to welcome email deliveries"
  on public.welcome_email_deliveries for all to anon, authenticated
  using (false) with check (false);
