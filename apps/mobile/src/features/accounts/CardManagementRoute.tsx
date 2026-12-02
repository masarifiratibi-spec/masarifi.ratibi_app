import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { StateView } from '@/design-system/components/feedback/StateView';
import { translate } from '@/localization/i18n';
import { AccountDetailScreen, type CardPage } from './AccountDetailScreen';

export function CardManagementRoute({
  page
}: {
  page: Exclude<CardPage, 'home'>;
}) {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  if (typeof id !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(id)) {
    return (
      <StateView
        state="error"
        title={translate('coreFinance.accounts.missing')}
        actionLabel={translate('appShell.navigation.back')}
        onAction={() => router.dismissTo('/accounts')}
      />
    );
  }
  return <AccountDetailScreen key={id} id={id} cardPage={page} />;
}
