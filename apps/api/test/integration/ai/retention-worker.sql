-- Synthetic integration cluster only. No fixture survives the transaction.
begin isolation level read committed;
do $fixture$
declare
  owner_key text := 'retention_' || gen_random_uuid();
  old_id uuid := gen_random_uuid();
  recent_id uuid := gen_random_uuid();
  held_id uuid := gen_random_uuid();
begin
  insert into public.profiles(id,status) values(owner_key,'active');
  insert into public.admin_profiles(user_id) values(owner_key);
  insert into public.assistant_conversations(id,user_id,last_message_at) values
    (old_id,owner_key,now()-interval '400 days'),
    (held_id,owner_key,now()-interval '400 days'),
    (recent_id,owner_key,now());
  perform set_config('test.owner',owner_key,true);
  perform set_config('test.expired',old_id::text,true);
  perform set_config('test.recent',recent_id::text,true);
  perform set_config('test.held',held_id::text,true);
end $fixture$;
set local role masarifi_worker;
do $test$
declare
  expired uuid := current_setting('test.expired')::uuid;
  recent uuid := current_setting('test.recent')::uuid;
  held uuid := current_setting('test.held')::uuid;
begin
  if has_table_privilege(current_user,'public.assistant_conversations','delete')
     or has_column_privilege(current_user,'public.assistant_conversations','title','select')
     or has_function_privilege('masarifi_api','private.ai_retention_delete(uuid,bigint)','execute')
     or has_function_privilege('authenticated','private.ai_retention_page(timestamptz,uuid,integer)','execute')
  then raise exception 'RETENTION_SCOPE'; end if;
  if (select count(*) from private.ai_retention_page(now()+interval '1 day',null,101)
      where id in (expired,held,recent))<>2
    or exists(select from private.ai_retention_page(now(),expired,101) where id=expired)
    or exists(select from private.ai_retention_page(now()-interval '401 days',null,101) where id=expired)
    or exists(select from private.ai_retention_page(now(),null,102))
    or private.ai_retention_delete(recent,1)<>0
    or private.ai_retention_delete(expired,2)<>0
  then raise exception 'RETENTION_FILTER'; end if;
end $test$;
reset role;
insert into private.retention_holds(resource_type,resource_id,created_by,reason)
values ('ai',current_setting('test.held'),current_setting('test.owner'),'test hold after listing');
savepoint keep_hold;
insert into private.retention_holds(resource_type,resource_id,created_by,reason)
values ('ai',current_setting('test.owner'),current_setting('test.owner'),'test owner hold after listing');
set local role masarifi_worker;
do $test$
begin
  if private.ai_retention_delete(current_setting('test.expired')::uuid,1)<>0
  then raise exception 'RETENTION_OWNER_HOLD'; end if;
end $test$;
rollback to keep_hold;
update private.retention_policies set enabled=false where resource_type='ai';
set local role masarifi_worker;
do $test$
begin
  if private.ai_retention_delete(current_setting('test.expired')::uuid,1)<>0
  then raise exception 'RETENTION_DISABLED'; end if;
end $test$;
rollback to keep_hold;
set local role masarifi_worker;
do $test$
declare
  expired uuid := current_setting('test.expired')::uuid;
  held uuid := current_setting('test.held')::uuid;
begin
  if exists(select from private.ai_retention_page(now(),null,101) where id=held)
    or private.ai_retention_delete(held,1)<>0 then raise exception 'RETENTION_HOLD'; end if;
  if private.ai_retention_delete(expired,1)<>1 then raise exception 'RETENTION_EXPIRED'; end if;
  if private.ai_retention_delete(expired,1)<>0 then raise exception 'RETENTION_DOUBLE'; end if;
end $test$;
rollback;
