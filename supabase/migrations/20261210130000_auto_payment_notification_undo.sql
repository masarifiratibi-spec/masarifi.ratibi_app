grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- Keep the existing owner, action-expiry and notification-version checks. The
-- financial operation and notification acknowledgement commit or roll back together.
do $migration$
declare
  definition text := pg_get_functiondef('private.mark_notification(text,uuid,bigint,boolean,boolean,text)'::regprocedure);
  anchor text := '  perform private.enqueue_outbox_event(case when p_action';
  body text := $undo$
  if p_action and p_action_key='undo' and row_value.type='transaction.created' then
    declare payment record;
    begin
      select op.*, (e.payload->>'version')::bigint as posted_version into payment
      from private.outbox_events e
      join public.obligation_payments op on op.transaction_id=e.aggregate_id and op.user_id=p_user_id
      join public.obligation_payment_allocations a on a.payment_id=op.id and a.user_id=op.user_id
      join private.planning_job_claims j on j.job_name='planning.auto-payments.post'
        and j.natural_key=a.schedule_item_id::text and j.status='completed'
        and j.result->>'transactionId'=op.transaction_id::text
      where e.id=row_value.source_event_id and e.event_type='transaction.created'
        and e.aggregate_type='transaction' and op.transaction_ownership='created' and op.source='automatic';
      if found and payment.status='confirmed' then
        perform private.ledger_begin(p_user_id);
        perform 1 from public.transactions t where t.id=payment.transaction_id and t.user_id=p_user_id
          and t.version=payment.posted_version and t.status='confirmed' for update;
        if not found then raise exception using errcode='40001',message='NOTIFICATION_STALE'; end if;
        perform private.allocate_obligation_payment_core(p_user_id,jsonb_build_object(
          'operation','reverse','obligationId',payment.obligation_id,'paymentId',payment.id,
          'expectedVersion',payment.version,'operationId',extensions.gen_random_uuid(),'requestId',p_id::text
        ),'created');
      end if;
    end;
  end if;
$undo$;
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then
    raise exception 'AUTO_PAYMENT_NOTIFICATION_UNDO_PRECONDITION';
  end if;
  execute replace(definition,anchor,body||anchor);
end $migration$;

reset role;
revoke masarifi_migration from current_user granted by current_user;
