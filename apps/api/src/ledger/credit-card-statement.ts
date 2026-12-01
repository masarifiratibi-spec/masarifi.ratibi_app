import { HttpException } from '@nestjs/common';
import type { QueryResultRow } from 'pg';

export const ownerLedgerVersion = `coalesce((select max(b.ledger_version)
  from public.account_balances b join public.accounts a on a.id=b.account_id
  where a.user_id=$1),0)::text`;

// Aggregate immutable postings by operation and account before placing the resulting
// effect at the current ledger header's time. Posting time alone would retain
// revisions, deletes, and restores in the wrong cycle.
export const effectiveCardEffects = `
  effective_card_effects as materialized (
    select t.id, t.kind, t.created_at, t.reverses_transaction_id,
      greatest(original.occurred_at, purchase.occurred_at) original_at,
      greatest(t.occurred_at, original.occurred_at, purchase.occurred_at) effective_at,
      effects.delta
    from (
      select p.transaction_id, sum(p.amount_minor) delta
      from public.transaction_postings p
      join public.accounts a on a.id=p.account_id and a.user_id=$1 and a.type='credit_card'
      where p.account_id=$2 and p.clearing_state='confirmed'
      group by p.transaction_id
      having sum(p.amount_minor)<>0
    ) effects
    join public.transactions t on t.id=effects.transaction_id and t.user_id=$1
    left join public.transactions original on original.id=t.reverses_transaction_id
      and original.user_id=$1 and t.kind in ('refund','reversal')
    left join public.transactions purchase on purchase.id=original.reverses_transaction_id
      and purchase.user_id=$1 and original.kind='refund' and t.kind='reversal'
    where t.status in ('confirmed','reversed')
  )`;

export const readCreditCardStatement = `
  with account as (
    select a.id, a.type, btrim(a.currency_code::text) currency,
      a.created_at, a.statement_day, a.payment_due_day,
      a.credit_limit_minor::text, a.minimum_payment_minor::text,
      $3::timestamptz calculated_at,
      (select name from pg_catalog.pg_timezone_names where name=p.timezone) time_zone
    from public.accounts a join public.profiles p on p.id=a.user_id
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
  ${effectiveCardEffects},
  eligible as (
    select effects.*
    from effective_card_effects effects cross join periods
    where effects.effective_at<=periods.calculated_at
  ),
  totals as (
    select coalesce(sum(delta),0) confirmed,
      coalesce(sum(delta) filter(where effective_at<cutoff),0) closing_balance,
      coalesce(sum(delta) filter(where effective_at<period_start),0) carryover,
      coalesce(sum(delta) filter(where kind='opening' and effective_at>=period_start
        and effective_at<cutoff),0) period_opening
    from eligible cross join periods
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
    select eligible.*, periods.cutoff
    from eligible cross join periods
    where effective_at>=cutoff
      and not exists (select 1 from cancelled_effects where id=eligible.id)
  ),
  cycle_totals as (
    select coalesce(sum(-delta) filter(where kind='expense' and delta<0),0) purchases,
      coalesce(sum(delta) filter(where kind='refund' and delta>0 and original_at>=cutoff),0) refunds,
      coalesce(sum(-delta) filter(where delta<0 and kind not in ('expense','opening')),0) other_debits
    from cycle_effects
  ),
  credits as (
    select kind, delta,
      coalesce(sum(delta) over (order by effective_at,id
        rows between unbounded preceding and 1 preceding),0) prior
    from cycle_effects where delta>0 and kind<>'opening'
  ),
  allocations as (
    select
      coalesce(sum(least(delta,greatest(-closing_balance-prior,0))) filter(where kind='transfer'),0) repayments,
      coalesce(sum(least(delta,greatest(-closing_balance-prior,0))) filter(where kind<>'transfer'),0) other_credits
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
      (select min(effective_at) from effective_card_effects where effective_at>calculated_at)) refresh_after,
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
