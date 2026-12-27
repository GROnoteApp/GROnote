-- Private, per-account automatic garden snapshots.
-- The scheduled Edge Function uses the existing server-only FLORA_CRON_SECRET
-- and service-role environment credentials. No credentials are stored here.

create table if not exists public.garden_backup_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  snapshot_id uuid not null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  status text not null check (status in ('running', 'completed', 'failed')),
  object_prefix text not null,
  record_counts jsonb not null default '{}'::jsonb,
  photo_count integer not null default 0 check (photo_count >= 0),
  total_bytes bigint not null default 0 check (total_bytes >= 0),
  data_sha256 text,
  error_code text,
  constraint garden_backup_runs_user_snapshot_unique unique (user_id, snapshot_id)
);

create index if not exists garden_backup_runs_user_created_idx
  on public.garden_backup_runs (user_id, created_at desc);

create unique index if not exists garden_backup_one_running_per_user
  on public.garden_backup_runs (user_id)
  where status = 'running';

alter table public.garden_backup_runs enable row level security;

drop policy if exists "Require active session and enrolled MFA" on public.garden_backup_runs;
create policy "Require active session and enrolled MFA"
  on public.garden_backup_runs as restrictive
  for select to authenticated
  using (private.gronote_session_security_ok());

drop policy if exists "Users can view own automatic garden backups" on public.garden_backup_runs;
create policy "Users can view own automatic garden backups"
  on public.garden_backup_runs as permissive
  for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.garden_backup_runs from public, anon, authenticated;
grant select (id, user_id, created_at, completed_at, status, record_counts, photo_count, total_bytes, error_code)
  on table public.garden_backup_runs to authenticated;
grant all on table public.garden_backup_runs to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'garden-backups',
  'garden-backups',
  false,
  104857600,
  array['application/json', 'image/jpeg']::text[]
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

do $migration$
declare
  existing_job_id bigint;
begin
  select jobid into existing_job_id
  from cron.job
  where jobname = 'gronote-automatic-garden-backup-daily';

  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;

  perform cron.schedule(
    'gronote-automatic-garden-backup-daily',
    '45 3 * * *',
    $command$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'flora_supabase_url') || '/functions/v1/garden-backup',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'flora_cron_secret')
        ),
        body := '{"action":"run"}'::jsonb,
        timeout_milliseconds := 120000
      );
    $command$
  );
end
$migration$;
