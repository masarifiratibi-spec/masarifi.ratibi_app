grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

create function private.card_statement_at(text,uuid,timestamptz,date default null)
returns table(id uuid,currency text,calculated_at timestamptz,time_zone text,ledger_version text,
 credit_limit_minor text,minimum_payment_minor text,confirmed text,closing_date text,period_start timestamptz,cutoff timestamptz,
 next_closing_date text,due_date text,carryover text,period_opening text,closing_debt text,repayments text,other_credits text,
 remaining_due text,purchases text,refunds text,other_debits text,refresh_after timestamptz,reason text) language sql stable security invoker set search_path='' as $statement$

  with account as (
    select a.id, a.type, btrim(a.currency_code::text) currency,
      a.created_at, a.statement_day, a.payment_due_day,
      a.credit_limit_minor::text, a.minimum_payment_minor::text,
      coalesce(balance.confirmed_minor,0)::numeric confirmed_projection,
      $3::timestamptz calculated_at,
      (select name from pg_catalog.pg_timezone_names where name=p.timezone) time_zone
    from public.accounts a join public.profiles p on p.id=a.user_id
    left join public.account_balances balance on balance.account_id=a.id
    where a.id=$2 and a.user_id=$1
  ),
  months as (
    select account.*,
      (calculated_at at time zone time_zone)::date local_day,
      date_trunc('month', calculated_at at time zone time_zone)::date month_start
    from account
  ),
  closing_month as (
    select months.*,
      case when $4 is not null then date_trunc('month',$4::timestamp)::date when local_day > month_start + (statement_day-1) then month_start
           else (month_start-interval '1 month')::date end closing_month_start
    from months
  ),
  periods as (
    select closing_month.*,
      coalesce($4,closing_month_start + (statement_day-1)) closing_day,
      (closing_month_start+interval '1 month')::date + (statement_day-1) next_closing_day,
      (case when payment_due_day>statement_day then closing_month_start
            else (closing_month_start+interval '1 month')::date end)
        + (payment_due_day-1) due_day,
      ((closing_month_start-interval '1 month')::date+statement_day)::timestamp
        at time zone time_zone period_start,
      (coalesce($4,closing_month_start + (statement_day-1))+1)::timestamp at time zone time_zone cutoff
    from closing_month
  ),
  effect_bounds as (
    select coalesce(period_start,calculated_at) from_at, 'infinity'::timestamptz through_at
    from periods where type='credit_card'
  ),
  
  window_headers as materialized (
    select t.id from effect_bounds b
    cross join lateral (
      select id from public.transactions
      where user_id=$1 and occurred_at>=b.from_at and occurred_at<=b.through_at
        and status in ('confirmed','reversed')
      offset 0
    ) t
  ),
  linked_headers as materialized (
    select t.id from window_headers source
    join lateral (
      select id,user_id,kind,status from public.transactions
      where reverses_transaction_id=source.id offset 0
    ) t on t.user_id=$1 and t.kind in ('refund','reversal') and t.status in ('confirmed','reversed')
  ),
  candidate_ids as (
    select id from window_headers
    union
    select id from linked_headers
    union
    select reversal.id from linked_headers refund
    join lateral (
      select id,user_id,kind,status from public.transactions
      where reverses_transaction_id=refund.id offset 0
    ) reversal on reversal.user_id=$1 and reversal.kind='reversal' and reversal.status='confirmed'
  ),
  effective_card_effects as materialized (
    select t.id, t.kind, t.created_at, t.reverses_transaction_id,
      greatest(original.occurred_at, purchase.occurred_at) original_at,
      greatest(t.occurred_at, original.occurred_at, purchase.occurred_at) effective_at,
      effects.delta, effects.fee_delta
    from candidate_ids candidate
    join lateral (
      select id,user_id,kind,created_at,occurred_at,reverses_transaction_id
      from public.transactions where id=candidate.id offset 0
    ) t on t.user_id=$1
    left join lateral (
      select occurred_at,reverses_transaction_id,kind from public.transactions
      where id=t.reverses_transaction_id and user_id=$1 offset 0
    ) original on t.kind in ('refund','reversal')
    left join lateral (
      select occurred_at from public.transactions
      where id=original.reverses_transaction_id and user_id=$1 offset 0
    ) purchase on original.kind='refund' and t.kind='reversal'
    cross join effect_bounds b
    join lateral (
      select sum(p.amount_minor) delta,
        coalesce(sum(p.amount_minor) filter(where p.posting_role='fee' and t.kind='transfer'),0) fee_delta
      from (
        select amount_minor,posting_role,account_id,clearing_state
        from public.transaction_postings where transaction_id=t.id offset 0
      ) p
      where p.account_id=$2 and p.clearing_state='confirmed'
    ) effects on effects.delta<>0 or effects.fee_delta<>0
    where greatest(t.occurred_at, original.occurred_at, purchase.occurred_at)
      between b.from_at and b.through_at
  ),
  eligible as (
    select effects.*
    from effective_card_effects effects cross join periods
    where effects.effective_at<=periods.calculated_at
  ),
  totals as (
    select confirmed_projection-coalesce(sum(delta) filter(
        where effective_at>calculated_at),0) confirmed,
      confirmed_projection-coalesce(sum(delta) filter(where effective_at>=cutoff),0) closing_balance,
      confirmed_projection-coalesce(sum(delta),0) carryover,
      coalesce(sum(delta) filter(where kind='opening' and effective_at<cutoff),0) period_opening
    from periods left join effective_card_effects on true
    group by confirmed_projection,calculated_at,cutoff
  ),
  cancelled as (
    select reversal.id, reversal.reverses_transaction_id original_id
    from eligible reversal
    join eligible original on original.id=reversal.reverses_transaction_id
    cross join periods
    where reversal.kind='reversal' and original.effective_at>=cutoff
  ),
  cancelled_effects as (
    select id from cancelled
    union all
    select original_id from cancelled
  ),
  cycle_effects as (
    select eligible.*, periods.cutoff, delta-fee_delta principal_delta
    from eligible cross join periods
    where effective_at>=cutoff
      and not exists (select 1 from cancelled_effects where id=eligible.id)
  ),
  cycle_totals as (
    select coalesce(sum(-delta) filter(where kind='expense' and delta<0),0) purchases,
      coalesce(sum(delta) filter(where kind='refund' and delta>0 and original_at>=cutoff),0) refunds,
      coalesce(sum(-principal_delta) filter(
        where principal_delta<0 and kind not in ('expense','opening')),0)
        - coalesce(sum(fee_delta),0) other_debits
    from cycle_effects
  ),
  credits as (
    select kind, principal_delta,
      coalesce(sum(principal_delta) over (order by effective_at,id
        rows between unbounded preceding and 1 preceding),0) prior
    from cycle_effects where principal_delta>0 and kind<>'opening'
  ),
  allocations as (
    select
      coalesce(sum(least(principal_delta,greatest(-closing_balance-prior,0))) filter(where kind='transfer'),0) repayments,
      coalesce(sum(least(principal_delta,greatest(-closing_balance-prior,0))) filter(where kind<>'transfer'),0) other_credits
    from credits cross join totals
  )
  select id, currency, calculated_at, time_zone, coalesce((select max(b.ledger_version)
  from public.account_balances b join public.accounts a on a.id=b.account_id
  where a.user_id=$1),0)::text ledger_version,
    credit_limit_minor, minimum_payment_minor, confirmed::text,
    to_char(closing_day,'YYYY-MM-DD') closing_date, period_start, cutoff,
    to_char(next_closing_day,'YYYY-MM-DD') next_closing_date,
    to_char(due_day,'YYYY-MM-DD') due_date, carryover::text, period_opening::text,
    greatest(-closing_balance,0)::text closing_debt,
    repayments::text, other_credits::text,
    greatest(-closing_balance-repayments-other_credits,0)::text remaining_due,
    purchases::text, refunds::text, other_debits::text,
    least((next_closing_day+1)::timestamp at time zone time_zone,
      -- Report the first JavaScript millisecond at which the future posting is visible.
      (select date_trunc('milliseconds', min(effective_at) + interval '999 microseconds')
       from effective_card_effects where effective_at>calculated_at)) refresh_after,
    case when type<>'credit_card' then 'unsupported_account_type'
         when time_zone is null then 'invalid_timezone'
         when statement_day is null or payment_due_day is null then 'missing_terms'
         when created_at>period_start then 'insufficient_history' end reason
  from periods cross join totals cross join cycle_totals cross join allocations
