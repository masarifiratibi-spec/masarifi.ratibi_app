-- A client can acknowledge zero before the first event. The server only
-- allocates positive positions. Continue to flag any positive lead and
-- keep the existing gap and conflict checks intact.
do $role$
begin
  if pg_has_role(current_user, 'masarifi_migration', 'SET') then
    perform set_config('masarifi.cursor_grant', 'existing', true);
  else
    if exists (select from pg_auth_members where roleid='masarifi_migration'::regrole
               and member=current_user::regrole and grantor=current_user::regrole) then
      raise exception 'CURSOR_EXISTING_GRANT';
    end if;
    execute format('grant masarifi_migration to %I with set true, inherit false granted by %I',current_user,current_user);
    perform set_config('masarifi.cursor_grant', 'temporary', true);
  end if;
end $role$;
set local role masarifi_migration;

do $migration$
declare
  fn regprocedure := 'private.check_sync_reconciliation()'::regprocedure;
  body text;
  source text;
  anchor constant text := 'where p.last_cursor is null or p.last_cursor<o.cursor';
begin
  select pg_get_functiondef(fn),replace(p.prosrc,chr(13)||chr(10),chr(10))
    into strict body,source from pg_proc p
    where p.oid=fn and p.proowner=current_user::regrole and p.prosecdef;
  if encode(sha256(convert_to(source,'UTF8')),'hex') <> '02ec2cfbb24c1aa957e844e0d07c9124df8d04cfa80cf58c8649c5a0eacfc551'
     or cardinality(string_to_array(body,anchor))<>2 then
    raise exception 'SYNC_RECONCILIATION_CHANGED';
  end if;
  execute replace(body,anchor,'where coalesce(p.last_cursor,0)<o.cursor');
end $migration$;

reset role;
do $role$
begin
  if current_setting('masarifi.cursor_grant')='temporary' then
    execute format('revoke masarifi_migration from %I granted by %I',current_user,current_user);
  end if;
end $role$;
