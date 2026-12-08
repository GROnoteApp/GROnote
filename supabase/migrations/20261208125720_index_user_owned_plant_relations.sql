-- Index application ownership and relationship columns used by RLS and joins.
create index if not exists idx_plants_user_id
  on public.plants (user_id);

create index if not exists idx_plant_logs_plant_id
  on public.plant_logs (plant_id);

create index if not exists idx_plant_logs_user_id
  on public.plant_logs (user_id);

-- The pg_net response archive is a private snapshot created from net._http_response.
-- Its id values are currently unique and non-null; enforce that invariant with a PK.
do $migration$
begin
  if exists (
    select 1
    from private.pg_net_http_response_archive
    where id is null
  ) or exists (
    select id
    from private.pg_net_http_response_archive
    group by id
    having count(*) > 1
  ) then
    raise exception 'Cannot add primary key: archived pg_net response IDs are not unique and non-null.';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'private.pg_net_http_response_archive'::regclass
      and contype = 'p'
  ) then
    alter table private.pg_net_http_response_archive
      alter column id set not null;
    alter table private.pg_net_http_response_archive
      add constraint pg_net_http_response_archive_pkey primary key (id);
  end if;
end
$migration$;
