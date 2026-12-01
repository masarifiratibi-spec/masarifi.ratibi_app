import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { StateView } from '@/design-system/components/feedback/StateView';
import { CardOperationReceiptScreen } from '@/features/accounts/CardOperationReceiptScreen';
import { translate } from '@/localization/i18n';

export default function CardReceiptRoute() {
  const { id, transactionId } = useLocalSearchParams<{ id?: string | string[]; transactionId?: string | string[] }>();
  if (typeof id !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(id) ||
      typeof transactionId !== 'string' || !/^[a-z0-9:_-]{1,128}$/i.test(transactionId)) {
    return <StateView state="error" title={translate('coreFinance.state.error')} actionLabel={translate('appShell.navigation.back')} onAction={() => router.dismissTo('/accounts')} />;
  }
  return <CardOperationReceiptScreen id={id} transactionId={transactionId} />;
}
