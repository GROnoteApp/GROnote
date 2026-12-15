-- Prevent overlapping scheduled invocations from delivering the same
-- feed reminder occurrence concurrently. The Edge Function owns lease expiry.
alter table public.feed_reminders
  add column if not exists delivery_claimed_at timestamptz;
