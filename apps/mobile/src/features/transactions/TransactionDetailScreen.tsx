import React from 'react';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AmountText } from '@/design-system/components/financial/FinancialPrimitives';
import { StyledText } from '@/components/StyledText';
import {
  leadingTextStyle,
  layoutDirectionStyle
} from '@/design-system/direction';
import { radius, spacing } from '@/design-system/tokens';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import {
  GroupedList,
  NavigationRow
} from '@/design-system/components/navigation/GroupedList';
import { statementReceiptCard } from '@/domain/card-receipt';
import { type Account, type Category } from '@/domain/core-finance';
import {
  useAccounts,
  useCategories,
  useTransaction
} from '@/features/core-finance/core-finance-queries';
import { currentLocale, translate } from '@/localization/i18n';
import { useTheme } from '@/state/theme-context';
import { formatDate } from '@/utils/format-financial-value';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { TransactionActions } from './TransactionActions';

export function TransactionDetailScreen({
  id,
  fromCardStatement = false
}: {
  id: string;
  fromCardStatement?: boolean;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  const query = useTransaction(id);
  const originalQuery = useTransaction(query.data?.originalTransactionId ?? '');
  const accounts = useAccounts(true);
  const categories = useCategories(true);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  if (query.isLoading)
    return (
      <StateView
        state="loading"
        title={translate('coreFinance.state.loading')}
      />
    );
  if (query.isError && !hasReadableSnapshot(query))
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
        title={translate('coreFinance.transaction.missing')}
        actionLabel={translate('appShell.navigation.back')}
        onAction={() => router.back()}
      />
    );
  const item = query.data;
  const receiptCard = fromCardStatement && item.id === id
    ? statementReceiptCard(item, accounts.data ?? [])
    : undefined;
  const locale = currentLocale();
  const accountName = accounts.data?.find(
    (account: Account) => account.id === item.accountId
  )?.name;
  const destinationAccountName = accounts.data?.find(
    (account: Account) => account.id === item.destinationAccountId
  )?.name;
  const category = categories.data?.find(
    (candidate: Category) => candidate.id === item.categoryId
  );
  const meaning =
    item.type === 'income'
      ? 'income'
      : item.type === 'transfer'
        ? 'transfer'
        : item.type === 'refund'
          ? 'refund'
          : 'expense';
  return (
    <ScrollView contentContainerStyle={styles.stack}>
      <FinancialRefreshStatus query={query} />
      {fromCardStatement ? (
        <View
          style={[
            styles.statementTransaction,
            { backgroundColor: theme.colors.surfaces.brandSubtle }
          ]}
        >
          <StyledText variant="title" style={leadingTextStyle(direction)}>
            {item.title}
          </StyledText>
          <StyledText
            variant="caption"
            style={[
              styles.principalLabel,
              leadingTextStyle(direction),
              { color: theme.colors.content.secondary }
            ]}
          >
            {translate('coreFinance.form.amount')}
          </StyledText>
          <View
            style={[
              layoutDirectionStyle('ltr'),
              { flexDirection: direction === 'rtl' ? 'row-reverse' : 'row' }
            ]}
          >
            <AmountText
              minorUnits={item.amountMinor}
              currency={item.currencyCode}
              meaning={meaning}
              color={theme.colors.content.primary}
              masked={hideBalances && !revealed}
              sign="none"
            />
          </View>
        </View>
      ) : (
        <SurfaceCard>
          <View style={styles.stack}>
            <Text style={[styles.title, leadingTextStyle(direction), { color: theme.colors.textPrimary }]}>
              {item.title}
            </Text>
            <AmountText
              minorUnits={item.amountMinor}
              currency={item.currencyCode}
              meaning={meaning}
              color={hideBalances && !revealed ? theme.colors.content.secondary : undefined}
              masked={hideBalances && !revealed}
            />
          </View>
        </SurfaceCard>
      )}
      <GroupedList label={translate('coreFinance.transaction.details')}>
        <NavigationRow
          label={translate('coreFinance.transaction.type')}
          value={translate(`coreFinance.type.${item.type}` as never)}
        />
        <NavigationRow
          label={translate('coreFinance.transaction.date')}
          value={formatDate(item.occurredAt, locale)}
        />
        <NavigationRow
          label={translate('coreFinance.transaction.account')}
          value={accountName ?? translate('coreFinance.accounts.missing')}
        />
        {destinationAccountName ? (
          <NavigationRow
            label={translate('coreFinance.form.destination')}
            value={destinationAccountName}
          />
        ) : null}
        <NavigationRow
          label={translate('coreFinance.transaction.category')}
          value={
            category
              ? locale === 'ar'
                ? category.labelAr
                : category.labelEn
              : translate('coreFinance.ledger.uncategorized')
          }
        />
        <NavigationRow
          label={translate('coreFinance.transaction.source')}
          value={translate(`coreFinance.source.${item.source}` as never)}
        />
        <NavigationRow
          label={translate('coreFinance.transaction.status')}
          value={translate(`coreFinance.sync.${item.syncStatus}` as never)}
        />
        {item.originalTransactionId ? (
          <NavigationRow
            label={translate('coreFinance.transaction.original')}
            value={originalQuery.data?.title ?? item.originalTransactionId}
            onPress={() =>
              router.push(`/transactions/${item.originalTransactionId}`)
            }
          />
        ) : null}
        {item.obligationId ? (
          <NavigationRow
            label={translate('coreFinance.transaction.obligation')}
            value={item.obligationId}
          />
        ) : null}
      </GroupedList>
      {receiptCard ? (
        <ActionButton
          size="large"
          variant="secondary"
          label="coreFinance.receipt.open"
          onPress={() => router.push({
            pathname: '/accounts/[id]/receipt',
            params: { id: receiptCard.id, transactionId: item.id, origin: 'card-statement' }
          })}
        />
      ) : null}
      <ActionButton
        label={translate('coreFinance.transaction.edit')}
        variant="primary"
        onPress={() => router.push(`/transactions/${id}/edit`)}
      />
      <TransactionActions
        transaction={item}
        variant="quiet-delete"
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12, padding: 16 },
  statementTransaction: { borderRadius: radius.card, padding: spacing.lg },
  principalLabel: { marginTop: spacing.md },
  title: { fontSize: 20, lineHeight: 30, fontWeight: '700' }
});
