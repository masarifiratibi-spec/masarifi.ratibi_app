-- One system expense category for cash withdrawals. Adds a row only: no function
-- changes, no replay and no changes to previously saved items.
do $role$
begin
  if pg_has_role(current_user, 'masarifi_migration', 'SET') then
    perform set_config('masarifi.cash_withdrawal_grant', 'existing', true);
  else
    if exists (select from pg_auth_members where roleid='masarifi_migration'::regrole
               and member=current_user::regrole and grantor=current_user::regrole) then
      raise exception 'CASH_WITHDRAWAL_EXISTING_GRANT';
    end if;
    execute format('grant masarifi_migration to %I with set true, inherit false granted by %I',current_user,current_user);
    perform set_config('masarifi.cash_withdrawal_grant', 'temporary', true);
  end if;
end $role$;
set local role masarifi_migration;
insert into public.categories(id,user_id,kind,label_ar,label_en,icon,color,system_key,sort_order)
values ('04000000-0000-4000-8000-000000000021',null,'expense','سحب نقدي','Cash withdrawal',
        'cash-withdrawal','category-1','cash-withdrawal',20)
on conflict (id) do nothing;

do $assert$
begin
  if not exists (select 1 from public.categories where id='04000000-0000-4000-8000-000000000021'::uuid
     and user_id is null and system_key='cash-withdrawal' and kind='expense' and active and deleted_at is null) then
    raise exception 'CASH_WITHDRAWAL_CATEGORY_UNAVAILABLE';
  end if;
end $assert$;
reset role;
do $role$
begin
  if current_setting('masarifi.cash_withdrawal_grant')='temporary' then
    execute format('revoke masarifi_migration from %I granted by %I',current_user,current_user);
  end if;
end $role$;
