import { UnavailablePage } from '@/design-system/components/feedback/UnavailablePage';
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useTheme } from '@/state/theme-context';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { UnavailableNotice } from '@/design-system/components/feedback/UnavailableNotice';
import { StateView } from '@/design-system/components/feedback/StateView';
import { BalanceCard } from '@/design-system/components/financial/BalanceCard';
import { RadioCard } from '@/design-system/components/forms/SelectionControls';
import { useQuery } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import {
  coreFinanceKeys,
  invalidateCoreFinanceScopes
} from '@/features/core-finance/core-finance-queries';
import { translate } from '@/localization/i18n';
import { coreFinanceService } from '@/services/mocks/core-finance-service';

export function SyncConflictScreen({ id, embedded = false }: { id: string; embedded?: boolean }) {
  const theme = useTheme();
  const client = useQueryClient();
  const [selected, setSelected] = useState<
    'keep_local' | 'keep_later' | null
  >(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  const hasId = typeof id === 'string' && id.trim().length > 0;
  const query = useQuery({
    enabled: hasId,
    queryKey: coreFinanceKeys.conflict(id),
    queryFn: () => coreFinanceService.getConflict(id)
  });
  if (!hasId) {
    const title = translate('coreFinance.conflict.missing');
    const detail = translate('coreFinance.conflict.detail');
    return embedded ? (
      <UnavailableNotice title={translate('coreFinance.conflict.incomplete')} detail={detail} />
    ) : (
      <UnavailablePage
        icon="transactions"
        title={title}
        detail={detail}
        onBack={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/transactions')}
      >
        <ActionButton
          emphasized
          size="large"
          label="coreFinance.viewTransactions"
          onPress={() => router.replace('/(tabs)/transactions')}
        />
      </UnavailablePage>
    );
  }
  if (!query.data)
    return (
      <StateView
        state={query.isError ? 'error' : 'loading'}
        title={
          query.isError
            ? translate('coreFinance.conflict.missing')
            : translate('coreFinance.state.loading')
        }
        actionLabel={
          query.isError ? translate('coreFinance.action.retry') : undefined
        }
        onAction={query.isError ? () => void query.refetch() : undefined}
      />
    );
  const conflict = query.data;
  const resolve = async (choice: 'keep_local' | 'keep_later') => {
    if (working) return;
    setWorking(true);
    setError(undefined);
    try {
      const result = await coreFinanceService.resolveConflict(id, choice);
      await invalidateCoreFinanceScopes(client, result.affectedScopes);
      router.replace('/(tabs)/transactions');
    } catch {
      setError(translate('coreFinance.state.error'));
    } finally {
      setWorking(false);
    }
  };
  return (
    <ScrollView style={{ backgroundColor: theme.colors.surfaces.page }} contentContainerStyle={styles.stack}>
      {!embedded ? (
        <StyledText variant="title" accessibilityRole="header">
          {translate('coreFinance.conflict.title')}
        </StyledText>
      ) : null}
      <View style={styles.snapshot}>
        <StyledText variant="subtitle" accessibilityRole="header">
          {translate('coreFinance.conflict.local')}
        </StyledText>
        <BalanceCard
          titleStyle={embedded ? [styles.modalName, { color: theme.colors.content.primary }] : undefined}
          title={conflict.localSnapshot.title}
          minorUnits={conflict.localSnapshot.amountMinor}
          currency={conflict.localSnapshot.currencyCode}
          hidden
        />
      </View>
      <View style={styles.snapshot}>
        <StyledText variant="subtitle" accessibilityRole="header">
          {translate('coreFinance.conflict.later')}
        </StyledText>
        <BalanceCard
          titleStyle={embedded ? [styles.modalName, { color: theme.colors.content.primary }] : undefined}
          title={conflict.laterSnapshot.title}
          minorUnits={conflict.laterSnapshot.amountMinor}
          currency={conflict.laterSnapshot.currencyCode}
          hidden
        />
      </View>
      <RadioCard
        indicator
        label={translate('coreFinance.conflict.keepLocal')}
        selected={selected === 'keep_local'}
        onPress={() => setSelected('keep_local')}
      />
      <RadioCard
        indicator
        label={translate('coreFinance.conflict.keepLater')}
        selected={selected === 'keep_later'}
        onPress={() => setSelected('keep_later')}
      />
      {error ? <StyledText accessibilityRole="alert">{error}</StyledText> : null}
      <ActionButton
        size="large"
        disabled={!selected || working}
        loading={working}
        label={translate('coreFinance.conflict.resolve')}
        onPress={() => {
          if (!selected) return;
          Alert.alert(
            translate('coreFinance.conflict.resolve'),
            translate('coreFinance.conflict.resolveConfirm'),
            [
              { text: translate('coreFinance.cancel'), style: 'cancel' },
              {
                text: translate('coreFinance.conflict.resolve'),
                onPress: () => void resolve(selected)
              }
            ]
          );
        }}
      />
      <ActionButton
        label={translate('coreFinance.cancel')}
        variant="quiet"
        onPress={() => router.back()}
      />
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  modalName: { fontSize: 16, lineHeight: 24 },
  snapshot: { gap: 6 },
  stack: { gap: 16, padding: 16, paddingBottom: 32 }
});