$statement$;
revoke all on function private.card_statement_at(text,uuid,timestamptz,date) from public,anon,authenticated,service_role;
grant execute on function private.card_statement_at(text,uuid,timestamptz,date) to masarifi_api;

create or replace function private.enqueue_credit_card_due_reminders(p_now timestamptz,p_limit integer)
returns integer language plpgsql security definer set search_path='' as $$
declare inserted_count integer;
begin
  if p_now is null or p_limit is null or p_limit not between 1 and 1000 then
    raise exception using errcode='22023',message='CREDIT_CARD_REMINDER_INPUT_INVALID';
  end if;
  with candidates as materialized (
    select a.id,a.user_id,p.timezone,day.due_date
    from public.accounts a join public.profiles p on p.id=a.user_id and p.status='active'
    cross join lateral (select (p_now at time zone p.timezone)::date + coalesce(a.reminder_lead_days,0) due_date) day
    where a.type='credit_card' and a.status='active' and a.deleted_at is null
      and extract(day from day.due_date)=a.payment_due_day
      and not exists(select 1 from private.outbox_events o where o.event_type='account.credit_card_payment_due'
        and o.aggregate_id=a.id and o.payload->>'dueDate'=day.due_date::text)
  )
  insert into private.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  select 'account.credit_card_payment_due','account',c.id,jsonb_build_object(
    'userId',c.user_id,'dueDate',c.due_date,'closingDate',s.closing_date,
    'remainingMinor',s.remaining_due,'currency',s.currency,
    'expiresAt',(c.due_date+1)::timestamp at time zone c.timezone)
  from candidates c cross join lateral private.card_statement_at(c.user_id,c.id,p_now) s
  where s.reason is null and s.due_date=c.due_date::text and s.remaining_due::numeric>0
  order by c.id limit p_limit on conflict do nothing;
  get diagnostics inserted_count=row_count;
  return inserted_count;
end $$;
reset role;
revoke masarifi_migration from current_user granted by current_user;
