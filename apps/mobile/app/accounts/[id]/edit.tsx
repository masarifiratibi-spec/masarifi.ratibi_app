import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { StateView } from '@/design-system/components/feedback/StateView';
import { useAccount } from '@/features/core-finance/core-finance-queries';
import { translate } from '@/localization/i18n';
export default function EditAccountRoute() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const query = useAccount(id ?? '');
  if (query.isLoading)
    return (
      <StateView
        state="loading"
        title={translate('coreFinance.state.loading')}
      />
    );
  if (query.isError)
    return (
      <StateView
        state="error"
        title={translate('coreFinance.state.error')}
        actionLabel={translate('coreFinance.action.retry')}
        onAction={() => void query.refetch()}
      />
    );
  if (!query.data)
    return (
      <StateView
        state="error"
        title={translate('coreFinance.accounts.missing')}
        actionLabel={translate('appShell.navigation.back')}
        onAction={() => router.back()}
      />
    );
  const { AccountForm } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    require('@/features/accounts/AccountForm') as typeof import('@/features/accounts/AccountForm');
  const backToCard = query.data.type === 'credit_card' && from === 'identity'
    ? () => router.dismissTo({pathname:'/accounts/[id]/identity', params:{id}})
    : undefined;
  return <AccountForm account={query.data} onBack={backToCard} />;
}
