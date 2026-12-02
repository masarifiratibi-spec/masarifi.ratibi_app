import { HttpException } from '@nestjs/common';
import type { QueryResultRow } from 'pg';

export const ownerLedgerVersion = `coalesce((select max(b.ledger_version)
  from public.account_balances b join public.accounts a on a.id=b.account_id
  where a.user_id=$1),0)::text`;

// Both reads supply an owned card and time window in effect_bounds. Search
// indexed header dates and reverse links before touching the card's postings.
// An older linked correction can enter the window when its original is revised.
// Keep the candidate probes parameterized. Flattening these lookups allows a
// bitmap plan to rescan all account postings for each in-range transaction.
export const effectiveCardEffects = `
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
  )`;

export const readCreditCardStatement = `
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
      case when local_day > month_start + (statement_day-1) then month_start
           else (month_start-interval '1 month')::date end closing_month_start
    from months
  ),
  periods as (
    select closing_month.*,
      closing_month_start + (statement_day-1) closing_day,
      (closing_month_start+interval '1 month')::date + (statement_day-1) next_closing_day,
      (case when payment_due_day>statement_day then closing_month_start
            else (closing_month_start+interval '1 month')::date end)
        + (payment_due_day-1) due_day,
      ((closing_month_start-interval '1 month')::date+statement_day)::timestamp
        at time zone time_zone period_start,
      (closing_month_start+statement_day)::timestamp at time zone time_zone cutoff
    from closing_month
  ),
  effect_bounds as (
    select coalesce(period_start,calculated_at) from_at, 'infinity'::timestamptz through_at
    from periods where type='credit_card'
  ),
  ${effectiveCardEffects},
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
  select id, currency, calculated_at, time_zone, ${ownerLedgerVersion} ledger_version,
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
  from periods cross join totals cross join cycle_totals cross join allocations`;

type StatementReason =
  'missing_terms' | 'invalid_timezone' | 'insufficient_history' | 'unsupported_account_type';

export interface StatementRow extends QueryResultRow {
  id: string;
  currency: string;
  calculated_at: Date;
  time_zone: string | null;
  ledger_version: string;
  credit_limit_minor: string | null;
  minimum_payment_minor: string | null;
  confirmed: string;
  closing_date: string | null;
  period_start: Date | null;
  cutoff: Date | null;
  next_closing_date: string | null;
  due_date: string | null;
  carryover: string;
  period_opening: string;
  closing_debt: string;
  repayments: string;
  other_credits: string;
  remaining_due: string;
  purchases: string;
  refunds: string;
  other_debits: string;
  refresh_after: Date | null;
  reason: StatementReason | null;
}

const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
const positivePart = (value: bigint) => (value > 0n ? value : 0n);

export function safeStatementInteger(input: string | bigint): number {
  const value = BigInt(input);
  if (value < -maxSafe || value > maxSafe) {
    throw new HttpException({ code: 'AMOUNT_OUT_OF_RANGE' }, 400);
  }
  return Number(value);
}

function requiredPeriod(row: StatementRow) {
  if (
    !row.closing_date ||
    !row.period_start ||
    !row.cutoff ||
    !row.due_date ||
    !row.next_closing_date
  )
    throw new Error('STATEMENT_PERIOD_MISSING');
  return {
    closingDate: row.closing_date,
    periodStartInclusive: row.period_start.toISOString(),
    periodEndExclusive: row.cutoff.toISOString(),
    dueDate: row.due_date,
    nextClosingDate: row.next_closing_date,
    nextPeriodStartInclusive: row.cutoff.toISOString(),
  };
}

export function mapCreditCardStatement(row: StatementRow, requestId: string) {
  const signed = row.reason === 'unsupported_account_type' ? null : BigInt(row.confirmed);
  const limit = row.credit_limit_minor === null ? null : BigInt(row.credit_limit_minor);
  const integerOrNull = (value: string | bigint | null) =>
    value === null ? null : safeStatementInteger(value);
  return {
    accountId: row.id,
    currencyCode: row.currency,
    timeZone: row.time_zone,
    calculatedAt: row.calculated_at.toISOString(),
    refreshAfter: row.refresh_after?.toISOString() ?? null,
    ledgerVersion: safeStatementInteger(row.ledger_version),
    requestId,
    status:
      row.reason === null
        ? 'available'
        : row.reason === 'insufficient_history'
          ? 'incomplete'
          : 'unavailable',
    reason: row.reason,
    signedConfirmedMinor: integerOrNull(signed),
    debtMinor: signed === null ? null : safeStatementInteger(positivePart(-signed)),
    creditBalanceMinor: signed === null ? null : safeStatementInteger(positivePart(signed)),
    configuredCreditLimitMinor: integerOrNull(limit),
    estimatedAvailableMinor:
      signed === null || limit === null ? null : safeStatementInteger(positivePart(limit + signed)),
    overLimitMinor:
      signed === null || limit === null
        ? null
        : safeStatementInteger(positivePart(-signed - limit)),
    configuredMinimumPaymentMinor: integerOrNull(row.minimum_payment_minor),
    statement:
      row.reason === null
        ? {
            ...requiredPeriod(row),
            signedCarryoverMinor: safeStatementInteger(row.carryover),
            signedOpeningInPeriodMinor: safeStatementInteger(row.period_opening),
            closingDebtMinor: safeStatementInteger(row.closing_debt),
            repaymentsAppliedMinor: safeStatementInteger(row.repayments),
            otherCreditsAppliedMinor: safeStatementInteger(row.other_credits),
            remainingDueMinor: safeStatementInteger(row.remaining_due),
            newCyclePurchasesMinor: safeStatementInteger(row.purchases),
            newCycleRefundsMinor: safeStatementInteger(row.refunds),
            otherNewCycleDebitsMinor: safeStatementInteger(row.other_debits),
            estimationBasis: 'recorded_occurrence_time',
            allocationPolicy: 'oldest_debt_first',
          }
        : null,
  };
}
