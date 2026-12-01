import React from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { TransactionDetailScreen } from '@/features/transactions/TransactionDetailScreen';
export default function TransactionDetailRoute() {
  const { id, origin } = useLocalSearchParams<{
    id: string;
    origin?: string;
  }>();
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  if (origin !== 'card-statement')
    return <TransactionDetailScreen id={id ?? ''} />;
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surfaces.page }}>
      <AppBar
        variant="page"
        direction={direction}
        title={translate('coreFinance.transaction.details')}
        onBack={() =>
          router.canGoBack()
            ? router.back()
            : router.replace('/(tabs)/transactions')
        }
      />
      <TransactionDetailScreen id={id ?? ''} fromCardStatement />
    </View>
  );
}
