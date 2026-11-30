grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- Preserve installed refund, note, optimistic concurrency and audit guards.
do $migration$
declare
  definition text := pg_get_functiondef('private.revise_transaction(text,uuid,bigint,jsonb,text)'::regprocedure);
  guard text := pg_get_functiondef('private.guard_transaction_update()'::regprocedure);
  anchor text;
  replacement text;
begin
  for anchor,replacement in select * from (values
    ('new_kind text;', 'destination_id uuid; old_destination_id uuid; effect record; new_kind text;'),
    ('''kind'',''amountMinor'',''accountId''','''destinationAccountId'',''kind'',''amountMinor'',''accountId'''),
    ('transaction_row.kind not in (''income'',''expense'')','transaction_row.kind not in (''income'',''expense'',''transfer'')'),
    ('new_kind not in (''income'',''expense'')','new_kind not in (''income'',''expense'',''transfer'')'),
    ('  group by p.account_id having sum(p.amount_minor)<>0;', $read$
  group by p.account_id having sum(p.amount_minor)<>0 and
    (transaction_row.kind<>'transfer' or sum(p.amount_minor)<0);
  if transaction_row.kind='transfer' then
    if transaction_row.fee_minor<>0 then raise exception using errcode='P0001',message='TRANSACTION_INELIGIBLE'; end if;
    select p.account_id into strict old_destination_id from public.transaction_postings p
      where p.transaction_id=p_transaction_id and p.clearing_state='confirmed'
      group by p.account_id having sum(p.amount_minor)>0;
  end if;$read$),
    ('  perform a.id from public.accounts a where a.id in (old_account_id,new_account_id) order by a.id for update;', $accounts$
  if new_kind='transfer' then
    destination_id:=coalesce((p_patch->>'destinationAccountId')::uuid,old_destination_id);
    if destination_id is null or destination_id=new_account_id or new_category_id is not null then
      raise exception using errcode='22023',message='VALIDATION_FAILED';
    end if;
  elsif p_patch?'destinationAccountId' then raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;
  perform a.id from public.accounts a where a.id in (old_account_id,new_account_id,destination_id,old_destination_id) order by a.id for update;
  if destination_id is not null and not exists(select 1 from public.accounts a where a.id=destination_id
    and a.user_id=p_user_id and a.status='active' and a.currency_code=transaction_row.currency_code) then
    raise exception using errcode='P0001',message='ACCOUNT_INVALID';
  end if;$accounts$),
    ('  if new_account_id=old_account_id and new_kind=transaction_row.kind then', $post$
  if new_kind='transfer' or transaction_row.kind='transfer' then
    for effect in select p.account_id,sum(p.amount_minor)::bigint as amount
      from public.transaction_postings p where p.transaction_id=p_transaction_id and p.clearing_state='confirmed'
      group by p.account_id having sum(p.amount_minor)<>0 order by p.account_id loop
      perform private.ledger_apply_posting(p_transaction_id,effect.account_id,-effect.amount,'confirmed','adjustment',new_occurred,ledger_version);
    end loop;
    perform private.ledger_apply_posting(p_transaction_id,new_account_id,new_effect,'confirmed',
      case when new_kind='income' then 'destination' else 'source' end,new_occurred,ledger_version);
    if new_kind='transfer' then
      perform private.ledger_apply_posting(p_transaction_id,destination_id,new_amount,'confirmed','destination',new_occurred,ledger_version);
    end if;
  elsif new_account_id=old_account_id and new_kind=transaction_row.kind then$post$)
  ) fragments(original,updated) loop
    if position(anchor in definition)=0 then raise exception 'TRANSFER_REVISION_PRECONDITION: %',anchor; end if;
    definition:=replace(definition,anchor,replacement);
  end loop;
  anchor:='old.kind in (''income'',''expense'') and new.kind in (''income'',''expense'')';
  if position(anchor in guard)=0 then raise exception 'TRANSFER_KIND_GUARD_PRECONDITION'; end if;
  execute replace(guard,anchor,'old.kind in (''income'',''expense'',''transfer'') and new.kind in (''income'',''expense'',''transfer'')');
  execute definition;
end $migration$;
reset role;
revoke masarifi_migration from current_user granted by current_user;
