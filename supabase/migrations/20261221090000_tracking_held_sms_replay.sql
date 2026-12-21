-- SPEC-BE-008. A new batch has a different request hash even when some
-- Android messages belong to a held session. Fence the new session first.
-- Keep the function OID, owner, search path, worker ACL and existing checks.
-- Use an existing membership or a transaction-scoped grant from an authorized administrator.
do $role$
begin
  if pg_has_role(current_user, 'masarifi_migration', 'SET') then
    perform set_config('masarifi.sms_replay_grant', 'existing', true);
  else
    if exists (select from pg_auth_members where roleid='masarifi_migration'::regrole
               and member=current_user::regrole and grantor=current_user::regrole) then
      raise exception 'SMS_REPLAY_EXISTING_GRANT';
    end if;
    execute format('grant masarifi_migration to %I with set true, inherit false granted by %I',current_user,current_user);
    perform set_config('masarifi.sms_replay_grant', 'temporary', true);
  end if;
end $role$;
set local role masarifi_migration;
do $patch$
declare
  target regprocedure := 'private.prepare_import_session(uuid,uuid)'::regprocedure;
  definition text;
  anchor constant text := 'for i in select * from public.import_items where session_id=s.id and status=''parsed''';
  guard_sql constant text := $guard$
  if s.source_type='sms' then
    <<held_sms>>
    declare
      hold_table regclass := to_regclass('private.legacy_sms_hold');
      session_held boolean;
    begin
      -- The operational relation is optional. Only its fixed qualified name
      -- is interpolated. All owner and session values are bound parameters.
      if hold_table is not null then
        execute format('select exists(select from %s where session_id=$1)',hold_table)
          into session_held using s.id;
        if session_held then
          raise exception using errcode='40001',message='IMPORT_LEASE_STALE';
        end if;
        -- Version 1 SMS has no transport. Later versions can use the same
        -- transport for distinct principal and fee movements.
        execute format($match$
          update public.import_items x set status='rejected'
          where x.user_id=$1 and x.session_id=$2 and x.status='parsed'
            and exists (
              select from %s h
              join public.import_sessions hs on hs.id=h.session_id
              join public.import_items held on held.session_id=hs.id and held.user_id=hs.user_id
              where hs.user_id=$1 and hs.source_type='sms' and hs.id<>$2
                and (held.source_item_key=x.source_item_key or (
                  x.normalized_payload#>>'{transport,channel}'='android_sms'
                  and held.normalized_payload#>>'{transport,channel}'='android_sms'
                  and coalesce(held.normalized_payload#>>'{metadata,movementComponent}','single') =
                      coalesce(x.normalized_payload#>>'{metadata,movementComponent}','single')
                  and held.normalized_payload#>>'{transport,deviceId}' =
                      nullif(x.normalized_payload#>>'{transport,deviceId}','')
                  and held.normalized_payload#>>'{transport,nativeIdDigest}' =
                      nullif(x.normalized_payload#>>'{transport,nativeIdDigest}','')
                  and held.normalized_payload#>>'{transport,revisionDigest}' =
                      nullif(x.normalized_payload#>>'{transport,revisionDigest}','')
                )))
        $match$,hold_table) using s.user_id,s.id;
      end if;
    end held_sms;
  end if;
  $guard$;
begin
  select pg_get_functiondef(p.oid) into definition
  from pg_proc p where p.oid=target and p.prosecdef and p.proowner=current_user::regrole
    and has_function_privilege('masarifi_worker',p.oid,'execute')
    and not has_function_privilege('masarifi_api',p.oid,'execute')
    and encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex')
      ='481cfad32743a1c5f0aa8095165fda9cfb748a63f656b1faca12bb7e8cd15127';
  if definition is null or cardinality(string_to_array(definition,anchor))<>2
    or strpos(definition,'IMPORT_LEASE_STALE') not between 1 and strpos(definition,anchor)-1 then
    raise exception 'TRACKING_PREPARATION_CHANGED';
  end if;
  execute replace(definition,anchor,guard_sql||anchor);
end $patch$;
reset role;
do $role$
begin
  if current_setting('masarifi.sms_replay_grant')='temporary' then
    execute format('revoke masarifi_migration from %I granted by %I',current_user,current_user);
  end if;
end $role$;
