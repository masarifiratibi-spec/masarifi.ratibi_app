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

// The example has a fifth-of-month closing day and a twenty-eighth due day in Riyadh.
function examplePeriod(now: number) {
  const local = new Date(now + riyadhOffset);
  const month = local.getUTCMonth() - (local.getUTCDate() <= 5 ? 1 : 0);
  const midnight = (offset: number, day: number) =>
    Date.UTC(local.getUTCFullYear(), month + offset, day) - riyadhOffset;
  const dateLabel = (time: number) =>
    new Date(time + riyadhOffset).toISOString().slice(0, 10);
  return {
    start: midnight(-1, 6),
    cutoff: midnight(0, 6),
    nextCutoff: midnight(1, 6),
    closingDate: dateLabel(midnight(0, 5)),
    nextClosingDate: dateLabel(midnight(1, 5)),
    dueDate: dateLabel(midnight(0, 28))
  };
}

export function createDemoStatementExample(
  now: number,
  locale: Locale,
  baseCard: Account,
  baseExpense: Transaction
) {
  const period = examplePeriod(now);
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
  let lastSignature = '';
  let revision = 0;
  async function read(id: string) {
    if (id !== exampleId) throw new CoreFinanceError('offline');
    const account = await service.getAccount(id);
    const entries = repository
      .allTransactions()
      .filter((row) => row.accountId === id || row.destinationAccountId === id);
    // Only model the example's purchases and ordinary incoming repayments.
    // Edited terms or other operations require the authoritative ledger reader.
    const unsupported =
      account.type !== 'credit_card' ||
      account.statementDay !== 5 ||
      account.paymentDueDay !== 28 ||
      account.openingBalanceMinor !== 0 ||
      entries.some(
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
    if (lastSignature !== signature) {
      lastSignature = signature;
      revision = Math.max(Date.now(), revision + 1);
    }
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
    async getCreditCardStatement(id): Promise<CreditCardStatementResponse> {
      const { account, rows, ledgerVersion, unsupported } = await read(id);
      const now = Date.now();
      const period = examplePeriod(now);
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
      if (unsupported || account.createdAt > period.start) {
        const unavailable = {
          ...snapshot,
          statement: null,
          signedConfirmedMinor: null,
          debtMinor: null,
          creditBalanceMinor: null,
          estimatedAvailableMinor: null,
          overLimitMinor: null
        };
        if (account.statementDay === null || account.paymentDueDay === null) {
          return {
            ...unavailable,
            status: 'unavailable',
            reason: 'missing_terms'
          };
        }
        return {
          ...unavailable,
          status: 'incomplete',
          reason: 'insufficient_history'
        };
      }
      const posted = rows.filter((row) => row.occurredAt <= now);
      const sum = (entries: typeof posted) => {
        const total = entries.reduce(
          (value, row) => value + BigInt(row.statementSignedMinor),
          0n
        );
        if (!Number.isSafeInteger(Number(total)))
          throw new CoreFinanceError('validation');
        return Number(total);
      };
      const signed = sum(posted);
      const debt = Math.max(0, -signed);
      const limit = account.creditLimitMinor;
      const available = limit === null ? null : Math.max(0, limit + signed);
      if (available !== null && !Number.isSafeInteger(available))
        throw new CoreFinanceError('validation');
      const closed = Math.max(
        0,
        -sum(posted.filter((row) => row.occurredAt < period.cutoff))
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
        ...snapshot,
        refreshAfter: new Date(refreshAt).toISOString(),
        signedConfirmedMinor: signed,
        debtMinor: debt,
        creditBalanceMinor: Math.max(0, signed),
        estimatedAvailableMinor: available,
        overLimitMinor: limit === null ? null : Math.max(0, debt - limit),
        statement: {
          closingDate: period.closingDate,
          periodStartInclusive: new Date(period.start).toISOString(),
          periodEndExclusive: new Date(period.cutoff).toISOString(),
          dueDate: period.dueDate,
          signedCarryoverMinor: sum(
            posted.filter((row) => row.occurredAt < period.start)
          ),
          signedOpeningInPeriodMinor: 0,
          closingDebtMinor: closed,
          repaymentsAppliedMinor: repayments,
          otherCreditsAppliedMinor: 0,
          remainingDueMinor: closed - repayments,
          nextClosingDate: period.nextClosingDate,
          nextPeriodStartInclusive: new Date(period.cutoff).toISOString(),
          newCyclePurchasesMinor: -sum(
            next.filter((row) => row.type === 'expense')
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
