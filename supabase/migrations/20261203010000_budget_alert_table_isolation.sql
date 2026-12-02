-- Preserve the original migration membership; do not edit the deployed T6 migration.
do $role$
begin
  if pg_has_role(current_user, 'masarifi_migration', 'SET') then
    perform set_config('masarifi.budget_rls_grant', 'existing', true);
  else
    if exists (select from pg_auth_members where roleid='masarifi_migration'::regrole
               and member=current_user::regrole and grantor=current_user::regrole) then
      raise exception 'Review existing self-granted migration membership';
    end if;
    execute format('grant masarifi_migration to %I with set true, inherit false granted by %I', current_user, current_user);
    perform set_config('masarifi.budget_rls_grant', 'temporary', true);
  end if;
end
$role$;
set local role masarifi_migration;

revoke all on private.budget_category_alerts, private.budget_alert_evaluations
  from public, anon, authenticated, service_role, masarifi_api, masarifi_worker;

alter table private.budget_category_alerts enable row level security;
alter table private.budget_category_alerts force row level security;
create policy budget_category_alerts_migration on private.budget_category_alerts
  to masarifi_migration using (true) with check (true);

alter table private.budget_alert_evaluations enable row level security;
alter table private.budget_alert_evaluations force row level security;
create policy budget_alert_evaluations_migration on private.budget_alert_evaluations
  to masarifi_migration using (true) with check (true);

reset role;
do $role$
begin
  if current_setting('masarifi.budget_rls_grant') = 'temporary' then
    execute format('revoke masarifi_migration from %I granted by %I', current_user, current_user);
  end if;
end
$role$;
