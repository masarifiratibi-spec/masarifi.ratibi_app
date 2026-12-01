import React from 'react';
import { useLocalSearchParams } from 'expo-router';

import { CardStatementOperationsScreen } from '@/features/accounts/CardStatementOperationsScreen';

export default function CardStatementOperationsRoute() {
  const { id, cycle, origin } = useLocalSearchParams<{
    id?: string | string[];
    cycle?: string | string[];
    origin?: string | string[];
  }>();
  const accountId =
    typeof id === 'string' && /^[a-z\d_-]{1,128}$/i.test(id) ? id : '';
  return (
    <CardStatementOperationsScreen
      accountId={accountId}
      key={JSON.stringify([accountId, cycle, origin])}
      cycle={
        cycle === 'completed' || cycle === 'next' || cycle === 'all'
          ? cycle
          : null
      }
      fromStatement={cycle === 'completed' && origin === 'statement'}
    />
  );
}
