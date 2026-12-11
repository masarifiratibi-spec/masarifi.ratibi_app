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
  return transactions
    .filter(
      (item) =>
        item.status === 'posted' &&
        item.syncStatus !== 'pending' &&
        !usedTransactionIds.has(item.id) &&
        fitsGoalMovement(goal, kind, item)
    )
    .sort((a, b) => b.occurredAt - a.occurredAt);
}

/**
 * Transactions saved on this device that would fit the movement but have not
 * reached the server yet (for example a quick save made offline). They cannot
 * be linked until they sync; the screen only says that they are on their way.
 */
export function awaitingSyncTransactions(
  goal: Pick<SavingsGoal, 'currencyCode' | 'linkedAccountId'>,
  kind: LinkKind,
  transactions: readonly Transaction[]
): Transaction[] {
  return transactions.filter(
    (item) =>
      item.status === 'posted' &&
      item.syncStatus === 'pending' &&
      fitsGoalMovement(goal, kind, item)
  );
}

function fitsGoalMovement(
  goal: Pick<SavingsGoal, 'currencyCode' | 'linkedAccountId'>,
  kind: LinkKind,
  item: Transaction
): boolean {
  const account = goal.linkedAccountId;
  const matches = (id: string | null) => !account || id === account;
  return (
    item.currencyCode === goal.currencyCode &&
    item.amountMinor > 0 &&
    (kind === 'contribution'
      ? (item.type === 'income' && matches(item.accountId)) ||
        (item.type === 'transfer' && matches(item.destinationAccountId))
      : (item.type === 'expense' && matches(item.accountId)) ||
        (item.type === 'transfer' && matches(item.accountId)))
  );
}
