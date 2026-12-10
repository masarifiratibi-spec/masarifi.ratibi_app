grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

do $migration$
declare
  definition text:=pg_get_functiondef('private.commit_tracking_nominal_capture_before_production(uuid,uuid)'::regprocedure);
  before_post text:='  if transaction_id is not null then';
  matched text:='        and not exists(select from public.duplicate_candidates d where d.right_transaction_id=t.id and d.resolution=''keep_existing'')';
begin
  if length(definition)-length(replace(definition,before_post,''))<>length(before_post)
    or length(definition)-length(replace(definition,matched,''))<>length(matched) then raise exception 'BANK_REPLAY_ANCHOR'; end if;
  -- An ambiguous new SMS still needs review. Only a verified different bank
  -- reference for the same provider and effect establishes a separate payment.
  definition:=replace(definition,matched,$guard$
        and not exists(select from public.duplicate_candidates d join public.import_items previous on previous.id=d.left_item_id
          where d.right_transaction_id=t.id and d.resolution in ('keep_existing','merge_details')
            and previous.user_id=i.user_id
            and previous.normalized_payload ? 'providerReferenceDigest' and i.normalized_payload ? 'providerReferenceDigest'
            and previous.normalized_payload->>'providerReferenceDigest'<>i.normalized_payload->>'providerReferenceDigest'
            and previous.normalized_payload#>>'{metadata,referenceScheme}'=i.normalized_payload#>>'{metadata,referenceScheme}'
            and private.tracking_nominal_source(previous.id)->>'provider'=private.tracking_nominal_source(i.id)->>'provider'
            and private.tracking_capture_effect_key(previous.normalized_payload)=private.tracking_capture_effect_key(i.normalized_payload))
$guard$);
  execute replace(definition,before_post,$body$
  if reservation->>'primaryItemId'<>i.id::text then
    select d.right_transaction_id into saved.id from public.duplicate_candidates d
      join public.import_items previous on previous.id=d.left_item_id and previous.user_id=d.user_id
      join public.obligation_payments op on op.user_id=d.user_id and op.transaction_id=d.right_transaction_id
      where d.user_id=i.user_id and previous.id=(reservation->>'primaryItemId')::uuid
        and previous.canonical_identity_hash=reservation->>'identityHash'
        and d.resolution in ('keep_existing','merge_details') and op.source='automatic' and op.transaction_ownership='created'
      order by d.decided_at,d.id limit 1;
    if found then
      update public.import_items set status='duplicate',transaction_id=saved.id where id=i.id;
      return jsonb_build_object('status','duplicate','transactionId',saved.id);
    end if;
  end if;
$body$||before_post);
end $migration$;

-- A pre-existing proposal for this obligation can precede schedule generation.
-- Keep the debit on hold until the owner decides which installment it pays.
do $migration$
declare
  definition text:=pg_get_functiondef('private.post_obligation_auto_payment(uuid)'::regprocedure);
  anchor text:='and (m.status<>''proposed'' or m.schedule_item_id is distinct from item.id)';
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then raise exception 'BANK_PROPOSAL_ANCHOR'; end if;
  execute replace(definition,anchor,'and m.status<>''proposed''');
end $migration$;

do $migration$
declare
  definition text:=pg_get_functiondef('private.claim_planning_auto_payments(uuid,integer,integer)'::regprocedure);
  anchor text:='and m.status=''rejected'';';
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then raise exception 'BANK_PROPOSAL_RETRY_ANCHOR'; end if;
  execute replace(definition,anchor,$guard$and (m.status='rejected' or
      (m.status='accepted' and not exists(select from public.obligation_payments op
        join public.obligation_payment_allocations a on a.payment_id=op.id
        where op.transaction_id=m.transaction_id and a.schedule_item_id=c.resource_id)));$guard$);
end $migration$;

reset role;
revoke masarifi_migration from current_user granted by current_user;
