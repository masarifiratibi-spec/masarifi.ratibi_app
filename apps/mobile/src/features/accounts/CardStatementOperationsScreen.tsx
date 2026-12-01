import React, { useMemo } from 'react';
import {
  FlatList,
  PixelRatio,
  Pressable,
  StyleSheet,
  View
} from 'react-native';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { BrandedScreenHeader } from '@/design-system/components/navigation/AppNavigation';
import { layoutDirectionStyle } from '@/design-system/direction';
import { radius, spacing } from '@/design-system/tokens';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import {
  useAccount,
  useCreditCardStatement,
  useStatementOperations
} from '@/features/core-finance/core-finance-queries';
import { translate } from '@/localization/i18n';
import type { StatementOperationsPage } from '@/services/contracts/core-finance-service';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial,
  offlineSnapshot
} from '@/services/read-snapshot';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { formatDate } from '@/utils/format-financial-value';

import {
  formatCardAmount,
  type StatementCycle
} from './credit-card-statement-presentation';

type Operation = StatementOperationsPage['items'][number];

export function CardStatementOperationsScreen({
  accountId,
  cycle
}: {
  accountId: string;
  cycle: StatementCycle | null;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed, reveal, reset } = useSensitiveVisibility();
  const theme = useTheme();
  const account = useAccount(cycle ? accountId : '');
  const card =
    hasReadableSnapshot(account) &&
    account.data?.type === 'credit_card' &&
    account.data.id === accountId
      ? account.data
      : undefined;
  const statement = useCreditCardStatement(accountId, Boolean(card && cycle));
  const snapshot =
    card &&
    hasReadableSnapshot(statement) &&
    statement.data?.accountId === accountId &&
    statement.data.status === 'available'
      ? statement.data
      : undefined;
  const operations = useStatementOperations(accountId, cycle, snapshot);
  const usableOperations =
    hasReadableSnapshot(operations) && !operations.isOutdated
      ? operations.data
      : undefined;
  const entries = useMemo(
    () => usableOperations?.pages.flatMap((page) => page.items) ?? [],
    [usableOperations]
  );
  const refreshStatement = () => void statement.refetch();
  const loading = Boolean(
    accountId &&
    cycle &&
    (account.isLoading ||
      (card && statement.isLoading) ||
      (snapshot && operations.isLoading))
  );
  const underReview = operations.isOutdated;
  const statementError =
    statement.isError && !isAuthoritativeReadDenial(statement.error);
  const operationsError =
    operations.isError &&
    !usableOperations &&
    !isAuthoritativeReadDenial(operations.error);
  const canRetryAccount = Boolean(
    accountId &&
    cycle &&
    account.isError &&
    !isAuthoritativeReadDenial(account.error)
  );
  const pausedWithoutData =
    !usableOperations &&
    [account, statement, operations].some(
      (query) => query.fetchStatus === 'paused'
    );
  const title = translate(
    cycle === 'next'
      ? 'coreFinance.accounts.statement.nextOperations'
      : 'coreFinance.accounts.statement.completedOperations'
  );

  return (
    <View
      style={[styles.screen, { backgroundColor: theme.colors.surfaces.page }]}
    >
      <BrandedScreenHeader
        compact
        direction={direction}
        onBack={() =>
          router.dismissTo(accountId ? `/accounts/${accountId}` : '/accounts')
        }
        subtitle={snapshot ? card?.name : undefined}
        title={title}
      />
      {snapshot && usableOperations ? (
        <FlatList
          testID="credit-card-operations-list"
          contentContainerStyle={styles.body}
          data={entries}
          initialNumToRender={10}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={
            <View style={styles.intro}>
              <StyledText variant="caption">
                {translate('coreFinance.accounts.statement.operationsNote')}
              </StyledText>
              <FinancialRefreshStatus query={statement} />
              <FinancialRefreshStatus query={operations} />
              {statement.fetchStatus === 'paused' ||
              operations.fetchStatus === 'paused' ||
              offlineSnapshot(snapshot) ||
              offlineSnapshot(operations.data) ? (
                <StyledText variant="caption" accessibilityLiveRegion="polite">
                  {translate('coreFinance.accounts.statement.cachedOperations')}
                </StyledText>
              ) : null}
              {hideBalances ? (
                <ActionButton
                  label={translate(
                    revealed
                      ? 'coreFinance.accounts.statement.hideAmounts'
                      : 'coreFinance.accounts.statement.revealAmounts'
                  )}
                  onPress={revealed ? reset : reveal}
                  variant="quiet"
                />
              ) : null}
            </View>
          }
          ListEmptyComponent={
            <StateView
              state="empty"
              title={translate(
                'coreFinance.accounts.statement.noCycleOperations'
              )}
            />
          }
          ListFooterComponent={
            operations.hasNextPage ? (
              <ActionButton
                label={translate(
                  'coreFinance.accounts.statement.moreOperations'
                )}
                variant="quiet"
                loading={operations.isFetchingNextPage}
                onPress={() => void operations.fetchNextPage()}
              />
            ) : null
          }
          onRefresh={refreshStatement}
          refreshing={statement.isRefetching}
          renderItem={({ item }) => (
            <OperationRow
              currencyCode={snapshot.currencyCode}
              hidden={hideBalances && !revealed}
              timeZone={snapshot.timeZone ?? undefined}
              transaction={item}
            />
          )}
        />
      ) : (
        <View style={styles.body}>
          {loading ? (
            <StateView
              state="loading"
              title={translate('coreFinance.state.loading')}
            />
          ) : (
            <StateView
              state={
                underReview ||
                statementError ||
                operationsError ||
                canRetryAccount
                  ? 'error'
                  : 'empty'
              }
              title={translate(
                underReview
                  ? 'coreFinance.accounts.statement.operationsChanged'
                  : pausedWithoutData
                    ? 'coreFinance.accounts.statement.operationsOffline'
                    : statementError || operationsError || canRetryAccount
                      ? 'coreFinance.state.error'
                      : 'coreFinance.accounts.statement.unavailable'
              )}
              actionLabel={translate('coreFinance.action.retry')}
              onAction={
                underReview || (card && statementError)
                  ? refreshStatement
                  : operationsError
                    ? () => void operations.refetch()
                    : canRetryAccount
                      ? () => void account.refetch()
                      : undefined
              }
            />
          )}
        </View>
      )}
    </View>
  );
}

