-- Run only on disposable loopback PostgreSQL test clusters. Roll back all test data.
begin;
set local role masarifi_migration;
insert into public.profiles(id,status) values('reconcile_reset_probe','active');
set local masarifi.ledger_command='on';
insert into public.accounts(id,user_id,name,type,currency_code)
values('00000000-0000-4000-8000-000000000002','reconcile_reset_probe','reconcile','cash','SAR');
insert into public.account_balances(account_id)
values('00000000-0000-4000-8000-000000000002') on conflict(account_id) do nothing;
update private.financial_reset_epochs set generation=1 where owner_id='reconcile_reset_probe';
-- Simulate a defective privileged worker action without granting any new
-- permission on balances. The function and its schema are session-local.
create function pg_temp.try_stale(which text) returns void language plpgsql security definer set search_path='' as $case$
begin
  update public.account_balances set
    reconciled_at=clock_timestamp(),updated_at=clock_timestamp(),
    confirmed_minor=confirmed_minor+(which='amount')::int,
    pending_minor=pending_minor+(which='pending')::int,
    ledger_version=ledger_version+(which='version')::int
    where account_id='00000000-0000-4000-8000-000000000002';
  if not found then raise exception 'NO_BALANCE_ROW'; end if;
end $case$;
revoke all on function pg_temp.try_stale(text) from public;
grant execute on function pg_temp.try_stale(text) to masarifi_worker;
set local role masarifi_worker;
do $probe$
declare probe text;
begin
  if has_table_privilege(current_user,'public.account_balances','UPDATE') then raise exception 'EXCESS_PERMISSION';end if;
  if not exists(select 1 from private.reconcile_account_balance('00000000-0000-4000-8000-000000000001',1)
    where account_id='00000000-0000-4000-8000-000000000002' and matches) then raise exception 'MATCH_EXPECTED'; end if;
  foreach probe in array array['amount','pending','version','explicit_stale_epoch'] loop
    begin
      if probe='explicit_stale_epoch' then perform set_config('masarifi.financial_generation','0',true); end if;
      perform pg_temp.try_stale(probe);
      raise exception 'STALE_WRITE_ACCEPTED';
    exception when serialization_failure then
      if sqlerrm <> 'FINANCIAL_GENERATION_STALE' then raise; end if;
    end;
  end loop;
end $probe$;
reset role;
do $check$ begin
  if not exists(select from public.account_balances where account_id='00000000-0000-4000-8000-000000000002'
    and confirmed_minor=0 and pending_minor=0 and ledger_version=0 and reconciled_at is not null) then
    raise exception 'BALANCE_CHANGED';end if;
end $check$;
rollback;
select 'RESET_RECONCILIATION_OK';
