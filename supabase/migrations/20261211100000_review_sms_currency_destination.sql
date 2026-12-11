-- Spec 008. Resolve missing SMS destinations through an explicit owner choice.
set local lock_timeout = '2s';

do $role$
begin
  if pg_has_role(current_user,'masarifi_migration','SET') then
    perform set_config('masarifi.sms_review_grant','existing',true);
  else
    if exists(select from pg_auth_members where roleid='masarifi_migration'::regrole
      and member=current_user::regrole and grantor=current_user::regrole) then
      raise exception 'Review existing self-granted migration membership';
    end if;
    execute format('grant masarifi_migration to %I with set true, inherit false granted by %I',current_user,current_user);
    perform set_config('masarifi.sms_review_grant','temporary',true);
  end if;
end $role$;
set local role masarifi_migration;

create function private.is_sms_currency_review(p_reason text) returns boolean
language sql immutable strict set search_path='' as $$
  select p_reason in ('source_currency_required','source_currency_account_required',
                      'source_currency_account_ambiguous','source_currency_account_invalid')
$$;

create index review_items_sms_currency_choice_idx on public.review_items(import_item_id,reviewed_at desc,id desc)
where status='edited' and reason in ('source_currency_required','source_currency_account_required','source_currency_account_ambiguous','source_currency_account_invalid');

-- Only this server-owned decision can select a destination. Payload metadata is not proof.
create function private.sms_currency_choice(p_item uuid) returns jsonb
language sql stable set search_path='' as $$
  select r.accepted_values from public.review_items r
    where r.import_item_id=p_item and r.status='edited' and private.is_sms_currency_review(r.reason)
    order by r.reviewed_at desc,r.id desc limit 1
$$;

-- Retain the original classifier's currency (including a true absence) and source decimal.
-- All remaining source, configuration, duplicate and ledger checks still run in the worker.
do $migration$
declare
  body text:=pg_get_functiondef('private.tracking_currency_destination(uuid)'::regprocedure);
  decl text:='currency text; preferred text;';
  enabled_check text:='  if cohort.currency_account_policy is distinct from';
  currency_read text:='currency:=i.normalized_payload#>>''{classification,currency}'';';
  admitted text:='  admitted:=i.normalized_payload->>''accountId'';';
begin
  if strpos(body,decl)=0 or strpos(body,enabled_check)=0 or strpos(body,currency_read)=0 or strpos(body,admitted)=0
    then raise exception 'SMS_CURRENCY_DESTINATION_PRECONDITION'; end if;
  body:=replace(body,decl,'choice jsonb; '||decl);
  body:=replace(body,enabled_check,$guard$
  if i.normalized_payload#>>'{transport,channel}'='android_sms' then choice:=private.sms_currency_choice(i.id); end if;
  if choice is not null and cohort.currency_account_policy is distinct from 'source_currency_v1'
    then return '{"enabled":true,"reason":"source_currency_policy_unavailable"}'::jsonb; end if;
$guard$||enabled_check);
  body:=replace(body,currency_read,'currency:=coalesce(i.normalized_payload#>>''{classification,currency}'',choice->>''currency'');');
  execute replace(body,admitted,$choice$
  if choice is not null then
    if choice->>'currency'=currency and exists(select 1 from public.accounts a
      where a.id=(choice->>'accountId')::uuid and a.user_id=i.user_id and a.currency_code=currency
        and a.status='active' and a.deleted_at is null and a.automatic_tracking_enabled) then
      return jsonb_build_object('enabled',true,'accountId',choice->>'accountId','currency',currency,'amountMinor',amount::bigint);
    end if;
    return '{"enabled":true,"reason":"source_currency_account_invalid"}'::jsonb;
  end if;
$choice$||admitted);
end $migration$;

