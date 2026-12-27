-- Atomically replace one gardener's cloud-synchronised garden records from a verified snapshot.
-- This RPC is callable only by the server-side service role after the restore Edge Function
-- has authenticated the user's live session, MFA assurance and snapshot ownership.

create or replace function public.restore_garden_snapshot_data(
  p_user_id uuid,
  p_data jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_plants integer;
  v_logs integer;
  v_locations integer;
  v_reminders integer;
  v_library integer;
begin
  if p_user_id is null or jsonb_typeof(p_data) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'invalid_restore_payload';
  end if;

  if p_data ->> 'format' is distinct from 'GROnote Garden Backup Data'
     or p_data ->> 'formatVersion' is distinct from '1' then
    raise exception using errcode = '22023', message = 'unsupported_restore_format';
  end if;

  if jsonb_typeof(p_data -> 'plants') is distinct from 'array'
     or jsonb_typeof(p_data -> 'plant_logs') is distinct from 'array'
     or jsonb_typeof(p_data -> 'user_plant_locations') is distinct from 'array'
     or jsonb_typeof(p_data -> 'feed_reminders') is distinct from 'array'
     or jsonb_typeof(p_data -> 'personal_plant_library') is distinct from 'array' then
    raise exception using errcode = '22023', message = 'invalid_restore_collections';
  end if;

  v_plants := jsonb_array_length(p_data -> 'plants');
  v_logs := jsonb_array_length(p_data -> 'plant_logs');
  v_locations := jsonb_array_length(p_data -> 'user_plant_locations');
  v_reminders := jsonb_array_length(p_data -> 'feed_reminders');
  v_library := jsonb_array_length(p_data -> 'personal_plant_library');

  if v_plants > 50000 or v_logs > 50000 or v_locations > 1
     or v_reminders > 50000 or v_library > 5000 then
    raise exception using errcode = '22023', message = 'restore_collection_limit';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_data -> 'plants') as r(user_id uuid)
    where r.user_id is distinct from p_user_id
  ) or exists (
    select 1 from jsonb_to_recordset(p_data -> 'plant_logs') as r(user_id uuid)
    where r.user_id is distinct from p_user_id
  ) or exists (
    select 1 from jsonb_to_recordset(p_data -> 'user_plant_locations') as r(user_id uuid)
    where r.user_id is distinct from p_user_id
  ) or exists (
    select 1 from jsonb_to_recordset(p_data -> 'feed_reminders') as r(user_id uuid)
    where r.user_id is distinct from p_user_id
  ) then
    raise exception using errcode = '22023', message = 'restore_account_boundary_violation';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_data -> 'plant_logs') as l(plant_id text)
    where l.plant_id is not null
      and not exists (
        select 1 from jsonb_to_recordset(p_data -> 'plants') as p(id text)
        where p.id = l.plant_id
      )
  ) then
    raise exception using errcode = '22023', message = 'restore_plant_reference_invalid';
  end if;

  -- Delete dependants first. The entire replacement runs in one PostgreSQL transaction.
  delete from public.feed_reminders where user_id = p_user_id;
  delete from public.plant_logs where user_id = p_user_id;
  delete from public.plants where user_id = p_user_id;
  delete from public.user_plant_locations where user_id = p_user_id;

  insert into public.plants
  select r.* from jsonb_populate_recordset(null::public.plants, p_data -> 'plants') as r;

  insert into public.plant_logs
  select r.* from jsonb_populate_recordset(null::public.plant_logs, p_data -> 'plant_logs') as r;

  insert into public.user_plant_locations
  select r.* from jsonb_populate_recordset(null::public.user_plant_locations, p_data -> 'user_plant_locations') as r;

  insert into public.feed_reminders
  select r.* from jsonb_populate_recordset(null::public.feed_reminders, p_data -> 'feed_reminders') as r;

  return jsonb_build_object(
    'plants', v_plants,
    'plant_logs', v_logs,
    'user_plant_locations', v_locations,
    'feed_reminders', v_reminders,
    'personal_plant_library', v_library
  );
end;
$function$;

revoke all on function public.restore_garden_snapshot_data(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.restore_garden_snapshot_data(uuid, jsonb) to service_role;
comment on function public.restore_garden_snapshot_data(uuid, jsonb) is
  'Server-only atomic replacement of one authenticated gardener cloud snapshot after Edge Function verification.';
