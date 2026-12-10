import { randomUUID } from 'expo-crypto';
import type { Account } from '@/domain/core-finance';
import { minorToMajorAmountText } from '@/domain/currencies';
import type { SavingsGoal } from '@/domain/financial-planning';

/** T30: the quick amounts, in major units of the goal's currency. */
export const QUICK_SAVE_AMOUNTS = [100, 500] as const;

/** Accounts money can leave from: open, same currency, not the goal's own account, not a credit card. */
export function quickSaveSources(
  goal: Pick<SavingsGoal, 'currencyCode' | 'linkedAccountId'>,
  accounts: readonly Account[]
): Account[] {
  return accounts
    .filter(
      (account) =>
        account.status === 'active' &&
        account.id !== goal.linkedAccountId &&
        account.currencyCode === goal.currencyCode &&
        account.type !== 'credit_card'
    )
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

/**
 * A goal never moves money itself. A quick save opens the ordinary transfer
 * form, filled in from the chosen account to the goal's account; once the
 * person saves it there, the form returns to the goal's movement screen with
 * that transfer selected, and the goal records it as a contribution.
 */
export function quickSaveRoute(input: {
  goal: Pick<SavingsGoal, 'id' | 'currencyCode' | 'linkedAccountId'>;
  sourceAccountId?: string;
  amountMinor?: number;
  title: string;
}) {
  const { goal } = input;
  const params: Record<string, string> = {
    prefillId: randomUUID(),
    type: 'transfer',
    goalId: goal.id,
    goalAccountId: goal.linkedAccountId ?? '',
    title: input.title
  };
  if (input.sourceAccountId) params.accountId = input.sourceAccountId;
  if (input.amountMinor && input.amountMinor > 0)
    params.amount = minorToMajorAmountText(
      input.amountMinor,
      goal.currencyCode
    );
  return { pathname: '/(tabs)/add' as const, params };
}
