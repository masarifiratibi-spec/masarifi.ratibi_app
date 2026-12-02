-- Run on a disposable migrated database. The fixture and all writes roll back.
begin;
set local timezone='UTC';
do $test$
declare
  owner_id text='t6-fixture-'||gen_random_uuid();
  bid uuid=gen_random_uuid(); target uuid; donor uuid; data jsonb; alert jsonb; cmd jsonb;
  replay_count integer;
begin
  insert into public.profiles(id,timezone) values(owner_id,'UTC');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  select min(id::text)::uuid,max(id::text)::uuid into target,donor from public.categories where kind='expense' and user_id is null;
  insert into public.budgets(id,user_id,name,currency_code,total_minor,period_start,period_end,status)
    values(bid,owner_id,'T6','SAR',340000,current_date-19,current_date+11,'active');
  insert into public.budget_categories(user_id,budget_id,category_id,limit_minor,rollover_minor)
    values(owner_id,bid,target,180000,1000),(owner_id,bid,donor,160000,2000);
  insert into public.transactions(user_id,category_id,kind,amount_minor,currency_code,title,occurred_at,status)
    values(owner_id,target,'expense',142200,'SAR','79 percent',current_date-1,'confirmed'),
          (owner_id,donor,'expense',64000,'SAR','Donor spend',current_date-1,'confirmed');
  data=private.read_budget_alerts(owner_id,bid);
  assert jsonb_array_length(data->'alerts')=0,'under threshold';
  insert into public.transactions(user_id,category_id,kind,amount_minor,currency_code,title,occurred_at,status)
    values(owner_id,target,'expense',9800,'SAR','Cross threshold',current_date-1,'confirmed');
  data=private.read_budget_alerts(owner_id,bid);
  alert=data->'alerts'->0;
  assert alert->>'threshold'='80' and alert->>'amount'='30000' and alert->>'overrun'='68000','poster math';
  perform private.read_budget_alerts(owner_id,bid);
  select count(*) into replay_count from private.outbox_events where aggregate_id=(alert->>'id')::uuid;
  assert replay_count=1,'one event per threshold';
  cmd=jsonb_build_object('budgetId',bid,'alertId',alert->>'id','revision',alert->>'revision','action','apply');
  insert into public.transactions(user_id,category_id,kind,amount_minor,currency_code,title,occurred_at,status)
    values(owner_id,donor,'expense',100,'SAR','Concurrent donor spend',now(),'confirmed');
  begin perform private.move_budget_allocation(owner_id,cmd); raise exception 'accepted stale suggestion';
  exception when raise_exception then if sqlerrm<>'VERSION_CONFLICT' then raise; end if; end;
  alert=private.read_budget_alerts(owner_id,bid)->'alerts'->0;
  cmd=cmd||jsonb_build_object('revision',alert->>'revision');
  perform private.move_budget_allocation(owner_id,cmd);
  assert (select limit_minor=210000 and rollover_minor=1000 from public.budget_categories where budget_id=bid and category_id=target);
  assert (select limit_minor=130000 and rollover_minor=2000 from public.budget_categories where budget_id=bid and category_id=donor);
  begin perform private.move_budget_allocation(owner_id,cmd); raise exception 'applied twice';
  exception when raise_exception then if sqlerrm<>'VERSION_CONFLICT' then raise; end if; end;
  insert into public.transactions(user_id,category_id,kind,amount_minor,currency_code,title,occurred_at,status)
    values(owner_id,target,'expense',40000,'SAR','Cross 90',now(),'confirmed');
  alert=private.read_budget_alerts(owner_id,bid)->'alerts'->0;
  assert alert->>'threshold'='90';
  perform private.move_budget_allocation(owner_id,jsonb_build_object('budgetId',bid,'alertId',alert->>'id','revision',alert->>'revision','action','dismiss'));
  assert private.read_budget_alerts(owner_id,bid)->'alerts'='[]'::jsonb,'dismissal persists';
  insert into public.transactions(user_id,category_id,kind,amount_minor,currency_code,title,occurred_at,status)
    values(owner_id,target,'expense',18000,'SAR','Cross 100',now(),'confirmed');
  assert private.read_budget_alerts(owner_id,bid)->'alerts'->0->>'threshold'='100','higher threshold restored';
  -- Both source and destination history are recent enough, but the donor has no safe surplus.
  insert into public.transactions(user_id,category_id,kind,amount_minor,currency_code,title,occurred_at,status)
    values(owner_id,donor,'expense',60000,'SAR','Donor usage',now(),'confirmed');
  alert=private.read_budget_alerts(owner_id,bid)->'alerts'->0;
  assert alert->>'amount' is null,'no unsafe donor';
  begin
    perform private.move_budget_allocation(owner_id,jsonb_build_object('budgetId',bid,'expectedVersion',
      (select version from public.budgets where id=bid),'fromCategoryId',donor,'toCategoryId',target,'amountMinor','30000'));
    raise exception 'manual move below spend accepted';
  exception when raise_exception then if sqlerrm<>'BUDGET_ALLOCATION_INVALID' then raise; end if; end;
  update public.budgets set period_start=current_date-2 where id=bid;
  alert=private.read_budget_alerts(owner_id,bid)->'alerts'->0;
  assert alert is not null and alert->>'overrun' is null and alert->>'amount' is null,'short history';
  update public.budgets set period_start=current_date-31, period_end=current_date-1 where id=bid;
  assert private.read_budget_alerts(owner_id,bid)->'alerts'='[]'::jsonb,'expired period';
end
$test$;
rollback;
