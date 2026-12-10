import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

import type { TransactionType } from '@/domain/core-finance';
import { sanitizeReturnRoute } from '@/features/shell/navigation-context';

const manualTypes: TransactionType[] = ['expense', 'income', 'transfer'];

export default function AddRoute() {
  const {
    type,
    accountId,
    destinationAccountId,
    originalTransactionId,
    from,
    amount,
    title,
    categoryId,
    goalId,
    goalAccountId,
    prefillId
  } = useLocalSearchParams<{
    from?: string;
    type?: string;
    accountId?: string;
    destinationAccountId?: string | string[];
    originalTransactionId?: string;
    amount?: string;
    title?: string;
    categoryId?: string;
    goalId?: string;
    goalAccountId?: string;
    prefillId?: string;
  }>();
  const initialType =
    type === 'refund' && originalTransactionId
      ? 'refund'
      : manualTypes.includes(type as TransactionType)
        ? (type as TransactionType)
        : 'expense';
  const safeId = (value: unknown) =>
    typeof value === 'string' && /^[a-z\d_-]+$/i.test(value) ? value : undefined;
  // T30: a transfer into a savings goal's account, returned to that goal once saved.
  const savingsGoal =
    initialType === 'transfer' && safeId(goalId) && safeId(goalAccountId)
      ? { goalId: goalId as string, accountId: goalAccountId as string }
      : undefined;
  const repaymentDestination =
    initialType === 'transfer' &&
    typeof destinationAccountId === 'string' &&
    /^[a-z\d_-]+$/i.test(destinationAccountId) &&
    from === `/accounts/${destinationAccountId}` &&
    sanitizeReturnRoute(from)
      ? destinationAccountId
      : undefined;

  if (repaymentDestination) {
    return (
      <Redirect
        href={{
          pathname: '/accounts/[id]/repayment',
          params: { id: repaymentDestination }
        }}
      />
    );
  }
  const { TransactionForm } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    require('@/features/transactions/TransactionForm') as typeof import('@/features/transactions/TransactionForm');

  return (
    <TransactionForm
      initialAccountId={accountId}
      initialType={initialType}
      reviewSalaryIncome={from === 'salary' && initialType === 'income'}
      originalTransactionId={originalTransactionId}
      savingsGoal={savingsGoal}
      prefillId={safeId(prefillId)}
      // T47 "I bought it": a plain amount, a short title and a category id only.
      initialAmount={
        typeof amount === 'string' && /^\d{1,12}(\.\d{1,3})?$/.test(amount)
          ? amount
          : undefined
      }
      initialTitle={
        typeof title === 'string' && title.trim().length <= 120
          ? title.trim()
          : undefined
      }
      initialCategoryId={
        typeof categoryId === 'string' && /^[a-z\d_-]+$/i.test(categoryId)
          ? categoryId
          : undefined
      }
    />
  );
}
