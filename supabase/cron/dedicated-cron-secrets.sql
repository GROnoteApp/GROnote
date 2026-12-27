-- Configure only the existing feed-reminder scheduled Edge Function.
-- The handler validates its dedicated bearer secret before privileged work.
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
end;
$$;
