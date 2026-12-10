grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

create table private.sms_history_cancellations (
  user_id text references public.profiles(id) on delete cascade,
  run_id uuid, removed integer not null default 0,
  primary key(user_id,run_id)
);
create table private.sms_history_postings (
  user_id text not null, run_id uuid not null, transaction_id uuid primary key, posted_version bigint not null,
  foreign key(transaction_id,user_id) references public.transactions(id,user_id) on delete cascade
);
create index sms_history_postings_run on private.sms_history_postings(user_id,run_id);
revoke all on private.sms_history_cancellations,private.sms_history_postings from public,anon,authenticated,service_role,masarifi_api,masarifi_worker;

do $migration$
declare
  definition text:=pg_get_functiondef('private.commit_tracking_nominal_capture_before_production(uuid,uuid)'::regprocedure);
  before_post text:='  finalized:=private.finalize_import_session(';
  after_post text:='    transaction_id:=(result->>''transactionId'')::uuid;';
begin
  if length(definition)-length(replace(definition,before_post,''))<>length(before_post) or
    length(definition)-length(replace(definition,after_post,''))<>length(after_post) then raise exception 'SMS_HISTORY_POST_ANCHOR'; end if;
  definition:=replace(definition,before_post,$body$
  if i.normalized_payload#>>'{metadata,captureMode}'='sms_history_v1' and
     exists(select from private.sms_history_cancellations c where c.user_id=i.user_id and c.run_id=(i.normalized_payload#>>'{metadata,historyRunId}')::uuid) then
    update public.import_items set status='rejected' where id=i.id;
    return jsonb_build_object('status','rejected');
  end if;
$body$||before_post);
  execute replace(definition,after_post,after_post||$body$
    if i.normalized_payload#>>'{metadata,captureMode}'='sms_history_v1' and i.normalized_payload#>>'{metadata,historyRunId}' is not null then
      insert into private.sms_history_postings values(i.user_id,(i.normalized_payload#>>'{metadata,historyRunId}')::uuid,transaction_id,(result->>'version')::bigint);
    end if;
$body$);
end $migration$;

-- Suppress late arrivals before the parser can create a review or an automatic posting.
do $migration$
declare
  definition text:=pg_get_functiondef('private.finalize_import_session(uuid,uuid)'::regprocedure);
  anchor text:='  result := private.finalize_import_session_before_wallet_review(';
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then raise exception 'SMS_HISTORY_FINALIZE_ANCHOR'; end if;
  execute replace(definition,anchor,$guard$
  perform pg_advisory_xact_lock(hashtextextended(s.user_id,0))
    from public.import_sessions s where s.id=p_session_id and s.claim_token=p_fence_token and s.lease_until>clock_timestamp()
      and exists(select from public.import_items i where i.session_id=s.id and i.normalized_payload#>>'{metadata,historyRunId}' is not null);
  update public.import_items i set status='rejected' from public.import_sessions s,private.sms_history_cancellations c
    where i.session_id=s.id and s.id=p_session_id and s.claim_token=p_fence_token and s.lease_until>clock_timestamp()
      and c.user_id=i.user_id and i.status='parsed' and i.normalized_payload#>>'{metadata,captureMode}'='sms_history_v1'
      and i.normalized_payload#>>'{metadata,historyRunId}'=c.run_id::text;
$guard$||anchor);
end $migration$;

create function private.undo_sms_history(p_owner text,p_run uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r record; result jsonb; num integer:=0; total integer; request_id text:=p_run::text;
begin
  perform private.ledger_begin(p_owner);
  insert into private.sms_history_cancellations(user_id,run_id) values(p_owner,p_run) on conflict do nothing;
  -- A review already being decided by the owner has its own leased command.
  with dismissed as (
    update public.review_items review set status='rejected',reviewed_at=clock_timestamp(),reviewed_by=p_owner,
      decision_action=null,decision_token=null,decision_lease_until=null
    from public.import_items i where review.user_id=p_owner and i.id=review.import_item_id
      and i.normalized_payload#>>'{metadata,historyRunId}'=p_run::text and review.status='pending'
      and (review.decision_lease_until is null or review.decision_lease_until<clock_timestamp())
    returning review.import_item_id
  )
  update public.import_items i set status='rejected' from dismissed d where i.id=d.import_item_id and i.status='review';
  for r in select h.transaction_id,h.posted_version,t.status,t.version from private.sms_history_postings h
    join public.transactions t on (t.id,t.user_id)=(h.transaction_id,h.user_id)
    where h.user_id=p_owner and h.run_id=p_run order by h.transaction_id limit 20 for update of t loop
    if r.status='confirmed' then
      result:=private.soft_delete_transaction(p_owner,r.transaction_id,r.posted_version,'Undo old SMS import');
      perform private.enqueue_outbox_event('transaction.deleted','transaction',r.transaction_id,jsonb_build_object(
        'transactionId',r.transaction_id,'version',result->'version','ledgerVersion',result->'ledgerVersion',
        'undoExpiresAt',(select undo_expires_at from public.transactions where id=r.transaction_id),'requestId',request_id));
      perform private.enqueue_outbox_event('balance.changed','transaction',r.transaction_id,jsonb_build_object(
        'transactionId',r.transaction_id,'accountIds',private.ledger_account_ids(r.transaction_id),'ledgerVersion',result->'ledgerVersion','requestId',request_id));
      perform audit.append_event(p_owner,'user','transaction.deleted','transaction',r.transaction_id::text,null,null,null,
        request_id,jsonb_build_object('operation','undoSmsHistory','version',result->'version'));
      num:=num+1;
    end if;
    delete from private.sms_history_postings where transaction_id=r.transaction_id;
  end loop;
  update private.sms_history_cancellations set removed=removed+num where user_id=p_owner and run_id=p_run returning removed into total;
  return jsonb_build_object('removed',total,'complete',not exists(select from private.sms_history_postings where user_id=p_owner and run_id=p_run));
end $$;
revoke all on function private.undo_sms_history(text,uuid) from public,anon,authenticated,service_role,masarifi_worker;
grant execute on function private.undo_sms_history(text,uuid) to masarifi_api;

reset role;
revoke masarifi_migration from current_user granted by current_user;
