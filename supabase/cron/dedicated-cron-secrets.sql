-- Change only the HTTP command for each existing job. Names and schedules stay unchanged.
-- Run after deploying the updated Edge Functions with gateway JWT verification disabled.
-- Use a 30-second pg_net timeout because these functions can take longer than the 5-second default.

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname = 'flora-send-feed-reminders-every-15-min';
  if v_job_id is null then raise exception 'Required cron job not found: flora-send-feed-reminders-every-15-min'; end if;
  perform cron.alter_job(
    job_id := v_job_id,
    command := $cmd$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'flora_supabase_url') || '/functions/v1/send-feed-reminders',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'feed_reminders_cron_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
      );
    $cmd$
  );

  select jobid into v_job_id from cron.job where jobname = 'govee-sensor-sampler-every-15-min';
  if v_job_id is null then raise exception 'Required cron job not found: govee-sensor-sampler-every-15-min'; end if;
  perform cron.alter_job(
    job_id := v_job_id,
    command := $cmd$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'flora_supabase_url') || '/functions/v1/govee-sensor-sampler',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'govee_sampler_cron_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
      );
    $cmd$
  );

  select jobid into v_job_id from cron.job where jobname = 'weekly-govee-grow-tent-summary';
  if v_job_id is null then raise exception 'Required cron job not found: weekly-govee-grow-tent-summary'; end if;
  perform cron.alter_job(
    job_id := v_job_id,
    command := $cmd$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'flora_supabase_url') || '/functions/v1/weekly-govee-summary',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'govee_summary_cron_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
      );
    $cmd$
  );
end;
$$;
