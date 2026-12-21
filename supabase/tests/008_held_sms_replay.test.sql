-- SPEC-BE-008. Run only as an isolated rollback test on a database without a hold.
begin;
set local lock_timeout='300ms';
set local statement_timeout='3s';
set local transaction_timeout='8s';
select '1..1';
-- The fixture runs inside a rollback-only transaction, including its role membership.
do $role$
begin
  if not pg_has_role(current_user, 'masarifi_migration', 'SET') then
    grant masarifi_migration to current_user with set true, inherit false;
  end if;
end $role$;
set local role masarifi_migration;
do $pre$
declare
  owner_id text:='sms_no_hold_'||gen_random_uuid();
  sid uuid:=gen_random_uuid();
  fence uuid:=gen_random_uuid();
begin
  if not has_function_privilege('masarifi_worker','private.prepare_import_session(uuid,uuid)','execute')
    or has_function_privilege('masarifi_api','private.prepare_import_session(uuid,uuid)','execute')
    or has_function_privilege('authenticated','private.prepare_import_session(uuid,uuid)','execute')
    or has_function_privilege('anon','private.prepare_import_session(uuid,uuid)','execute') then
    raise exception 'PREPARE_PRIVILEGES_CHANGED';
  end if;
  if to_regclass('private.legacy_sms_hold') is not null then
    raise exception 'FIXTURE_REQUIRES_NO_HOLD';
  end if;
  insert into public.profiles(id,status) values(owner_id,'active');
  insert into public.import_sessions(id,user_id,source_type,schema_version,request_hash,item_count,
    status,claim_token,claimed_by,lease_until)
    values(sid,owner_id,'sms',3,repeat('4',64),1,'processing',fence,'sms-fixture',now()+interval '1 minute');
  insert into public.import_items(user_id,session_id,source_item_key,normalized_hash,source_hash,
                                  amount_minor,normalized_payload,status)
    values(owner_id,sid,'ordinary',repeat('d',64),repeat('e',64),-150,
           '{"transport":{"channel":"android_sms"}}','parsed');
  perform private.prepare_import_session(sid,fence);
  if not exists(select from public.import_items where session_id=sid and status='parsed') then
    raise exception 'ORDINARY_SMS_REJECTED';
  end if;
end $pre$;
create table private.legacy_sms_hold(session_id uuid primary key references public.import_sessions(id) on delete cascade);
revoke all on private.legacy_sms_hold from public,anon,authenticated,service_role,masarifi_api,masarifi_worker;
alter table private.legacy_sms_hold enable row level security;
alter table private.legacy_sms_hold force row level security;
create policy held_fixture_read on private.legacy_sms_hold for select to masarifi_migration using(true);
create policy held_fixture_insert on private.legacy_sms_hold for insert to masarifi_migration with check(true);

do $fixture$
declare
  a text:='sms_replay_'||gen_random_uuid();
  b text:='sms_other_'||gen_random_uuid();
  old_id uuid:=gen_random_uuid();
  legacy_id uuid:=gen_random_uuid();
  legacy_retry uuid:=gen_random_uuid();
  wallet uuid:=gen_random_uuid();
  v1 jsonb:=jsonb_build_object('accountId',wallet,'sender','Synthetic','body','Paid SAR 1.50');
  mixed_id uuid:=gen_random_uuid();
  other_id uuid:=gen_random_uuid();
  fence uuid:=gen_random_uuid();
  orig jsonb;
  sms jsonb:=jsonb_build_object('transport',jsonb_build_object('deviceId',gen_random_uuid(),
    'channel','android_sms','nativeIdDigest',repeat('a',64),'revisionDigest',repeat('c',64)));
  sms2 jsonb:=jsonb_set(sms,'{transport,nativeIdDigest}',to_jsonb(repeat('b',64)));
  principal jsonb:=sms2||'{"metadata":{"movementComponent":"principal"}}'::jsonb;
  fee jsonb:=sms2||'{"metadata":{"movementComponent":"fee"}}'::jsonb;
