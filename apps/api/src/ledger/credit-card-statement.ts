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

export const readCreditCardStatement = `select * from private.card_statement_at($1,$2,$3,$4)`;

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
