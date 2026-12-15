-- Reconcile the private journal-photo bucket and all Storage access policies.
-- This migration is intentionally idempotent: it repairs installations where
-- the manual setup SQL or an earlier policy rename left some GROnote policies
-- already present. The restrictive active-session/MFA policy is preserved and
-- reasserted alongside the four owner-scoped permissive policies.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'journal-photos',
  'journal-photos',
  false,
  10485760,
  array['image/jpeg']
)
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['image/jpeg'];

drop policy if exists "Users can view own GROnote journal photos" on storage.objects;
drop policy if exists "Users can upload own GROnote journal photos" on storage.objects;
drop policy if exists "Users can update own GROnote journal photos" on storage.objects;
drop policy if exists "Users can delete own GROnote journal photos" on storage.objects;
drop policy if exists "Require active session and enrolled MFA" on storage.objects;

create policy "Users can view own GROnote journal photos"
on storage.objects for select to authenticated
using (
  bucket_id = 'journal-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users can upload own GROnote journal photos"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'journal-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users can update own GROnote journal photos"
on storage.objects for update to authenticated
using (
  bucket_id = 'journal-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'journal-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users can delete own GROnote journal photos"
on storage.objects for delete to authenticated
using (
  bucket_id = 'journal-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- Keep the MFA/session guard restrictive so it is ANDed with each permissive
-- owner policy rather than becoming an alternative path that grants access.
create policy "Require active session and enrolled MFA" on storage.objects
  as restrictive for all to authenticated
  using (private.gronote_session_security_ok())
  with check (private.gronote_session_security_ok());
