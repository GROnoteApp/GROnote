-- Remove retired sensor data, scheduled work, secrets and database objects.
do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid
    from cron.job
    where jobname in (
      'govee-sensor-sampler-every-15-min',
      'weekly-govee-grow-tent-summary'
    )
  loop
    perform cron.unschedule(v_job_id);
  end loop;
end;
$$;

delete from public.plant_logs
where type = 'Weekly Govee Sensor Summary'
   or id like 'govee-week-%';

delete from vault.secrets
where name in ('govee_sampler_cron_secret', 'govee_summary_cron_secret');

drop function if exists public.cleanup_govee_sensor_readings(timestamptz, integer);
drop table if exists public.govee_sensor_readings;
