import React from 'react';
import { useLocalSearchParams } from 'expo-router';

import type { TransactionType } from '@/domain/core-finance';
import { sanitizeReturnRoute } from '@/features/shell/navigation-context';

const manualTypes: TransactionType[] = ['expense', 'income', 'transfer'];

export default function AddRoute() {
  const { type, accountId, destinationAccountId, originalTransactionId, from } =
    useLocalSearchParams<{
      from?: string;
      type?: string;
      accountId?: string;
      destinationAccountId?: string | string[];
      originalTransactionId?: string;
    }>();
  const initialType =
    type === 'refund' && originalTransactionId
      ? 'refund'
      : manualTypes.includes(type as TransactionType)
        ? (type as TransactionType)
        : 'expense';
  const repaymentDestination =
    initialType === 'transfer' &&
    typeof destinationAccountId === 'string' &&
    /^[a-z\d_-]+$/i.test(destinationAccountId) &&
    from === `/accounts/${destinationAccountId}` &&
    sanitizeReturnRoute(from)
      ? destinationAccountId
      : undefined;

  const { TransactionForm } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    require('@/features/transactions/TransactionForm') as typeof import('@/features/transactions/TransactionForm');

  return (
    <TransactionForm
      key={repaymentDestination}
      initialAccountId={repaymentDestination ? undefined : accountId}
      initialDestinationAccountId={repaymentDestination}
      initialType={initialType}
      reviewSalaryIncome={from === 'salary' && initialType === 'income'}
      originalTransactionId={originalTransactionId}
    />
  );
}
