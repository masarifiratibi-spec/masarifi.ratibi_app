import React from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { leadingTextStyle } from '@/design-system/direction';
import { spacing } from '@/design-system/tokens';
import { emptyTransactionFilters } from '@/domain/core-finance';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { useInfiniteTransactions } from '@/features/core-finance/core-finance-queries';
import { TransactionCard } from '@/features/transactions/TransactionCard';
import { translate } from '@/localization/i18n';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial,
  offlineSnapshot
} from '@/services/read-snapshot';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { formatCardAmount } from './credit-card-statement-presentation';

export function CardAllActivity({ accountId }: { accountId: string }) {
  const query = useInfiniteTransactions({
    ...emptyTransactionFilters,
    accountIds: [accountId]
  });
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed, reveal, reset } = useSensitiveVisibility();
  const { fontScale } = useWindowDimensions();
  const theme = useTheme();
  if (!hasReadableSnapshot(query)) {
    const denied = isAuthoritativeReadDenial(query.error);
    return (
      <StateView
        state={query.isLoading ? 'loading' : denied ? 'empty' : 'error'}
        title={translate(
          query.isLoading
            ? 'coreFinance.state.loading'
            : denied
              ? 'coreFinance.accounts.statement.unavailable'
              : query.fetchStatus === 'paused'
                ? 'coreFinance.accounts.statement.operationsOffline'
                : 'coreFinance.state.error'
        )}
        actionLabel={translate('coreFinance.action.retry')}
        onAction={
          query.isLoading || denied ? undefined : () => void query.refetch()
        }
      />
    );
  }
  const hidden = hideBalances && !revealed;
  return (
    <FlatList
      testID="credit-card-all-operations-list"
      contentContainerStyle={styles.body}
      data={query.data?.pages.flatMap((page) => page.items) ?? []}
      keyExtractor={(item) => item.id}
      onRefresh={() => void query.refetch()}
      refreshing={query.isRefetching && !query.isFetchingNextPage}
      ListHeaderComponent={
        <View style={styles.intro}>
          <StyledText
            variant="caption"
            style={[
              leadingTextStyle(direction),
              { color: theme.colors.content.secondary }
            ]}
          >
            {translate('coreFinance.accounts.statement.historyAmounts')}
          </StyledText>
          <FinancialRefreshStatus query={query} />
          {query.fetchStatus === 'paused' || offlineSnapshot(query.data) ? (
            <StyledText variant="caption" accessibilityLiveRegion="polite">
              {translate('coreFinance.accounts.statement.cachedOperations')}
            </StyledText>
          ) : null}
          {hideBalances ? (
            <ActionButton
              variant="quiet"
              label={translate(
                hidden
                  ? 'coreFinance.accounts.statement.revealAmounts'
                  : 'coreFinance.accounts.statement.hideAmounts'
              )}
              onPress={hidden ? reveal : reset}
            />
          ) : null}
        </View>
      }
      ListEmptyComponent={
        <StateView
          state="empty"
          title={translate('coreFinance.ledger.empty')}
        />
      }
      renderItem={({ item }) => {
        const debit = item.type === 'transfer' && item.accountId === accountId;
        const credit =
          item.type === 'transfer' && item.destinationAccountId === accountId;
        const transferLabel = debit
          ? 'coreFinance.accounts.statement.outgoingTransfer'
          : credit
            ? 'coreFinance.accounts.statement.incomingRepayment'
            : undefined;
        return (
          <TransactionCard
            testIDPrefix="account"
            transaction={item}
            contained
            hidden={hidden}
            largeText={fontScale >= 1.4}
            activityLabel={transferLabel ? translate(transferLabel) : undefined}
            amountAccessibilityLabel={
              formatCardAmount(
                item.amountMinor,
                item.currencyCode,
                hidden,
                locale
              ).accessibilityLabel
            }
            sign={debit ? 'negative' : credit ? 'positive' : undefined}
            onPress={() =>
              router.push({
                pathname: '/transactions/[id]',
                params: { id: item.id, origin: 'card-statement' }
              })
            }
          />
        );
      }}
      ListFooterComponent={
        query.hasNextPage ? (
          <ActionButton
            label={translate('coreFinance.accounts.statement.moreOperations')}
            variant="quiet"
            loading={query.isFetchingNextPage}
            onPress={() => void query.fetchNextPage()}
          />
        ) : null
      }
    />
  );
}
const styles = StyleSheet.create({
  body: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.sm },
  intro: { gap: spacing.xs }
});
