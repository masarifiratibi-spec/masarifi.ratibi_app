import {
  projectTransactionEffect,
  type Account,
  type Transaction
} from '@/domain/core-finance';
import type { Locale } from '@/domain/foundation';
import {
  CoreFinanceError,
  type CoreFinanceService,
  type CreditCardStatementResponse
} from '@/services/contracts/core-finance-service';
import type { CoreFinanceRepository } from '@/storage/core-finance-repository';

const exampleId = 'demo-statement-card';
const dayMs = 86_400_000;
const riyadhOffset = 3 * 3_600_000;

// The example account uses Riyadh time. Card terms are limited to days 1–28.
function examplePeriod(now: number, closingDay: number, dueDay: number) {
  const local = new Date(now + riyadhOffset);
  const month =
    local.getUTCMonth() - (local.getUTCDate() <= closingDay ? 1 : 0);
  const midnight = (offset: number, day: number) =>
    Date.UTC(local.getUTCFullYear(), month + offset, day) - riyadhOffset;
  const dateLabel = (time: number) =>
    new Date(time + riyadhOffset).toISOString().slice(0, 10);
  return {
    start: midnight(-1, closingDay + 1),
    cutoff: midnight(0, closingDay + 1),
    nextCutoff: midnight(1, closingDay + 1),
    closingDate: dateLabel(midnight(0, closingDay)),
    nextClosingDate: dateLabel(midnight(1, closingDay)),
    dueDate: dateLabel(midnight(dueDay <= closingDay ? 1 : 0, dueDay))
  };
}

export function createDemoStatementExample(
  now: number,
  locale: Locale,
  baseCard: Account,
  baseExpense: Transaction
) {
  const period = examplePeriod(now, 5, 28);
  const account: Account = {
    ...baseCard,
    id: exampleId,
    name: locale === 'ar' ? 'الأهلي' : 'Al Ahli',
    lastFour: '0000',
    creditLimitMinor: 1_000_000,
    statementDay: 5,
    paymentDueDay: 28,
    minimumPaymentMinor: 80_000,
    createdAt: period.start - dayMs,
    updatedAt: now
  };
  function expense(
    id: string,
    title: string,
    amountMinor: number,
    occurredAt: number
  ): Transaction {
    return {
      ...baseExpense,
      id,
      title,
      amountMinor,
      accountId: exampleId,
      merchant: null,
      occurredAt,
      updatedAt: occurredAt,
      createdAt: occurredAt
    };
  }
  return {
    account,
    transactions: [
      expense(
        'demo-statement-closed-purchase',
        locale === 'ar' ? 'مشتريات المنزل' : 'Home purchases',
        320_000,
        period.cutoff - dayMs
      ),
      expense(
        'demo-statement-new-purchase',
        locale === 'ar' ? 'مشتريات البقالة' : 'Groceries',
        80_000,
        Math.min(now, period.cutoff + dayMs)
      )
    ]
  };
}

