import {
  isConfirmedTransaction,
  type Transaction,
  type TransactionType
} from './core-finance';

/** Spending kinds that count as a single expense. Transfers (incl. card payoffs) never count. */
const spendingTypes = new Set<TransactionType>([
  'expense',
  'obligation_payment',
  'recurring_payment'
]);

export interface TopExpense {
  transaction: Transaction;
  /** Amount after refunds, in the transaction's own currency. */
  netMinor: number;
}

/**
 * T17: the largest individual expenses in [start, endExclusive), each reduced
 * by its own refunds (whenever they happened) and excluding reversed ones.
 * Only the given currency is ranked, so amounts are never mixed.
 */
export function topExpenses(
  transactions: readonly Transaction[],
  range: { start: number; endExclusive: number; currencyCode: string },
  limit = 10
): TopExpense[] {
  const refunded = new Map<string, number>();
  const reversed = new Set<string>();
  for (const transaction of transactions) {
    if (
      !transaction.originalTransactionId ||
      !isConfirmedTransaction(transaction)
    )
      continue;
    if (transaction.type === 'refund')
      refunded.set(
        transaction.originalTransactionId,
        (refunded.get(transaction.originalTransactionId) ?? 0) +
          transaction.amountMinor
      );
    else if (transaction.type === 'reversal')
      reversed.add(transaction.originalTransactionId);
  }
  return transactions
    .filter(
      (transaction) =>
        spendingTypes.has(transaction.type) &&
        // A partly refunded purchase may carry status "refunded"; refunds are netted below.
        (isConfirmedTransaction(transaction) ||
          (transaction.status === 'refunded' &&
            transaction.reviewStatus !== 'required' &&
            transaction.syncStatus !== 'conflict')) &&
        !reversed.has(transaction.id) &&
        transaction.currencyCode === range.currencyCode &&
        transaction.occurredAt >= range.start &&
        transaction.occurredAt < range.endExclusive
    )
    .map((transaction) => ({
      transaction,
      netMinor: Math.max(
        0,
        transaction.amountMinor - (refunded.get(transaction.id) ?? 0)
      )
    }))
    .filter((item) => item.netMinor > 0)
    .sort(
      (a, b) =>
        b.netMinor - a.netMinor ||
        b.transaction.occurredAt - a.transaction.occurredAt ||
        a.transaction.id.localeCompare(b.transaction.id)
    )
    .slice(0, limit);
}
