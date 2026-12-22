-- New tracking decisions only. No replay or changes to previously saved items.
do $role$
begin
  if pg_has_role(current_user, 'masarifi_migration', 'SET') then
    perform set_config('masarifi.tracking_other_grant', 'existing', true);
  else
    if exists (select from pg_auth_members where roleid='masarifi_migration'::regrole
               and member=current_user::regrole and grantor=current_user::regrole) then
      raise exception 'TRACKING_OTHER_EXISTING_GRANT';
    end if;
    execute format('grant masarifi_migration to %I with set true, inherit false granted by %I',current_user,current_user);
    perform set_config('masarifi.tracking_other_grant', 'temporary', true);
  end if;
end $role$;
set local role masarifi_migration;
insert into public.categories(id,user_id,kind,label_ar,label_en,icon,color,system_key,sort_order)
values ('04000000-0000-4000-8000-000000000020',null,'expense','أخرى','Other',
        'other-expense','category-0','other-expense',19)
on conflict (id) do nothing;

do $patch$
declare
  target regprocedure;
  definition text;
  shopping constant text := '04000000-0000-4000-8000-000000000006';
  fallback constant text := '04000000-0000-4000-8000-000000000020';
begin
  if not exists (select 1 from public.categories where id=fallback::uuid and user_id is null
     and system_key='other-expense' and kind='expense' and active and deleted_at is null) then
    raise exception 'OTHER_EXPENSE_UNAVAILABLE';
  end if;
  -- Preserve each function's owner, ACL, search path, claim fence and merchant rules.
  foreach target in array array[
    'private.finalize_import_session_before_content_reference(uuid,uuid)'::regprocedure,
    'private.finalize_import_session_before_currency_accounts(uuid,uuid)'::regprocedure,
    'private.finalize_import_session_before_date_review(uuid,uuid)'::regprocedure
  ] loop
    definition := pg_get_functiondef(target);
    if strpos(definition,shopping)=0 and strpos(definition,fallback)>0 then continue; end if;
    if regexp_count(definition,shopping)<>1 or strpos(definition,'select id into category from public.categories where id=''' || shopping || '''')=0 then
      raise exception 'UNEXPECTED_TRACKING_FALLBACK %', target;
    end if;
    execute replace(definition,shopping,fallback);
  end loop;
end $patch$;
reset role;
do $role$
begin
  if current_setting('masarifi.tracking_other_grant')='temporary' then
    execute format('revoke masarifi_migration from %I granted by %I',current_user,current_user);
  end if;
end $role$;
