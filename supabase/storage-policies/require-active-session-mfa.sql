-- Managed Storage owns storage.objects, so apply this policy as a database role
-- with permission to manage Storage policies. Production already has this guard.
drop policy if exists "Require active session and enrolled MFA" on storage.objects;
create policy "Require active session and enrolled MFA" on storage.objects
  as restrictive for all to authenticated
  using (private.gronote_session_security_ok())
  with check (private.gronote_session_security_ok());