function OperationRow({
  transaction,
  currencyCode,
  hidden,
  timeZone
}: {
  transaction: Operation;
  currencyCode: string;
  hidden: boolean;
  timeZone?: string;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const theme = useTheme();
  const largeText = PixelRatio.getFontScale() >= 1.5;
  const date = formatDate(transaction.occurredAt, locale, timeZone);
  const amount = formatCardAmount(
    transaction.statementSignedMinor,
    currencyCode,
    hidden,
    locale,
    true
  );
  const kind =
    transaction.type === 'reversal'
      ? translate('coreFinance.type.reversal')
      : transaction.type === 'adjustment'
        ? translate('coreFinance.type.adjustment')
        : null;
  const status =
    transaction.status === 'reversed'
      ? translate('coreFinance.status.reversed')
      : null;
  const caption = [date, kind, status].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        transaction.title,
        caption,
        amount.accessibilityLabel
      ].join(', ')}
      onPress={() => router.push(`/transactions/${transaction.id}`)}
      style={({ pressed }) => [
        styles.operation,
        {
          backgroundColor: pressed
            ? theme.colors.interactions.quietPressed
            : theme.colors.surfaces.card,
          borderColor: theme.colors.borders.default,
          flexDirection: largeText
            ? 'column'
            : direction === 'rtl'
              ? 'row-reverse'
              : 'row'
        }
      ]}
    >
      <View style={styles.operationCopy}>
        <StyledText variant="subtitle">{transaction.title}</StyledText>
        <StyledText variant="caption">{caption}</StyledText>
      </View>
      <StyledText style={styles.amount} variant="subtitle">
        {amount.text}
      </StyledText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { padding: spacing.md },
  intro: { gap: spacing.xs, paddingBottom: spacing.md },
  operation: {
    ...layoutDirectionStyle('ltr'),
    alignItems: 'baseline',
    borderRadius: radius.control,
    borderWidth: 1,
    gap: spacing.sm,
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    minHeight: 44,
    padding: spacing.sm
  },
  operationCopy: { flexShrink: 1 },
  amount: { fontVariant: ['tabular-nums'], writingDirection: 'ltr' }
});
