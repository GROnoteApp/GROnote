-- Persist one-time welcome-email delivery state beyond Resend's idempotency window.
create table if not exists public.welcome_email_deliveries (
  user_id uuid primary key references auth.users(id) on delete cascade,
  claimed_at timestamptz,
  claim_token uuid,
  sent_at timestamptz,
  constraint welcome_email_delivery_claim_pair check (
    (claimed_at is null and claim_token is null) or
    (claimed_at is not null and claim_token is not null)
  )
);
alter table public.welcome_email_deliveries enable row level security;
revoke all on table public.welcome_email_deliveries from public, anon, authenticated;
grant select, insert, update, delete on table public.welcome_email_deliveries to service_role;

create or replace function public.claim_welcome_email_delivery(p_user_id uuid, p_claim_token uuid)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $function$
  with claimed as (
    insert into public.welcome_email_deliveries (user_id, claimed_at, claim_token)
    values (p_user_id, now(), p_claim_token)
    on conflict (user_id) do update
      set claimed_at = excluded.claimed_at, claim_token = excluded.claim_token
      where public.welcome_email_deliveries.sent_at is null
        and public.welcome_email_deliveries.claimed_at < now() - interval '5 minutes'
    returning user_id
  )
  select exists (select 1 from claimed);
$function$;
revoke all on function public.claim_welcome_email_delivery(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_welcome_email_delivery(uuid, uuid) to service_role;
