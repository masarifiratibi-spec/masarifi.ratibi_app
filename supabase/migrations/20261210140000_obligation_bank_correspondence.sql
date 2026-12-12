grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- Both writers already hold the same owner ledger lock. An amount and account
-- identify a possible correspondence, never enough evidence to merge silently.
do $migration$
declare
  definition text:=pg_get_functiondef('private.commit_tracking_nominal_capture_before_production(uuid,uuid)'::regprocedure);
  anchor text:='    command:=jsonb_build_object(';
  body text:=$body$
    if i.normalized_payload->>'kind'='expense' then
      insert into public.duplicate_candidates(user_id,left_item_id,right_transaction_id,score,reasons)
      select i.user_id,i.id,t.id,0.8,array['amount_currency','obligation_auto_payment']
      from public.transactions t
      join public.obligation_payments op on op.user_id=t.user_id and op.transaction_id=t.id
      where t.user_id=i.user_id and t.kind='expense' and t.source='automatic'
        and op.transaction_ownership='created' and op.source='automatic'
        and t.amount_minor=abs(i.amount_minor) and t.currency_code=i.currency_code
        and exists(select from public.transaction_postings p where p.transaction_id=t.id and p.account_id::text=i.normalized_payload->>'accountId')
        and t.occurred_at<=coalesce(i.occurred_at,(i.normalized_payload->>'receivedAt')::timestamptz)
          + make_interval(secs=>coalesce((select duplicate_window_seconds from public.tracking_preferences where user_id=i.user_id),86400))
        and not exists(select from public.duplicate_candidates d where d.right_transaction_id=t.id and d.resolution='keep_existing')
      order by abs(extract(epoch from t.occurred_at-coalesce(i.occurred_at,(i.normalized_payload->>'receivedAt')::timestamptz))),t.id
      limit 1 on conflict(left_item_id,right_transaction_id) do nothing;
      if exists(select from public.duplicate_candidates d where d.left_item_id=i.id and d.status='proposed') then
        perform private.create_review_item(i.id,'duplicate_candidate',i.normalized_payload);
        return jsonb_build_object('status','review');
      end if;
    end if;
$body$;
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then raise exception 'BANK_CAPTURE_ANCHOR'; end if;
  execute replace(definition,anchor,body||anchor);
end $migration$;

do $migration$
declare
  definition text:=pg_get_functiondef('private.post_obligation_auto_payment(uuid)'::regprocedure);
  anchor text:='  ledger_result:=private.post_transaction(';
  body text:=$body$
  declare bank_id uuid; match_id uuid;
  begin
    select t.id into bank_id from public.transactions t
    where t.user_id=owner_id and t.status='confirmed' and t.deleted_at is null
      and t.source='tracking-import' and t.kind='expense' and t.amount_minor=amount and t.currency_code=obligation.currency_code
      and t.occurred_at>=item.due_at-make_interval(secs=>coalesce((select duplicate_window_seconds from public.tracking_preferences where user_id=owner_id),86400))
      and exists(select from public.transaction_postings p where p.transaction_id=t.id and p.account_id=obligation.default_account_id)
      and not exists(select from public.obligation_payments op where op.transaction_id=t.id and op.status='confirmed')
      and not exists(select from public.payment_matches m where m.transaction_id=t.id and m.obligation_id=obligation.id
        and (m.status<>'proposed' or m.schedule_item_id is distinct from item.id))
    order by abs(extract(epoch from t.occurred_at-item.due_at)),t.id limit 1;
    if bank_id is not null then
      insert into public.payment_matches(user_id,transaction_id,obligation_id,schedule_item_id,confidence,evidence)
      values(owner_id,bank_id,obligation.id,item.id,.80,'{"amountMatch":true,"accountMatch":true}')
      on conflict do nothing returning id into match_id;
      if match_id is not null then
        perform private.enqueue_outbox_event('planning.payment_match_proposed','payment-match',match_id,
          jsonb_build_object('matchId',match_id,'obligationId',obligation.id,'transactionId',bank_id,
            'userId',owner_id,'aggregateVersion',1,'status','proposed','ledgerVersion',0,'requestId',request_id));
      else
        select m.id into match_id from public.payment_matches m where m.transaction_id=bank_id and m.obligation_id=obligation.id;
      end if;
      return jsonb_build_object('insertedCount',0,'existingCount',1,'awaitingMatchId',match_id);
    end if;
  end;
$body$;
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then raise exception 'BANK_PAYMENT_ANCHOR'; end if;
  execute replace(definition,anchor,body||anchor);
end $migration$;

-- Re-open only a claim that never debited the ledger and whose match was rejected.
do $migration$
declare
  definition text:=pg_get_functiondef('private.claim_planning_auto_payments(uuid,integer,integer)'::regprocedure);
  anchor text:='  insert into private.planning_job_claims';
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then raise exception 'BANK_MATCH_RETRY_ANCHOR'; end if;
  execute replace(definition,anchor,$sql$
  delete from private.planning_job_claims c using public.payment_matches m
  where c.job_name='planning.auto-payments.post' and c.status='completed'
    and c.result->>'awaitingMatchId'=m.id::text and m.status='rejected';
$sql$||anchor);
end $migration$;

reset role;
revoke masarifi_migration from current_user granted by current_user;
