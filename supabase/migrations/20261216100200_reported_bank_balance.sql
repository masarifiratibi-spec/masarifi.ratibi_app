grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- This command never edits imported income/expense or overwrites a balance.
-- The adjustment can be undone through the existing ledger delete/restore commands.
create function private.apply_reported_balance(p_owner text, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  account uuid := (p->>'accountId')::uuid;
  device uuid := (p->>'deviceId')::uuid;
  observed timestamptz := (p->>'observedAt')::timestamptz;
  received timestamptz := (p->>'receivedAt')::timestamptz;
  reported bigint := (p->>'balanceMinor')::bigint;
  before_minor bigint;
  delta bigint;
  adjustment_id uuid;
  entry_version bigint;
  skipped constant jsonb := '{"adjusted":false}'::jsonb;
begin
  perform private.ledger_begin(p_owner);
  if observed is null or received is null or reported is null or reported not between 0 and 9007199254740991
    or observed > received or received > clock_timestamp() or received-observed > interval '2 minutes'
    or observed < clock_timestamp()-interval '5 minutes'
    or p->>'currency' is distinct from 'AED' or coalesce(p->>'sourceItemKey','') !~ '^sha256:[a-f0-9]{64}$'
    or not private.tracking_installation_active(p_owner,device) then return skipped; end if;

  perform 1 from private.tracking_installations i
    where i.user_id=p_owner and i.tracking_device_id=device and not i.authority_revoked
      and i.clerk_session_id=(current_setting('request.jwt.claims',true)::jsonb->>'sid')
      and i.sources->>'smsEnabled'='true' and (i.sources->>'smsActivatedAt')::timestamptz<=observed for share;
  if not found then return skipped; end if;

  perform 1 from public.accounts a
    join public.tracking_account_bindings b on b.account_id=a.id and b.user_id=a.user_id
    join public.user_sender_rules r on r.user_id=a.user_id and r.enabled and r.trusted
    where a.id=account and a.user_id=p_owner and a.type='bank' and a.status='active'
      and a.automatic_tracking_enabled and a.currency_code='AED' and a.last_four=p->>'suffix'
      and b.enabled and b.provider=p->>'provider' and b.role='account' and b.suffix=p->>'suffix'
      and lower(r.sender_pattern)=lower(p->>'sender')
      and exists(select from public.tracking_rule_channels c join public.tracking_rule_releases rel on rel.id=c.release_id
        cross join lateral jsonb_array_elements(rel.snapshot->'providers') pr
        cross join lateral jsonb_array_elements_text(pr->'senders') s
        where c.environment='default' and c.market='global' and c.channel='all' and rel.status='published'
          and pr->>'providerKey'=b.provider and pr->>'country'='AE' and lower(s.value)=lower(r.sender_pattern))
    for share of a,b,r;
  if not found then return skipped; end if;

  if exists(select from public.import_items i where i.user_id=p_owner and i.status in ('review','parsed')
            and (i.occurred_at is null or i.occurred_at<=observed) and (i.currency_code is null or i.currency_code='AED'))
    or exists(select from public.transactions t where t.user_id=p_owner and t.source='bank-balance'
            and t.external_ref=p->>'sourceItemKey')
    or exists(select from public.transaction_postings tp where tp.account_id=account and
            (tp.occurred_at>observed or tp.clearing_state='pending' or
            (tp.occurred_at=observed and tp.posting_role='adjustment')))
    then return skipped; end if;
  -- A standalone balance report is not proof of an accepted ledger event.
  if (p->>'hasMovement')::boolean is not true or not exists(
    select from public.import_items i join public.transaction_postings tp on tp.transaction_id=i.transaction_id
    where i.user_id=p_owner and i.source_item_key=p->>'sourceItemKey' and i.status='accepted'
      and tp.account_id=account and tp.clearing_state='confirmed' and tp.occurred_at=observed
  ) then return skipped; end if;

  select confirmed_minor into before_minor from public.account_balances
    where account_id=account and pending_minor=0 for update;
  if not found or before_minor=reported then return skipped; end if;
  delta:=reported-before_minor;
  if abs(delta)>9007199254740991 then return skipped; end if;
  entry_version:=private.ledger_next_version(p_owner);
  insert into public.transactions(user_id,kind,amount_minor,currency_code,title,note,occurred_at,source,external_ref)
    values(p_owner,'adjustment',abs(delta),'AED','Bank balance reconciliation',
      'AED minor units: '||before_minor||' -> '||reported,observed,'bank-balance',p->>'sourceItemKey')
    returning id into adjustment_id;
  perform private.ledger_apply_posting(adjustment_id,account,delta,'confirmed','adjustment',observed,entry_version);
  perform audit.append_event(p_owner,'user','transaction.created','transaction',adjustment_id::text,null,
    'sha256:'||encode(extensions.digest(adjustment_id::text||':1','sha256'),'hex'),null,p->>'sourceItemKey',
    jsonb_build_object('operation','tracking.balance.adjust','version',1,'ledgerVersion',entry_version));
  return jsonb_build_object('adjusted',true,'transactionId',adjustment_id);
end $$;
revoke all on function private.apply_reported_balance(text,jsonb) from public,anon,authenticated;
grant execute on function private.apply_reported_balance(text,jsonb) to masarifi_api;
reset role;
revoke masarifi_migration from current_user granted by current_user;
