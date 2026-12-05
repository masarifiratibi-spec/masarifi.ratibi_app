import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CardStatementDetailScreen } from '@/features/accounts/CardStatementDetailScreen';

export default function CardStatementRoute() {
  const { id, closingDate } = useLocalSearchParams<{ id?: string | string[]; closingDate?: string }>();
  return (
    <CardStatementDetailScreen
      closingDate={typeof closingDate === 'string' ? closingDate : undefined}
      accountId={
        typeof id === 'string' && /^[a-z\d_-]{1,128}$/i.test(id) ? id : ''
      }
    />
  );
}
