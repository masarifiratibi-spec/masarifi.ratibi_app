grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- T12/T13: an obligation (rent, subscription, a one-time future payment) can be added to
-- the ledger by itself on its due day in the owner's time zone. It is the same payment a
-- person records by hand: an expense from the obligation's account, allocated to the due
-- schedule item, announced by the existing transaction.created notification with undo.
-- Each schedule item is claimed once, so a second run never adds it again, and an undone
-- payment stays undone.
alter table public.obligations
  add column auto_post boolean not null default false,
  add column auto_post_since timestamptz;

create function private.obligation_auto_post_since() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if not new.auto_post then
    new.auto_post_since:=null;
  elsif tg_op='INSERT' or not old.auto_post then
    new.auto_post_since:=clock_timestamp();
  end if;
  return new;
end $$;
revoke all on function private.obligation_auto_post_since() from public,anon,authenticated,service_role,masarifi_api,masarifi_worker;
create trigger obligations_auto_post_since before insert or update of auto_post on public.obligations
  for each row execute function private.obligation_auto_post_since();

alter table public.obligations add constraint obligations_auto_post_check check(
  not auto_post or (default_account_id is not null and direction='payable' and auto_post_since is not null)
);

alter table private.planning_job_claims drop constraint planning_job_claims_job_check;
alter table private.planning_job_claims add constraint planning_job_claims_job_check check(job_name in (
  'planning.salary-cycle.generate','planning.obligation-schedule.generate',
  'planning.payment-match.propose','planning.overdue.mark','planning.reminders.emit',
  'planning.auto-payments.post'
));

-- Accept, store and return autoPost; every other line of save_obligation stays as deployed.
do $migration$
declare
  definition text:=pg_get_functiondef('private.save_obligation(text,jsonb)'::regprocedure);
  edits text[][]:=array[
    array['''providerKeywords'',''reminderTiming'',''notes'''||chr(10)||'    )) or not exists',
          '''providerKeywords'',''reminderTiming'',''notes'',''autoPost'''||chr(10)||'    )) or not exists'],
    array['default_account_id,automatic_matching_enabled,provider,provider_keywords,reminder_timing,notes'||chr(10)||'    ) values(',
          'default_account_id,automatic_matching_enabled,provider,provider_keywords,reminder_timing,notes,auto_post'||chr(10)||'    ) values('],
    array['p_body->>''reminderTiming'',p_body->>''notes'''||chr(10)||'    ) returning * into obligation;',
          'p_body->>''reminderTiming'',p_body->>''notes'',coalesce((p_body->>''autoPost'')::boolean,false)'||chr(10)||'    ) returning * into obligation;'],
    array['''automaticMatchingEnabled'',''provider'',''providerKeywords'',''reminderTiming'',''notes'',''status''',
          '''automaticMatchingEnabled'',''provider'',''providerKeywords'',''reminderTiming'',''notes'',''status'',''autoPost'''],
    array['notes=case when patch?''notes'' then patch->>''notes'' else o.notes end,',
          'notes=case when patch?''notes'' then patch->>''notes'' else o.notes end,'||chr(10)||
          '        auto_post=case when patch?''autoPost'' then (patch->>''autoPost'')::boolean else o.auto_post end,'],
    array['''reminderTiming'',obligation.reminder_timing,''notes'',obligation.notes,',
          '''reminderTiming'',obligation.reminder_timing,''notes'',obligation.notes,''autoPost'',obligation.auto_post,']
  ];
  i integer;
begin
  for i in 1..array_length(edits,1) loop
    if length(definition)-length(replace(definition,edits[i][1],''))<>length(edits[i][1]) then
      raise exception 'OBLIGATION_AUTO_POST_PRECONDITION_%',i;
    end if;
    definition:=replace(definition,edits[i][1],edits[i][2]);
  end loop;
  execute definition;
end $migration$;

-- Admit the new job name; the rest of the claim rules are unchanged.
do $migration$
declare
  definition text:=pg_get_functiondef('private.claim_planning_job(text,uuid,integer,integer)'::regprocedure);
  anchor text:='''planning.overdue.mark'',''planning.reminders.emit'')';
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then
    raise exception 'OBLIGATION_AUTO_POST_CLAIM_PRECONDITION';
  end if;
  execute replace(definition,anchor,
    '''planning.overdue.mark'',''planning.reminders.emit'',''planning.auto-payments.post'')');
end $migration$;

-- Workers bind a claim's owner and financial-reset generation before running it.
-- An auto-payment claim's resource is a schedule item, like the overdue job.
do $migration$
declare
  definition text:=pg_get_functiondef('private.bind_financial_worker_generation(text,uuid,uuid)'::regprocedure);
  anchor text:='when ''planning.overdue.mark'',''planning.reminders.emit'' then';
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then
    raise exception 'OBLIGATION_AUTO_POST_BIND_PRECONDITION';
  end if;
  execute replace(definition,anchor,
    'when ''planning.overdue.mark'',''planning.reminders.emit'',''planning.auto-payments.post'' then');
end $migration$;