create function private.open_sms_currency_review(p_item uuid) returns boolean
language plpgsql set search_path='' as $$
declare i public.import_items; reason text; destination jsonb; proposal jsonb; previous text;
begin
  select * into i from public.import_items where id=p_item and status='parsed'
    and normalized_payload#>>'{transport,channel}'='android_sms'
    and normalized_payload->>'accountingPolicy'='default_account_nominal_v1'
    and normalized_payload#>>'{metadata,sourceAdmissionPolicy}'='financial_content_v1'
    and normalized_payload#>>'{classification,status}'='completed'
    and normalized_payload#>>'{classification,direction}' in ('incoming','outgoing')
    and normalized_payload#>>'{classification,disposition}' is distinct from 'ignore'
    and normalized_payload#>>'{classification,subtype}' is distinct from 'card_repayment'
    and exists(select from public.import_sessions s where s.id=session_id and s.schema_version=3 and s.source_type='sms');
  if not found then return false; end if;
  destination:=private.tracking_currency_destination(i.id);
  if destination->>'enabled' is distinct from 'true' then return false; end if;
  reason:=destination->>'reason';
  previous:=i.normalized_payload->>'diagnosticReason';
  if private.is_sms_currency_review(previous) and private.sms_currency_choice(i.id) is null then
    reason:=previous;
  end if;
  if not coalesce(private.is_sms_currency_review(reason),false)
    or private.tracking_nominal_source(i.id)->>'eligible' is distinct from 'true'
    then return false; end if;
  -- Never offer a fallback account, fallback currency or guessed minor-unit amount.
  proposal:=jsonb_strip_nulls(jsonb_build_object(
    'sourceAmountDecimal',i.normalized_payload->>'sourceAmountDecimal',
    'currency',i.normalized_payload#>>'{classification,currency}',
    'kind',case when i.normalized_payload#>>'{classification,direction}'='incoming' then 'income' else 'expense' end,
    'occurredAt',coalesce(i.occurred_at,(i.normalized_payload->>'receivedAt')::timestamptz)));
  update public.import_items set normalized_payload=normalized_payload||jsonb_build_object('diagnosticReason',reason)
    where id=i.id and normalized_payload->>'diagnosticReason' is distinct from reason;
  perform private.create_review_item(i.id,reason,proposal);
  return true;
end $$;

-- The outer history finalizer already excludes cancelled rounds. The inner one
-- verifies the lease and device consent before this branch handles a parsed SMS.
do $migration$
declare
  body text:=pg_get_functiondef('private.finalize_import_session_before_wallet_review(uuid,uuid)'::regprocedure);
  pref text:='      if exists(select 1 from public.tracking_preferences where user_id=i.user_id and review_required) then';
  tail text:='  end loop;'||chr(10)||'  return private.finalize_import_session_before_production(';
  auto_body text:=pg_get_functiondef('private.tracking_capture_auto_enabled(uuid)'::regprocedure);
  auto_pref text:='and not p.review_required';
begin
  if strpos(body,pref)=0 or strpos(body,tail)=0 or strpos(auto_body,auto_pref)=0
    then raise exception 'SMS_CURRENCY_CONSENT_PRECONDITION'; end if;
  -- Managed installations with review-always still require one explicit per-item decision.
  body:=replace(body,pref,$pref$
      if exists(select 1 from public.tracking_preferences where user_id=i.user_id and review_required) then
        if private.open_sms_currency_review(i.id) or private.sms_currency_choice(i.id) is not null then continue; end if;
$pref$);
  execute replace(body,tail,'    if s.schema_version=3 and i.normalized_payload#>>''{transport,channel}''=''android_sms'' then perform private.open_sms_currency_review(i.id); end if;'||chr(10)||tail);
  execute replace(auto_body,auto_pref,'and (not p.review_required or private.sms_currency_choice(i.id) is not null)');
end $migration$;

-- Match the ledger/undo owner lock order before the ordinary live-SMS finalizer
-- takes its session row lock. The previous guard already covered history.
do $migration$
declare
  body text:=pg_get_functiondef('private.finalize_import_session(uuid,uuid)'::regprocedure);
  guard text:='and i.normalized_payload#>>''{metadata,historyRunId}'' is not null);';
begin
  if strpos(body,guard)=0 then raise exception 'SMS_CURRENCY_WORKER_LOCK_PRECONDITION'; end if;
  execute replace(body,guard,'and (i.normalized_payload#>>''{metadata,historyRunId}'' is not null or i.normalized_payload#>>''{transport,channel}''=''android_sms''));');
end $migration$;

