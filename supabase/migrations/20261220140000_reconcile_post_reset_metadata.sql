-- A scheduled reconciliation can span owners with different reset epochs.
-- Retain the profile and epoch locks and the existing stale-write check.
-- Only a worker without a supplied epoch may stamp a matched, persisted
-- balance. No amount, version, identity or future column may change here.
do $role$
begin
  if pg_has_role(current_user, 'masarifi_migration', 'SET') then
    perform set_config('masarifi.reconcile_grant', 'existing', true);
  else
    if exists (select from pg_auth_members where roleid='masarifi_migration'::regrole
               and member=current_user::regrole and grantor=current_user::regrole) then
      raise exception 'RECONCILE_EXISTING_GRANT';
    end if;
    execute format('grant masarifi_migration to %I with set true, inherit false granted by %I',current_user,current_user);
    perform set_config('masarifi.reconcile_grant', 'temporary', true);
  end if;
end $role$;
set local role masarifi_migration;

do $migration$
declare
  fn regprocedure := 'private.fence_financial_generation()'::regprocedure;
  body text;
  source text;
  anchor constant text := 'if tg_op=''UPDATE'' and tg_table_name in (''import_sessions'',''import_items''';
  replacement constant text := $patch$if tg_op='UPDATE' and tg_table_schema='public' and tg_table_name='account_balances'
           and current_setting('masarifi.ledger_command',true)='on' then
          live_source := new.reconciled_at is not null
            and (to_jsonb(new)-array['reconciled_at','updated_at']::text[])
              = (to_jsonb(old)-array['reconciled_at','updated_at']::text[]);
        els$patch$ || anchor;
begin
  select pg_get_functiondef(fn),replace(p.prosrc,chr(13)||chr(10),chr(10))
    into strict body,source from pg_proc p
    where p.oid=fn and p.proowner=current_user::regrole and p.prosecdef;
  if encode(sha256(convert_to(source,'UTF8')),'hex') <> '9b5fb39a1a20631741947e792910b1e1831d6f1ca187c316d7b5faa0303956ac'
     or cardinality(string_to_array(body,anchor))<>2
     or has_table_privilege('masarifi_worker','public.account_balances','UPDATE') then
    raise exception 'RECONCILE_FENCE_CHANGED';
  end if;
  execute replace(body,anchor,replacement);
end $migration$;

reset role;
do $role$
begin
  if current_setting('masarifi.reconcile_grant')='temporary' then
    execute format('revoke masarifi_migration from %I granted by %I',current_user,current_user);
  end if;
end $role$;