export function withDemoStatement<T extends CoreFinanceService>(
  service: T,
  repository: CoreFinanceRepository
): T {
  const versions = new Map<string, { signature: string; revision: number }>();
  async function read(id: string) {
    const account = await service.getAccount(id);
    if (account.type !== 'credit_card') throw new CoreFinanceError('offline');
    const entries = repository
      .allTransactions()
      .filter((row) => row.accountId === id || row.destinationAccountId === id);
    // Only model the example's purchases and ordinary incoming repayments.
    // Other operations require the authoritative ledger reader.
    const unsupported = entries.some(
      (row) =>
        row.status !== 'posted' ||
        row.deletedAt !== null ||
        row.feeMinor !== 0 ||
        row.originalTransactionId !== null ||
        !(
          row.type === 'expense' ||
          (row.type === 'transfer' && row.destinationAccountId === id)
        )
    );
    const signature = JSON.stringify([account, entries]);
    const previous = versions.get(id);
    const revision =
      previous?.signature === signature
        ? previous.revision
        : Math.max(Date.now(), (previous?.revision ?? 0) + 1);
    versions.set(id, { signature, revision });
    return {
      account,
      unsupported,
      ledgerVersion: revision,
      rows: entries.map((row) => ({
        ...row,
        statementSignedMinor: projectTransactionEffect(row, id).confirmed
          .accountDeltaMinor
      }))
    };
  }
  return {
    ...service,
    async getCreditCardStatement(id, _signal, closingDate): Promise<CreditCardStatementResponse> {
      const { account, rows, ledgerVersion, unsupported } = await read(id);
      const now = Date.now();
      const period =
        account.statementDay !== null && account.paymentDueDay !== null
          ? examplePeriod(now, account.statementDay, account.paymentDueDay)
          : null;
      if (closingDate !== undefined && (closingDate !== period?.closingDate || account.createdAt > period.start)) {
        throw new CoreFinanceError('not_found');
      }
      const snapshot = {
        accountId: id,
        currencyCode: account.currencyCode,
        timeZone: 'Asia/Riyadh',
        calculatedAt: new Date(now).toISOString(),
        ledgerVersion,
        requestId: 'demo-statement',
        configuredCreditLimitMinor: account.creditLimitMinor,
        configuredMinimumPaymentMinor: account.minimumPaymentMinor
      };
      if (unsupported) {
        const unavailable = {
          ...snapshot,
          statement: null,
          signedConfirmedMinor: null,
          debtMinor: null,
          creditBalanceMinor: null,
          estimatedAvailableMinor: null,
          overLimitMinor: null
        };
        if (!period)
          return {
            ...unavailable,
            status: 'unavailable',
            reason: 'missing_terms'
          };
        return {
          ...unavailable,
          status: 'incomplete',
          reason: 'insufficient_history'
        };
      }
      const posted = rows.filter((row) => row.occurredAt <= now);
      const sum = (entries: typeof posted, opening = 0) => {
        const total = entries.reduce(
          (value, row) => value + BigInt(row.statementSignedMinor),
          BigInt(opening)
        );
        if (!Number.isSafeInteger(Number(total)))
          throw new CoreFinanceError('validation');
        return Number(total);
      };
      const signed = sum(posted, account.openingBalanceMinor);
      const debt = Math.max(0, -signed);
      const limit = account.creditLimitMinor;
      const available = limit === null ? null : Math.max(0, limit + signed);
      if (available !== null && !Number.isSafeInteger(available))
        throw new CoreFinanceError('validation');
      const position = {
        ...snapshot,
        signedConfirmedMinor: signed,
        debtMinor: debt,
        creditBalanceMinor: Math.max(0, signed),
        estimatedAvailableMinor: available,
        overLimitMinor: limit === null ? null : Math.max(0, debt - limit)
      };
      if (!period)
        return {
          ...position,
          status: 'unavailable',
          reason: 'missing_terms',
          statement: null
        };
      if (account.createdAt > period.start)
        return {
          ...position,
          status: 'incomplete',
          reason: 'insufficient_history',
          statement: null
        };
      const closed = Math.max(
        0,
        -sum(
          posted.filter((row) => row.occurredAt < period.cutoff),
          account.openingBalanceMinor
        )
      );
      const next = posted.filter((row) => row.occurredAt >= period.cutoff);
      const repayments = Math.min(
        closed,
        sum(next.filter((row) => row.type === 'transfer'))
      );
      const refreshAt = rows.reduce(
        (earliest, row) =>
          row.occurredAt > now ? Math.min(earliest, row.occurredAt) : earliest,
        period.nextCutoff
      );
      return {
        status: 'available',
        reason: null,
        ...position,
        refreshAfter: new Date(refreshAt).toISOString(),
        statement: {
          closingDate: period.closingDate,
          periodStartInclusive: new Date(period.start).toISOString(),
          periodEndExclusive: new Date(period.cutoff).toISOString(),
          dueDate: period.dueDate,
          signedCarryoverMinor: sum(
            posted.filter((row) => row.occurredAt < period.start),
            account.createdAt < period.start ? account.openingBalanceMinor : 0
          ),
          signedOpeningInPeriodMinor:
            account.createdAt === period.start
              ? account.openingBalanceMinor
              : 0,
          closingDebtMinor: closed,
          repaymentsAppliedMinor: repayments,
          otherCreditsAppliedMinor: 0,
          remainingDueMinor: closed - repayments,
          nextClosingDate: period.nextClosingDate,
          nextPeriodStartInclusive: new Date(period.cutoff).toISOString(),
          newCyclePurchasesMinor: Math.abs(
            sum(next.filter((row) => row.type === 'expense'))
          ),
          newCycleRefundsMinor: 0,
          otherNewCycleDebitsMinor: 0,
          estimationBasis: 'recorded_occurrence_time',
          allocationPolicy: 'oldest_debt_first'
        }
      };
    },
    async listStatementOperations(filter, cursor) {
      const { rows, ledgerVersion, unsupported } = await read(filter.accountId);
      if (unsupported) throw new CoreFinanceError('offline');
      const from = Date.parse(filter.from);
      const before = filter.before ? Date.parse(filter.before) : Infinity;
      const asOf = Date.parse(filter.asOf);
      const matches = rows
        .filter(
          (row) =>
            row.occurredAt >= from &&
            row.occurredAt < before &&
            row.occurredAt <= asOf
        )
        .sort(
          (a, b) => b.occurredAt - a.occurredAt || a.id.localeCompare(b.id)
        );
      const offset = cursor
        ? matches.findIndex((row) => row.id === cursor) + 1
        : 0;
      const items = matches.slice(offset, offset + 50);
      return {
        items,
        ledgerVersion,
        nextCursor:
          offset + items.length < matches.length
            ? items[items.length - 1].id
            : null
      };
    }
  };
}
