import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';

import { RouteModalContainer } from '@/design-system/components/overlays/RouteModalContainer';
import { SyncConflictScreen } from '@/features/transactions/SyncConflictScreen';
import { translate } from '@/localization/i18n';

export default function SyncConflictRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RouteModalContainer
      compact={typeof id !== 'string' || !id.trim()}
      backLabel={translate('common.returnPrevious')}
      title={translate('coreFinance.conflict.title')}
      recovery={{
        label: translate('coreFinance.viewTransactions'),
        onPress: () => router.replace('/(tabs)/transactions')
      }}
      closeLabel={translate('appShell.navigation.close')}
      onDismiss={() => router.back()}
    >
      <SyncConflictScreen embedded id={id ?? ''} />
    </RouteModalContainer>
  );
}