-- Prevent an older API or client from entering its independent generic ledger
-- write after acquiring a review lease. Rejection remains nonfinancial.
do $migration$
declare body text; proc regprocedure; anchor text;
begin
  foreach proc in array array['private.claim_review_decision(text,uuid,text,bigint,uuid,integer)'::regprocedure,
                              'private.decide_review_item(text,uuid,text,jsonb,uuid,uuid,uuid)'::regprocedure] loop
    body:=pg_get_functiondef(proc);
    anchor:='  select * into r from public.review_items where id=p_review_id and user_id=p_user_id for update;';
    if strpos(body,anchor)=0 then raise exception 'SMS_CURRENCY_REVIEW_DECISION_PRECONDITION'; end if;
    execute replace(body,anchor,$lock$
  if exists(select from public.review_items where id=p_review_id and user_id=p_user_id
            and private.is_sms_currency_review(reason)) then
    perform pg_advisory_xact_lock(hashtextextended(p_user_id,0));
  end if;
$lock$||anchor||$guard$
  if p_decision<>'reject' and private.is_sms_currency_review(r.reason) then
    raise exception using errcode='22023',message='TRACKING_SMS_CURRENCY_SELECTION_REQUIRED';
  end if;
$guard$);
  end loop;
end $migration$;


-- Confirm the exact selection and wake the same fenced worker. This transaction
-- never posts money. The worker still matches duplicates, enforces its financial
-- limits and can request a different review if the evidence requires it.
create function private.confirm_sms_currency_review(
  p_owner text,p_review uuid,p_expected_version bigint,p_decision_token uuid,p_patch jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  r public.review_items; i public.import_items; s public.import_sessions;
  currency text; amount numeric; decimal_text text; minor_units integer; choice jsonb;
begin
  perform private.assert_active_profile(p_owner);
  if p_review is null or p_expected_version is null or p_expected_version<1 or p_decision_token is null
    or jsonb_typeof(p_patch) is distinct from 'object' then
    raise exception using errcode='22023',message='TRACKING_SMS_CURRENCY_SELECTION_INVALID';
  end if;
  if (p_patch-array['accountId','currency'])<>'{}'::jsonb
    or jsonb_typeof(p_patch->'accountId') is distinct from 'string'
    or jsonb_typeof(p_patch->'currency') is distinct from 'string'
    or (p_patch->>'accountId')!~*'^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
    or (p_patch->>'currency')!~'^[A-Z]{3}$' then
    raise exception using errcode='22023',message='TRACKING_SMS_CURRENCY_SELECTION_INVALID';
  end if;
  currency:=p_patch->>'currency';
  choice:=jsonb_build_object('accountId',(p_patch->>'accountId')::uuid,'currency',currency);
  perform pg_advisory_xact_lock(hashtextextended(p_owner,0));
  select session.* into s from public.review_items review
    join public.import_items item on (item.id,item.user_id)=(review.import_item_id,review.user_id)
    join public.import_sessions session on (session.id,session.user_id)=(item.session_id,item.user_id)
    where review.id=p_review and review.user_id=p_owner and private.is_sms_currency_review(review.reason)
      and session.schema_version=3 and session.source_type='sms'
      and item.normalized_payload#>>'{transport,channel}'='android_sms'
    for update of session;
  if s.id is null then raise exception using errcode='P0002',message='REVIEW_NOT_FOUND'; end if;
  select * into strict r from public.review_items where id=p_review and user_id=p_owner for update;
  if r.status='edited' and r.decision_token=p_decision_token and r.accepted_values=choice then
    return (to_jsonb(r)-'user_id'-'decision_token'-'decision_lease_until')||'{"postingStatus":"queued"}'::jsonb;
  end if;
  select * into strict i from public.import_items where id=r.import_item_id and user_id=p_owner for update;
  if r.status<>'pending' or r.version<>p_expected_version or i.status<>'review' or s.status in ('failed','cancelled')
    or (r.decision_token is not null and r.decision_lease_until>clock_timestamp())
    or exists(select from private.sms_history_cancellations c where c.user_id=p_owner
              and c.run_id::text=i.normalized_payload#>>'{metadata,historyRunId}') then
    raise exception using errcode='40001',message='REVIEW_VERSION_CONFLICT';
  end if;
  if i.normalized_payload#>>'{classification,currency}' is not null
    and i.normalized_payload#>>'{classification,currency}'<>currency then
    raise exception using errcode='22023',message='TRACKING_SMS_CURRENCY_SELECTION_INVALID';
  end if;
  select c.minor_unit into minor_units from public.accounts a join public.currencies c on c.code=a.currency_code
    where a.id=(choice->>'accountId')::uuid and a.user_id=p_owner and a.status='active'
      and a.deleted_at is null and a.automatic_tracking_enabled and c.enabled and c.code=currency
    for share of a,c;
  decimal_text:=i.normalized_payload->>'sourceAmountDecimal';
  if minor_units is null or decimal_text is null or decimal_text !~ '^(0|[1-9][0-9]{0,15})(\.[0-9]{1,3})?$' then
    raise exception using errcode='22023',message='TRACKING_SMS_CURRENCY_SELECTION_INVALID';
  end if;
  amount:=decimal_text::numeric*power(10::numeric,minor_units);
  if amount<>trunc(amount) or amount not between 1 and 9007199254740991 then
    raise exception using errcode='22023',message='TRACKING_SMS_CURRENCY_SELECTION_INVALID';
  end if;
  update public.review_items set status='edited',decision_action='edit_accept',decision_token=p_decision_token,
    decision_lease_until=null,reviewed_at=clock_timestamp(),reviewed_by=p_owner,accepted_values=choice
    where id=r.id returning * into r;
  update public.import_items set status='parsed',normalized_payload=normalized_payload-'diagnosticReason'
    where id=i.id;
  -- Multiple reviews may belong to the same import. Preserve any active worker's lease.
  update public.import_sessions set status='received',next_attempt_at=clock_timestamp(),completed_at=null,last_error_code=null
    where id=s.id and status<>'processing';
  perform private.enqueue_outbox_event('tracking.review.resolved.v1','review-item',r.id,
    jsonb_build_object('reviewId',r.id,'itemId',i.id,'resolution','edit_accept','version',r.version,'occurredAt',clock_timestamp()));
  perform audit.append_event(p_owner,'user','tracking.review-resolved','review_item',r.id::text,null,null,null,
    private.tracking_request_id(),jsonb_build_object('decision','edit_accept','version',r.version));
  return (to_jsonb(r)-'user_id'-'decision_token'-'decision_lease_until')||'{"postingStatus":"queued"}'::jsonb;
end $$;

-- Hold the explicitly selected account stable across the worker's final
-- eligibility check and ledger write, even if a settings update races the worker.
do $migration$
declare
  body text:=pg_get_functiondef('private.commit_tracking_nominal_capture(uuid,uuid)'::regprocedure);
  device_guard text:='  if i.status<>''accepted'' and private.lock_tracking_installation(';
  anchor text:='  return private.commit_tracking_nominal_capture_before_production(p_item,p_fence);';
begin
  if strpos(body,device_guard)=0 or strpos(body,anchor)=0 then raise exception 'SMS_CURRENCY_WORKER_POST_PRECONDITION'; end if;
  body:=replace(body,device_guard,$owner$
  if i.status='parsed' and private.sms_currency_choice(i.id) is not null then
    perform pg_advisory_xact_lock(hashtextextended(i.user_id,0));
  end if;
$owner$||device_guard);
  execute replace(body,anchor,$hold$
  if i.status='parsed' and private.sms_currency_choice(i.id) is not null then
    perform 1 from public.accounts a join public.currencies c on c.code=a.currency_code
      where a.id=(private.sms_currency_choice(i.id)->>'accountId')::uuid and a.user_id=i.user_id
      for share of a,c;
  end if;
$hold$||anchor);
end $migration$;

-- Ordinary deferred v3 imports are already retried. Wake older terminal
-- receipts with an outstanding parsed SMS. Never reopen cancelled or failed imports.
update public.import_sessions s set status='received',next_attempt_at=clock_timestamp(),completed_at=null
where s.source_type='sms' and s.schema_version=3 and s.status in ('review','complete') and s.claim_token is null
  and exists(select from public.import_items i where i.session_id=s.id and i.status='parsed'
    and i.normalized_payload#>>'{transport,channel}'='android_sms'
    and private.is_sms_currency_review(i.normalized_payload->>'diagnosticReason')
    and not exists(select from private.sms_history_cancellations c where c.user_id=i.user_id
      and c.run_id::text=i.normalized_payload#>>'{metadata,historyRunId}'));

revoke all on function private.is_sms_currency_review(text),private.sms_currency_choice(uuid),
  private.open_sms_currency_review(uuid),private.confirm_sms_currency_review(text,uuid,bigint,uuid,jsonb)
  from public,anon,authenticated,service_role,masarifi_api,masarifi_worker;
grant execute on function private.confirm_sms_currency_review(text,uuid,bigint,uuid,jsonb) to masarifi_api;

reset role;
do $role$
begin
  if current_setting('masarifi.sms_review_grant')='temporary' then
    execute format('revoke masarifi_migration from %I granted by %I',current_user,current_user);
  end if;
end $role$;
