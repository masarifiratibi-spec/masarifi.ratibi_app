grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

-- An API session may read only the calendar terms issued for its own card.
create function private.issued_card_statement_terms(uuid,date)
returns table(due_day date, zone text)
language sql stable strict security definer set search_path='' as $$
  select (o.payload->>'dueDate')::date, o.payload->>'timeZone'
  from private.outbox_events o
  where o.event_type='account.credit_card_payment_due' and o.aggregate_type='account'
    and o.aggregate_id=$1 and o.payload->>'userId'=public.current_clerk_user_id()
    and o.payload->>'closingDate'=$2::text
  order by o.created_at,o.id limit 1
$$;
revoke all on function private.issued_card_statement_terms(uuid,date) from public,anon,authenticated,service_role;
grant execute on function private.issued_card_statement_terms(uuid,date) to masarifi_api;

create function private.card_statement_period(text,uuid,timestamptz,date)
returns table(id uuid,type text,currency text,created_at timestamptz,statement_day integer,payment_due_day integer,
  credit_limit_minor text,minimum_payment_minor text,confirmed_projection numeric,calculated_at timestamptz,time_zone text,
  closing_day date,next_closing_day date,due_day date,period_start timestamptz,cutoff timestamptz,next_cutoff timestamptz)
language sql stable security invoker set search_path='' as $$
  with account as materialized (
    select a.id,a.type::text,btrim(a.currency_code::text) currency,a.created_at,
      a.statement_day,a.payment_due_day,a.credit_limit_minor::text,a.minimum_payment_minor::text,
      coalesce(b.confirmed_minor,0)::numeric confirmed_projection,issued.due_day issued_due,
      (select name from pg_catalog.pg_timezone_names where name=coalesce(issued.zone,p.timezone)) time_zone
    from public.accounts a join public.profiles p on p.id=a.user_id
    left join public.account_balances b on b.account_id=a.id
    left join lateral private.issued_card_statement_terms(a.id,$4) issued on true
    where a.id=$2 and a.user_id=$1
  ), calendar as (
    select account.*, ($3 at time zone time_zone)::date today from account
  ), latest as (
    select calendar.*, (date_trunc('month',today::timestamp)
      - case when extract(day from today)<=statement_day then interval '1 month' else interval '0 months' end
      )::date+statement_day-1 latest_close
    from calendar
  ), selected as (
    select latest.*,coalesce($4,latest_close) closing_day
    from latest
    where $4 is null or (type='credit_card' and $4<today and
      (issued_due is not null or ($4=latest_close and payment_due_day is not null)))
  ), bounds as (
    select selected.*,(closing_day+interval '1 month')::date next_day,
      ((closing_day-interval '1 month')::date+1)::timestamp at time zone time_zone period_start
    from selected
  )
  select id,type,currency,created_at,
    case when issued_due is not null then extract(day from closing_day)::integer else statement_day::integer end,
    case when issued_due is not null then extract(day from issued_due)::integer else payment_due_day::integer end,
    credit_limit_minor,minimum_payment_minor,confirmed_projection,$3,time_zone,closing_day,next_day,
    coalesce(issued_due,(date_trunc('month',closing_day::timestamp)+
      case when payment_due_day<=statement_day then interval '1 month' else interval '0 months' end
      )::date+payment_due_day-1),
    period_start,(closing_day+1)::timestamp at time zone time_zone,(next_day+1)::timestamp at time zone time_zone
  from bounds
  where $4 is null or created_at<=period_start
$$;
revoke all on function private.card_statement_period(text,uuid,timestamptz,date) from public,anon,authenticated,service_role;
grant execute on function private.card_statement_period(text,uuid,timestamptz,date) to masarifi_api;

create or replace function private.card_statement_at(text,uuid,timestamptz,date default null)
returns table(id uuid,currency text,calculated_at timestamptz,time_zone text,ledger_version text,
 credit_limit_minor text,minimum_payment_minor text,confirmed text,closing_date text,period_start timestamptz,cutoff timestamptz,
 next_closing_date text,due_date text,carryover text,period_opening text,closing_debt text,repayments text,other_credits text,
 remaining_due text,purchases text,refunds text,other_debits text,refresh_after timestamptz,reason text) language sql stable security invoker set search_path='' as $statement$

  with periods as materialized (
    select * from private.card_statement_period($1,$2,$3,$4)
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
    select reversal.id, reversal.reverses_transaction_id original_id,reversal.effective_at cancelled_at
    from eligible reversal
    join eligible original on original.id=reversal.reverses_transaction_id
    cross join periods
    where reversal.kind='reversal' and original.effective_at>=cutoff
  ),
  cancelled_effects as (
    select id,cancelled_at from cancelled
    union all
    select original_id,cancelled_at from cancelled
  ),
  cycle_effects as (
    select eligible.*, periods.cutoff, periods.next_cutoff, delta-fee_delta principal_delta, cancelled_at
    from eligible left join cancelled_effects on cancelled_effects.id=eligible.id
    cross join periods
    where effective_at>=cutoff
  ),
  cycle_totals as (
    select coalesce(sum(-delta) filter(where kind='expense' and delta<0),0) purchases,
      coalesce(sum(delta) filter(where kind='refund' and delta>0 and original_at>=cutoff),0) refunds,
      coalesce(sum(-principal_delta) filter(
        where principal_delta<0 and kind not in ('expense','opening')),0)
        - coalesce(sum(fee_delta),0) other_debits
    from cycle_effects where effective_at<next_cutoff and (cancelled_at is null or cancelled_at>=next_cutoff)
  ),
  credits as (
    select kind, principal_delta,
      coalesce(sum(principal_delta) over (order by effective_at,id
        rows between unbounded preceding and 1 preceding),0) prior
    from cycle_effects where principal_delta>0 and kind<>'opening' and cancelled_at is null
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
    least(case when next_cutoff>calculated_at then next_cutoff end,
      -- Report the first JavaScript millisecond at which the future posting is visible.
      (select date_trunc('milliseconds', min(effective_at) + interval '999 microseconds')
       from effective_card_effects where effective_at>calculated_at)) refresh_after,
    case when type<>'credit_card' then 'unsupported_account_type'
         when time_zone is null then 'invalid_timezone'
         when statement_day is null or payment_due_day is null then 'missing_terms'
         when created_at>period_start then 'insufficient_history' end reason
  from periods cross join totals cross join cycle_totals cross join allocations
$statement$;

reset role;
revoke masarifi_migration from current_user granted by current_user;