-- Due items of auto-posting obligations, from the owner's local day the option was turned on.
create function private.claim_planning_auto_payments(p_after uuid,p_limit integer,p_lease_seconds integer)
returns setof private.planning_job_claims language plpgsql security definer set search_path='' as $$
begin
  insert into private.planning_job_claims(job_name,resource_id,natural_key)
  select 'planning.auto-payments.post',i.id,i.id::text
  from public.obligation_schedule_items i
  join public.obligations o on o.id=i.obligation_id and o.user_id=i.user_id
  join public.profiles p on p.id=o.user_id and p.status='active'
  -- An archived account is not paid from: the item stays a normal overdue item with its reminder.
  join public.accounts a on a.id=o.default_account_id and a.user_id=o.user_id and a.status='active'
  where o.auto_post and o.status='active' and o.direction='payable' and o.default_account_id is not null
    and i.status in ('due','partial','overdue') and i.paid_minor<i.amount_minor
    and i.due_at<=clock_timestamp()
    and i.due_at>=(date_trunc('day',o.auto_post_since at time zone p.timezone)) at time zone p.timezone
  on conflict(job_name,natural_key) do nothing;
  return query select * from private.claim_planning_job('planning.auto-payments.post',p_after,p_limit,p_lease_seconds);
end $$;
revoke all on function private.claim_planning_auto_payments(uuid,integer,integer) from public,anon,authenticated,service_role,masarifi_api;
grant execute on function private.claim_planning_auto_payments(uuid,integer,integer) to masarifi_worker;

-- Records the remaining amount of one due item exactly like a manual obligation payment.
create function private.post_obligation_auto_payment(p_schedule_item_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  item public.obligation_schedule_items; obligation public.obligations; owner_id text;
  amount bigint; ledger_result jsonb; transaction_id uuid; payload jsonb; request_id text;
begin
  select i.user_id into owner_id from public.obligation_schedule_items i where i.id=p_schedule_item_id;
  if owner_id is null then raise exception using errcode='P0001',message='PLANNING_RESOURCE_NOT_FOUND'; end if;
  perform 1 from public.profiles where id=owner_id and status='active' for share;
  if not found then return jsonb_build_object('insertedCount',0,'existingCount',1); end if;
  -- Ledger lock order: owner first, then the obligation and its item.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id,0));
  select * into obligation from public.obligations o
    where o.id=(select obligation_id from public.obligation_schedule_items where id=p_schedule_item_id)
      and o.user_id=owner_id for update;
  select * into item from public.obligation_schedule_items i where i.id=p_schedule_item_id for update;
  amount:=item.amount_minor-item.paid_minor;
  if obligation.id is null or not obligation.auto_post or obligation.status<>'active'
    or obligation.direction<>'payable' or obligation.default_account_id is null
    or item.status not in ('due','partial','overdue') or amount<=0 or item.due_at>clock_timestamp()
    or not exists(select 1 from public.accounts a where a.id=obligation.default_account_id
      and a.user_id=owner_id and a.status='active') then
    return jsonb_build_object('insertedCount',0,'existingCount',1);
  end if;
  request_id:='planning-auto-post';
  ledger_result:=private.post_transaction(owner_id,jsonb_build_object(
    'kind','expense','amountMinor',amount,'currency',btrim(obligation.currency_code::text),
    'accountId',obligation.default_account_id,'title',obligation.name,
    'occurredAt',item.due_at,'source','automatic'));
  transaction_id:=(ledger_result->>'transactionId')::uuid;
  perform private.allocate_obligation_payment_core(owner_id,jsonb_build_object(
    'operation','record','obligationId',obligation.id,'paymentId',extensions.gen_random_uuid(),
    'transactionId',transaction_id,'expectedVersion',obligation.version,'paymentMethod',null,
    'paymentCase','full','allocationIntent','current','source','automatic',
    'allocations',jsonb_build_array(jsonb_build_object('scheduleItemId',item.id,'amountMinor',amount)),
    'operationId',extensions.gen_random_uuid(),'requestId',request_id),'created');
  payload:=jsonb_build_object('transactionId',transaction_id,'kind','expense',
    'accountIds',private.ledger_account_ids(transaction_id),'version',(ledger_result->>'version')::bigint,
    'ledgerVersion',(ledger_result->>'ledgerVersion')::bigint,'occurredAt',item.due_at,'requestId',request_id);
  perform private.enqueue_outbox_event('transaction.created','transaction',transaction_id,payload);
  perform private.enqueue_outbox_event('balance.changed','transaction',transaction_id,
    payload-array['kind','version','occurredAt']);
  perform audit.append_event(owner_id,'system','transaction.created','transaction',transaction_id::text,
    null,null,null,request_id,jsonb_build_object('operation','postObligationAutoPayment',
      'obligationId',obligation.id,'scheduleItemId',item.id,'ledgerVersion',ledger_result->'ledgerVersion'));
  return jsonb_build_object('insertedCount',1,'existingCount',0,'transactionId',transaction_id);
end $$;
revoke all on function private.post_obligation_auto_payment(uuid) from public,anon,authenticated,service_role,masarifi_api,masarifi_worker;

do $migration$
declare
  definition text:=pg_get_functiondef('private.execute_planning_claim(uuid,uuid,text,uuid)'::regprocedure);
  anchor text:='  else'||chr(10)||'    raise exception using errcode=''22023'',message=''PLANNING_JOB_INVALID'';';
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then
    raise exception 'OBLIGATION_AUTO_POST_EXECUTE_PRECONDITION';
  end if;
  execute replace(definition,anchor,
    '  elsif p_job_name=''planning.auto-payments.post'' then'||chr(10)||
    '    result:=private.post_obligation_auto_payment(p_resource_id);'||chr(10)||anchor);
end $migration$;

reset role;
revoke masarifi_migration from current_user granted by current_user;
