-- Allow authenticated sessions to evaluate the restrictive session guard
-- used by the public-table RLS policies. Anonymous callers remain excluded.
grant usage on schema private to authenticated;
grant execute on function private.gronote_session_security_ok() to authenticated;
