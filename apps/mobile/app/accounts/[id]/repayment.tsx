import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';

import { StateView } from '@/design-system/components/feedback/StateView';
import { sanitizeReturnRoute } from '@/features/shell/navigation-context';
import { translate } from '@/localization/i18n';

export default function CardRepaymentRoute() {
  const { id, amount, closingDate } = useLocalSearchParams<{ id?: string | string[]; amount?: string; closingDate?: string }>();
  if (
    typeof id !== 'string' ||
    !/^[a-z\d_-]{1,128}$/i.test(id) ||
    !sanitizeReturnRoute(`/accounts/${id}`)
  ) {
    return (
      <StateView
        state="error"
        title={translate('coreFinance.cardRepayment.unavailable')}
        actionLabel={translate('appShell.navigation.back')}
        onAction={() => router.dismissTo('/accounts')}
      />
    );
  }

  const { TransactionForm } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    require('@/features/transactions/TransactionForm') as typeof import('@/features/transactions/TransactionForm');

  return (
    <TransactionForm
      key={id}
      initialRepaymentAmount={typeof amount === 'string' && /^\d{1,16}(\.\d{1,4})?$/.test(amount) ? amount : undefined}
      statementClosingDate={typeof closingDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(closingDate) ? closingDate : undefined}
      initialType="transfer"
      initialDestinationAccountId={id}
    />
  );
}
