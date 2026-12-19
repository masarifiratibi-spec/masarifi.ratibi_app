import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { BudgetOverviewScreen } from '@/features/budgets/BudgetOverviewScreen';

const Overview = React.memo(BudgetOverviewScreen);

export default function BudgetsRoute() {
  const { periodKey, budgetId, alertId } = useLocalSearchParams<{ periodKey?: string; budgetId?: string; alertId?: string }>();
  return (
    <Overview budgetId={budgetId} alertId={alertId}
      periodKey={
        typeof periodKey === 'string' &&
        /^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey)
          ? periodKey
          : undefined
      }
    />
  );
}
