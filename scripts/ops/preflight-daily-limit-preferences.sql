-- Run with the migration executor, using psql -X -f before applying
-- 20261205120000 on a populated installation. Use the normal preference-write
-- maintenance window so the copied budget settings remain current at cutover.
-- Each committed batch survives an interruption. Rerunning skips existing rows.
-- The original migration still performs its final scan under its published hash.
\set ON_ERROR_STOP on
do $$
begin
  if not pg_try_advisory_lock(5574319470126001) then raise exception 'MIGRATION_LOCK_UNAVAILABLE'; end if;
  if not exists(select from supabase_migrations.schema_migrations where version='20261202163000')
    or exists(select from supabase_migrations.schema_migrations where version>='20261205120000')
    or exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='private' and p.proname='emit_daily_salary_limit_alert') then
    raise exception 'DAILY_LIMIT_PREFLIGHT_REQUIRES_PRE_ALERT_SCHEMA';
  end if;
end $$;
set lock_timeout='5s';
-- COMMIT inside this block requires psql's default autocommit mode.
do $$
declare
  cursor_owner text;
  owner_count int;
  added int;
  total bigint := 0;
  executor_role text := current_setting('role');
  needs_grant boolean := not pg_has_role(current_user,'masarifi_migration','SET');
  had_self_grant boolean := exists(select from pg_auth_members
    where roleid='masarifi_migration'::regrole and member=current_user::regrole and grantor=current_user::regrole);
begin
  loop
    -- Use and restore a temporary SET option within this batch's transaction.
    -- A disconnect rolls back both the uncommitted batch and its membership.
    if needs_grant then
      grant masarifi_migration to current_user with set true granted by current_user;
    end if;
    set local role masarifi_migration;
    with owners as materialized (
      select id from public.profiles where id>coalesce(cursor_owner,'') order by id limit 500
    ), copied as (
      insert into public.notification_preferences(user_id,channel,event_type,enabled,quiet_hours)
      select p.id,ch,'planning.salary_daily_limit_crossed.v1',coalesce(b.enabled,true),coalesce(b.quiet_hours,'{}'::jsonb)
      from owners p cross join unnest(array['in_app','push']) ch
      left join public.notification_preferences b on b.user_id=p.id and b.channel=ch and b.event_type='planning.budget_category_threshold.v1'
      where not exists(select from public.notification_preferences d where d.user_id=p.id and d.channel=ch
        and d.event_type='planning.salary_daily_limit_crossed.v1')
      on conflict do nothing returning 1
    ) select max(id),count(*),(select count(*) from copied) into cursor_owner,owner_count,added from owners;
    perform set_config('role',executor_role,true);
    if needs_grant then
      if had_self_grant then
        grant masarifi_migration to current_user with set false granted by current_user;
      else
        revoke masarifi_migration from current_user granted by current_user;
      end if;
    end if;
    total := total+added;
    commit;
    exit when owner_count<500;
  end loop;
  raise notice 'Daily limit preference rows inserted: %',total;
end $$;
reset lock_timeout;
select pg_advisory_unlock(5574319470126001);