begin
  insert into public.profiles(id,status) values(a,'active'),(b,'active');
  insert into public.accounts(id,user_id,name,type,currency_code,automatic_tracking_enabled)
    values(wallet,a,'Synthetic wallet','wallet','SAR',true);
  insert into public.tracking_preferences(user_id,enabled) values(a,true);
  insert into public.import_sessions(id,user_id,source_type,schema_version,request_hash,item_count)
    values(old_id,a,'sms',3,repeat('1',64),2),
          (legacy_id,a,'sms',1,repeat('5',64),1);
  insert into public.import_sessions(id,user_id,source_type,schema_version,request_hash,item_count,
    status,claim_token,claimed_by,lease_until)
    values(mixed_id,a,'sms',3,repeat('2',64),6,'processing',fence,'sms-fixture',now()+interval '1 minute'),
          (legacy_retry,a,'sms',1,repeat('6',64),2,'processing',fence,'sms-fixture',now()+interval '1 minute'),
          (other_id,b,'sms',3,repeat('3',64),1,'processing',fence,'sms-fixture',now()+interval '1 minute');
  insert into public.import_items(user_id,session_id,source_item_key,normalized_hash,source_hash,
                                  amount_minor,normalized_payload,status)
  select owner_id,sid,k,repeat('d',64),repeat('e',64),-150,payload,'parsed'
    from (values (a,old_id,'old-1',sms),(a,old_id,'old-2',principal),
      (a,legacy_id,'legacy',v1),
      (a,legacy_retry,'old-1',v1),(a,legacy_retry,'unrelated',v1),
      (a,mixed_id,'legacy',jsonb_set(sms,'{transport,deviceId}',to_jsonb(gen_random_uuid()))),
      (a,mixed_id,'old-1',sms-'transport'||jsonb_build_object('transport',jsonb_build_object('channel','android_sms'))),
      (a,mixed_id,'changed-key',principal),
      (a,mixed_id,'new-fee',fee),
      (a,mixed_id,'different-device',jsonb_set(sms,'{transport,deviceId}',to_jsonb(gen_random_uuid()))),
      (a,mixed_id,'different-message',jsonb_set(sms,'{transport,nativeIdDigest}',to_jsonb(repeat('f',64)))),
      (b,other_id,'old-1',sms)) as v(owner_id,sid,k,payload);
  insert into private.legacy_sms_hold values(old_id),(legacy_id);
  select jsonb_agg(to_jsonb(i) order by id) into orig from public.import_items i where session_id in (old_id,legacy_id);
  begin
    perform private.prepare_import_session(mixed_id,gen_random_uuid());
    raise exception 'STALE_FENCE_ACCEPTED';
  exception when serialization_failure then
    if sqlerrm<>'IMPORT_LEASE_STALE' then raise; end if;
  end;
  perform private.prepare_import_session(mixed_id,fence);
  perform private.prepare_import_session(mixed_id,fence);
  perform private.prepare_import_session(other_id,fence);
  perform private.prepare_import_session(legacy_retry,fence);
  if not exists(select from public.import_items where session_id=legacy_retry and source_item_key='old-1' and status='rejected')
    or not exists(select from public.import_items where session_id=legacy_retry and source_item_key='unrelated' and status='parsed')
    or not exists(select from public.import_items where session_id=mixed_id and source_item_key='legacy' and status='rejected') then
    raise exception 'SMS_REPLAY_CROSS_VERSION_FAILED';
  end if;
  if (select count(*) from public.import_items where session_id=mixed_id
      and source_item_key in ('old-1','changed-key') and status='rejected')<>2
    or (select count(*) from public.import_items where session_id=mixed_id and status='parsed')<>3
    or not exists(select from public.import_items where session_id=mixed_id and source_item_key='new-fee' and status='parsed')
    or (select count(*) from public.import_items where session_id=other_id and status='parsed')<>1
    or orig is distinct from (select jsonb_agg(to_jsonb(i) order by id) from public.import_items i where session_id in (old_id,legacy_id))
    or (select count(*) from public.import_sessions where id in (old_id,legacy_id) and status='received' and attempt_count=0)<>2
    or exists(select from private.import_attempts where session_id in (old_id,legacy_id))
    or exists(select from public.review_items where user_id in (a,b))
    or exists(select from public.transactions where user_id in (a,b))
    or exists(select from public.notification_events where user_id in (a,b)) then
    raise exception 'SMS_REPLAY_ISOLATION_FAILED';
  end if;
end $fixture$;
reset role;
select 'ok 1 - held copies excluded, distinct identities eligible and owner, lease and original protected';
rollback;
