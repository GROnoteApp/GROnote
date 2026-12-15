create or replace function public.cleanup_govee_sensor_readings(
  p_cutoff timestamptz,
  p_batch_size integer default 500
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  if p_cutoff is null then
    raise exception 'A retention cutoff is required';
  end if;
  -- In PostgreSQL, LIMIT NULL means no limit. Reject NULL explicitly so a
  -- caller cannot bypass the maximum batch size and trigger an unbounded delete.
  if p_batch_size is null or p_batch_size < 1 or p_batch_size > 500 then
    raise exception 'Cleanup batch size must be between 1 and 500';
  end if;

  with stale_rows as (
    select readings.ctid
    from public.govee_sensor_readings as readings
    where readings.recorded_at < p_cutoff
    order by readings.recorded_at asc
    limit p_batch_size
    for update skip locked
  )
  delete from public.govee_sensor_readings as readings
  using stale_rows
  where readings.ctid = stale_rows.ctid;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.cleanup_govee_sensor_readings(timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.cleanup_govee_sensor_readings(timestamptz, integer)
  to service_role;
