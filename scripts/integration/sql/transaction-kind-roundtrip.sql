do $test$
declare
  owner_id text:='qa_kind_'||gen_random_uuid();
  src text; account_a uuid; account_b uuid; txn uuid; entry public.transactions; totals bigint[];
begin
  insert into public.profiles(id,status) values(owner_id,'active');
  perform set_config('request.jwt.claims',json_build_object('sub',owner_id,'role','authenticated','sid','qa')::text,true);
  insert into public.tracking_preferences(user_id,enabled) values(owner_id,true);
  foreach src in array array['manual','voice','automatic','platform_assisted','tracking-import'] loop
    account_a:=gen_random_uuid(); account_b:=gen_random_uuid();
    insert into public.accounts(id,user_id,name,type,currency_code) values
      (account_a,owner_id,'Source '||src,'bank','SAR'),(account_b,owner_id,'Destination '||src,'bank','SAR');
    txn:=(private.post_transaction(owner_id,jsonb_build_object('kind','expense','amountMinor',100,'currency','SAR',
      'accountId',account_a,'title','QA edit','occurredAt',now(),'source',src))->>'transactionId')::uuid;
    perform private.revise_transaction(owner_id,txn,1,'{"kind":"income"}','QA income');
    begin
      perform private.revise_transaction(owner_id,txn,2,jsonb_build_object('kind','transfer','destinationAccountId',account_a),'QA invalid');
      raise exception 'same account accepted';
    exception when invalid_parameter_value then null; end;
    perform private.revise_transaction(owner_id,txn,2,jsonb_build_object('kind','transfer','destinationAccountId',account_b),'QA transfer');
    select * into strict entry from public.transactions where id=txn;
    select array[(select confirmed_minor from public.account_balances where account_id=account_a),
      (select confirmed_minor from public.account_balances where account_id=account_b)] into totals;
    if entry.kind<>'transfer' or entry.source<>src or entry.version<>3 or totals is distinct from array[-100,100]::bigint[] then
      raise exception 'invalid transfer % %',src,totals; end if;
    perform private.revise_transaction(owner_id,txn,3,jsonb_build_object('kind','expense','accountId',account_b),'QA expense');
    select array[(select confirmed_minor from public.account_balances where account_id=account_a),
      (select confirmed_minor from public.account_balances where account_id=account_b)] into totals;
    if totals is distinct from array[0,-100]::bigint[] then raise exception 'invalid expense % %',src,totals; end if;
    raise notice 'verified % expense / income / transfer / expense',src;
  end loop;
end $test$;
