-- PostgreSQL grants EXECUTE on newly created functions to PUBLIC by built-in default.
-- Revoke that global default for functions created by the application migration role.
-- Schema-specific revocations alone cannot remove this built-in global grant.
alter default privileges for role postgres
  revoke execute on functions from public, anon, authenticated;
