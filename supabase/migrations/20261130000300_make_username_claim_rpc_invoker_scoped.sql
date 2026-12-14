-- Make username claiming run with the caller's privileges, not SECURITY DEFINER.
alter function public.gronote_claim_username(text) security invoker;

-- The username index is private: each authenticated user may see and manage only their own row.
grant select, insert, update on table public.gronote_usernames to authenticated;

drop policy if exists "Users can read their own GROnote username" on public.gronote_usernames;
drop policy if exists "Users can insert their own GROnote username" on public.gronote_usernames;
drop policy if exists "Users can update their own GROnote username" on public.gronote_usernames;

create policy "Users can read their own GROnote username"
  on public.gronote_usernames for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert their own GROnote username"
  on public.gronote_usernames for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own GROnote username"
  on public.gronote_usernames for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
