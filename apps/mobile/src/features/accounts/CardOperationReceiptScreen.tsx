import React from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { layoutDirectionStyle, leadingTextStyle } from '@/design-system/direction';
import { radius, spacing } from '@/design-system/tokens';
import { isConfirmedTransaction } from '@/domain/core-finance';
import {
  useAccount,
  useCreditCardStatement,
  useTransaction
} from '@/features/core-finance/core-finance-queries';
import { translate } from '@/localization/i18n';
import { hasReadableSnapshot, offlineSnapshot } from '@/services/read-snapshot';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { CardAmount } from './CardAmount';
import { CardActionRow } from './CreditCardStatementSection';

export function CardOperationReceiptScreen({
  id,
  transactionId
}: {
  id: string;
  transactionId: string;
}) {
  const account = useAccount(id);
  const transaction = useTransaction(transactionId);
  const card =
    hasReadableSnapshot(account) &&
    account.data?.type === 'credit_card' &&
    account.data.id === id
      ? account.data
      : undefined;
  const operation =
    hasReadableSnapshot(transaction) && transaction.data?.id === transactionId
      ? transaction.data
      : undefined;
  const purchase = operation?.type === 'expense' && operation.accountId === id;
  const repayment =
    operation?.type === 'transfer' &&
    operation.destinationAccountId === id &&
    operation.accountId !== id;
  const belongsToCard = Boolean(
    card &&
    operation?.currencyCode === card.currencyCode &&
    (purchase || repayment)
  );
  const posted = Boolean(
    belongsToCard &&
    operation &&
    isConfirmedTransaction(operation) &&
    operation.syncStatus === 'synced'
  );
  const statement = useCreditCardStatement(id, posted);
  const { revealed } = useSensitiveVisibility();
  const hidden = usePreferenceStore((s) => s.hideBalances) && !revealed;
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale < 400;
  const direction = usePreferenceStore((s) => s.direction);
  const theme = useTheme();
  const goBack = () => router.dismissTo(`/accounts/${id}`);
  if (!card || !operation || !belongsToCard) {
    if (account.isLoading || transaction.isLoading)
      return (
        <StateView
          state="loading"
          title={translate('coreFinance.state.loading')}
        />
      );
    return (
      <StateView
        state="error"
        title={translate('coreFinance.state.error')}
        actionLabel={translate('coreFinance.accounts.journey.returnCard')}
        onAction={goBack}
      />
    );
  }
  const available =
    posted &&
    statement.isFetchedAfterMount &&
    statement.fetchStatus === 'idle' &&
    !statement.isError &&
    statement.data?.accountId === id &&
    !offlineSnapshot(statement.data)
      ? statement.data.estimatedAvailableMinor
      : null;
  const title = posted
    ? translate('coreFinance.accounts.journey.recorded')
    : operation.syncStatus === 'pending' ||
        operation.syncStatus === 'syncing' ||
        operation.status === 'pending'
      ? translate('coreFinance.accounts.journey.pendingReceipt')
      : translate('coreFinance.accounts.journey.operationStatus');
  const row = (label: string, value: React.ReactNode) => (
    <View
      style={[
        styles.row,
        stacked
          ? [layoutDirectionStyle(direction), styles.stacked]
          : direction === 'rtl' ? styles.rtl : styles.ltr
      ]}
    >
      <StyledText style={[leadingTextStyle(direction), { color: theme.colors.content.secondary }]}>{label}</StyledText>
      {typeof value === 'string' ? (
        <StyledText variant="subtitle" style={[leadingTextStyle(direction), { flexShrink: 1 }]}>{value}</StyledText>
      ) : stacked ? (
        <View style={[layoutDirectionStyle('ltr'), { alignItems: direction === 'rtl' ? 'flex-end' : 'flex-start' }]}>
          {value}
        </View>
      ) : (
        value
      )}
    </View>
  );
  return (
    <ScrollView
      contentContainerStyle={[
        styles.page,
        { backgroundColor: theme.colors.surfaces.page }
      ]}
    >
      <AppBar title={title} onBack={goBack} direction={direction} />
      <View testID="card-operation-receipt" style={styles.content}>
        <View
          style={[
            styles.box,
            {
              backgroundColor: theme.colors.surfaces.card,
              borderColor: theme.colors.borders.default
            }
          ]}
        >
          {row(translate('coreFinance.accountType.credit_card'), card.name)}
          {row(
            translate('coreFinance.accounts.journey.operationStatus'),
            purchase
              ? operation.title || translate('coreFinance.type.expense')
              : translate('coreFinance.accounts.statement.incomingRepayment')
          )}
          {row(
            translate('coreFinance.form.amount'),
            <CardAmount
              detail
              amount={operation.amountMinor}
              currencyCode={card.currencyCode}
              hidden={hidden}
            />
          )}
          {available != null
            ? row(
                translate('coreFinance.accounts.statement.availableCredit'),
                <CardAmount
                  detail
                  amount={available}
                  currencyCode={card.currencyCode}
                  hidden={hidden}
                />
              )
            : null}
          {!posted ? (
            <StyledText
              variant="body"
              accessibilityLiveRegion="polite"
              style={[
                leadingTextStyle(direction),
                styles.status,
                {
                  color: theme.colors.content.primary,
                  backgroundColor: theme.colors.surfaces.inset
                }
              ]}
            >
              {operation.syncStatus !== 'synced'
                ? translate(`coreFinance.sync.${operation.syncStatus}` as never)
                : translate(`coreFinance.status.${operation.status}` as never)}
            </StyledText>
          ) : null}
        </View>
        <ActionButton
          size="large"
          label={translate('coreFinance.accounts.journey.returnCard')}
          onPress={goBack}
        />
        <CardActionRow
          icon="transactions"
          label={translate('coreFinance.accounts.journey.viewOperation')}
          onPress={() =>
            router.push({
              pathname: '/transactions/[id]',
              params: { id: transactionId }
            })
          }
        />
      </View>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { minHeight: '100%' },
  content: { paddingHorizontal: 20, paddingBottom: 32, gap: spacing.md },
  box: {
    borderRadius: radius.card,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.lg
  },
  status: { padding: spacing.md, borderRadius: radius.control },
  stacked: { alignItems: 'stretch', gap: spacing.xs, flexWrap: 'nowrap' },
  row: {
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap'
  },
  rtl: { ...layoutDirectionStyle('ltr'), flexDirection: 'row-reverse' },
  ltr: { ...layoutDirectionStyle('ltr'), flexDirection: 'row' }
});
