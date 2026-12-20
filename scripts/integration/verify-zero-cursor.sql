-- Test database only. None of the synthetic device, events or balances persist.
begin isolation level repeatable read;
set local role masarifi_migration;
do $test$
declare
  baseline integer := private.check_sync_reconciliation();
  owner_id text := 'zero_cursor_' || gen_random_uuid()::text;
  device uuid := gen_random_uuid();
  acct uuid := gen_random_uuid();
begin
  insert into public.profiles(id,status) values(owner_id,'active');
  insert into public.user_devices(id,user_id,device_fingerprint,platform,app_version)
    values(device,owner_id,'h1:'||encode(sha256(convert_to(device::text,'UTF8')),'hex'),'android','1.0.0');
  insert into public.client_sync_state(user_id,device_id,domain) values(owner_id,device,'accounts');
  if private.check_sync_reconciliation()<>baseline then raise exception 'ZERO_FALSE_POSITIVE'; end if;

  update public.client_sync_state set last_issued_cursor=1 where device_id=device;
  if private.check_sync_reconciliation()<>baseline+1 then raise exception 'MISSED_POSITIVE_CURSOR'; end if;

  perform set_config('masarifi.ledger_command','on',true);
  insert into public.accounts(id,user_id,name,type,currency_code)
    values(acct,owner_id,'cursor probe','cash','SAR');
  insert into private.outbox_events(aggregate_type,aggregate_id,event_type,payload)
    values('account',acct,'account.created','{}');
  if private.check_sync_reconciliation()<>baseline then raise exception 'MATCHED_POSITION_DRIFT'; end if;
  perform private.next_sync_cursor(owner_id,'accounts');
  insert into private.outbox_events(aggregate_type,aggregate_id,event_type,payload)
    values('account',acct,'account.updated','{}');
  if private.check_sync_reconciliation()<>baseline+1 then raise exception 'MISSED_INTERIOR_GAP'; end if;
end $test$;
rollback;
