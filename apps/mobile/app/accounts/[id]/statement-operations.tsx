import React from 'react';
import { useLocalSearchParams } from 'expo-router';

import { CardStatementOperationsScreen } from '@/features/accounts/CardStatementOperationsScreen';

export default function CardStatementOperationsRoute() {
  const { id, cycle } = useLocalSearchParams<{
    id?: string | string[];
    cycle?: string | string[];
  }>();
  const accountId =
    typeof id === 'string' && /^[a-z\d_-]{1,128}$/i.test(id) ? id : '';
  return (
    <CardStatementOperationsScreen
      accountId={accountId}
      cycle={cycle === 'completed' || cycle === 'next' ? cycle : null}
    />
  );
}
