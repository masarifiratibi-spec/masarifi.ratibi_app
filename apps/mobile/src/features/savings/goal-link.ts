import type { Transaction } from '@/domain/core-finance';
import type { GoalMovement, SavingsGoal } from '@/domain/financial-planning';

export type LinkKind = Extract<GoalMovement['kind'], 'contribution' | 'withdrawal'>;

/** How far back the deposit screen looks for a transaction to link. */
export const GOAL_LINK_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * A goal movement only records a transaction that already happened (the
 * server checks the same): posted, in the goal's currency, not linked to
 * the goal before. A contribution is income into the goal account or a
 * transfer into it; a withdrawal is spending or a transfer out of it. A goal
 * without an account takes any such transaction.
 */
export function linkableTransactions(
  goal: Pick<SavingsGoal, 'currencyCode' | 'linkedAccountId'>,
  kind: LinkKind,
  transactions: readonly Transaction[],
  usedTransactionIds: ReadonlySet<string>
): Transaction[] {
  const account = goal.linkedAccountId;
  const matches = (id: string | null) => !account || id === account;
  return transactions
    .filter(
      (item) =>
        item.status === 'posted' &&
        item.syncStatus !== 'pending' &&
        item.currencyCode === goal.currencyCode &&
        item.amountMinor > 0 &&
        !usedTransactionIds.has(item.id) &&
        (kind === 'contribution'
          ? (item.type === 'income' && matches(item.accountId)) ||
            (item.type === 'transfer' && matches(item.destinationAccountId))
          : (item.type === 'expense' && matches(item.accountId)) ||
            (item.type === 'transfer' && matches(item.accountId)))
    )
    .sort((a, b) => b.occurredAt - a.occurredAt);
}
