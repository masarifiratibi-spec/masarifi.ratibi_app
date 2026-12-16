import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { UnavailablePage } from '@/design-system/components/feedback/UnavailablePage';
import { CardOperationReceiptScreen } from '@/features/accounts/CardOperationReceiptScreen';
import { translate } from '@/localization/i18n';

export default function CardReceiptRoute() {
  const { id, transactionId, origin } = useLocalSearchParams<{
    id?: string | string[];
    transactionId?: string | string[];
    origin?: string;
  }>();
  if (typeof id !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(id) ||
      typeof transactionId !== 'string' || !/^[a-z0-9:_-]{1,128}$/i.test(transactionId)) {
    return (
      <UnavailablePage
        icon="receipt"
        title={translate('coreFinance.receipt.incomplete')}
        detail={translate('coreFinance.receipt.guidance')}
        backLabel={translate('coreFinance.receipt.accounts')}
        onBack={() => router.dismissTo('/accounts')}
      />
    );
  }
  return (
    <CardOperationReceiptScreen
      id={id}
      transactionId={transactionId}
      fromStatement={origin === 'card-statement'}
    />
  );
}
