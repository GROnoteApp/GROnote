-- Evaluate auth.uid() once per statement instead of once per row.
-- The ownership predicates remain identical; the restrictive session/MFA
-- policy on feed_reminders remains in force.
drop policy if exists "Users can create their own feed reminders" on public.feed_reminders;
create policy "Users can create their own feed reminders" on public.feed_reminders
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own feed reminders" on public.feed_reminders;
create policy "Users can delete their own feed reminders" on public.feed_reminders
  for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own feed reminders" on public.feed_reminders;
create policy "Users can update their own feed reminders" on public.feed_reminders
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can view their own feed reminders" on public.feed_reminders;
create policy "Users can view their own feed reminders" on public.feed_reminders
  for select to authenticated
  using ((select auth.uid()) = user_id);
