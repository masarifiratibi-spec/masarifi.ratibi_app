import { minorToMajorAmountText } from '@/domain/currencies';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { DesignIcon } from '@/design-system/icons';
import {
  layoutDirectionStyle,
  leadingTextStyle
} from '@/design-system/direction';
import { radius, spacing } from '@/design-system/tokens';
import {
  useAccount,
  useCreditCardStatement
} from '@/features/core-finance/core-finance-queries';
import { translate } from '@/localization/i18n';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial
} from '@/services/read-snapshot';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { formatDate } from '@/utils/format-financial-value';
import { CardAmount } from './CardAmount';
import { CardActionRow, StatementFeedback } from './CreditCardStatementSection';

function DetailRow({
  label,
  children
}: {
  label: string;
  children: React.ReactNode;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  return (
    <View
      style={[
        styles.entry,
        direction === 'rtl' ? styles.rtlRow : styles.ltrRow,
        { borderColor: theme.colors.borders.default }
      ]}
    >
      <StyledText
        variant="body"
        style={[
          styles.rowLabel,
          leadingTextStyle(direction),
          { color: theme.colors.content.secondary }
        ]}
      >
        {label}
      </StyledText>
      {children}
    </View>
  );
}

export function CardStatementDetailScreen({
  accountId, closingDate
}: {
  accountId: string;
  closingDate?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed, reveal, reset } = useSensitiveVisibility();
  const hidden = hideBalances && !revealed;
  const theme = useTheme();
  const account = useAccount(accountId);
  const card =
    hasReadableSnapshot(account) &&
    account.data?.type === 'credit_card' &&
    account.data.id === accountId
      ? account.data
      : undefined;
  const query = useCreditCardStatement(accountId, Boolean(card), closingDate);
  const data =
    card && hasReadableSnapshot(query) && query.data?.accountId === accountId
      ? query.data
      : undefined;
  const statement = data?.statement;
  const amount = (n: number) => (
    <CardAmount
      amount={n}
      currencyCode={data?.currencyCode ?? ''}
      hidden={hidden}
    />
  );
  const date = (value: string, timeZone?: string) =>
    formatDate(Date.parse(value), locale, timeZone);
  const dueDateLabel = statement && date(statement.dueDate, 'UTC');
  const canRetryAccount =
    account.isError && !isAuthoritativeReadDenial(account.error);
  const leading = leadingTextStyle(direction);
  const row = direction === 'rtl' ? styles.rtlRow : styles.ltrRow;
  const panel = {
    backgroundColor: theme.colors.surfaces.card,
    borderColor: theme.colors.borders.default
  };

  return (
    <View
      style={[styles.screen, { backgroundColor: theme.colors.surfaces.page }]}
    >
      <AppBar
        variant="page"
        direction={direction}
        title={translate('coreFinance.accounts.statement.detailsLink')}
        onBack={() =>
          router.dismissTo(accountId ? `/accounts/${accountId}` : '/accounts')
        }
      />
      <ScrollView contentContainerStyle={styles.body}>
        {!card ? (
          <StateView
            state={
              account.isLoading
                ? 'loading'
                : canRetryAccount
                  ? 'error'
                  : 'empty'
            }
            title={translate(
              account.isLoading
                ? 'coreFinance.state.loading'
                : canRetryAccount
                  ? 'coreFinance.state.error'
                  : 'coreFinance.accounts.statement.unavailable'
            )}
            actionLabel={
              canRetryAccount
                ? translate('coreFinance.action.retry')
                : undefined
            }
            onAction={
              canRetryAccount ? () => void account.refetch() : undefined
            }
          />
        ) : (
          <StatementFeedback accountId={accountId} query={query} />
        )}
        {statement && card && data ? (
          <>
            <View
              testID="credit-card-statement-detail"
              style={[styles.panel, styles.summary, panel]}
            >
              <View style={[row, styles.summaryHeading]}>
                <StyledText
                  variant="caption"
                  style={[leading, styles.summaryLabel, { color: theme.colors.content.secondary }]}
                >
                  {translate('coreFinance.accounts.statement.remainingDue')}
                </StyledText>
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
              <View style={row}>
                <CardAmount
                  amount={statement.remainingDueMinor}
                  currencyCode={data.currencyCode}
                  hidden={hidden}
                  headline
                />
              </View>
              <View
                accessible
                accessibilityLabel={`${translate('coreFinance.accounts.statement.dueDate')}, ${dueDateLabel}`}
                style={[
                  styles.dueRow,
                  layoutDirectionStyle(direction),
                  { backgroundColor: theme.colors.surfaces.brandSubtle }
                ]}
              >
                <DesignIcon name="calendar" size="sm" color={theme.colors.primary} decorative />
                <View style={styles.dueText}>
                  <StyledText
                    variant="caption"
                    style={[leading, styles.dueLabel, { color: theme.colors.content.secondary }]}
                  >
                    {translate('coreFinance.accounts.statement.dueDate')}
                  </StyledText>
                  <StyledText variant="subtitle" style={leading}>
                    {dueDateLabel}
                  </StyledText>
                </View>
              </View>
              {card.status === 'active' &&
              (hidden || statement.remainingDueMinor > 0) ? (
                <ActionButton
                  size="large"
                  label={translate(
                    'coreFinance.accounts.statement.recordPayment'
                  )}
                  onPress={() =>
                    router.push({
                      pathname: '/accounts/[id]/repayment',
                      params: { id: accountId, ...(closingDate ? { closingDate, amount: minorToMajorAmountText(statement.remainingDueMinor, data.currencyCode) } : {}) }
                    })
                  }
                />
              ) : null}
            </View>
            <View style={[styles.panel, styles.actions, panel]}>
              <CardActionRow
                label={translate('coreFinance.accounts.statement.inside')}
                icon="transactions"
                onPress={() =>
                  router.push({
                    pathname: '/accounts/[id]/statement-operations',
                    params: {
                      id: accountId,
                      cycle: 'completed',
                      origin: 'statement',
                      ...(closingDate ? { closingDate } : {})
                    }
                  })
                }
              />
              <View style={[styles.divider, { borderColor: panel.borderColor }]}>
                <CardActionRow
                  label={translate('coreFinance.accounts.statement.breakdown')}
                  icon="receipt"
                  expanded={expanded}
                  onPress={() => setExpanded((open) => !open)}
                />
              </View>
              {expanded ? (
                <View style={styles.breakdown}>
                  <DetailRow label={translate('coreFinance.filters.period')}>
                    <StyledText variant="body">
                      {date(
                        statement.periodStartInclusive,
                        data.timeZone ?? undefined
                      )}{' '}
                      – {date(statement.closingDate, 'UTC')}
                    </StyledText>
                  </DetailRow>
                  <DetailRow
                    label={translate('coreFinance.accounts.statement.closingDebt')}
                  >
                    {amount(statement.closingDebtMinor)}
                  </DetailRow>
                  <DetailRow
                    label={translate(
                      'coreFinance.accounts.statement.appliedPayments'
                    )}
                  >
                    {amount(statement.repaymentsAppliedMinor)}
                  </DetailRow>
                  {hidden || statement.otherCreditsAppliedMinor > 0 ? (
                    <DetailRow
                      label={translate(
                        'coreFinance.accounts.statement.otherCredits'
                      )}
                    >
                      {amount(statement.otherCreditsAppliedMinor)}
                    </DetailRow>
                  ) : null}
                  <DetailRow
                    label={translate(
                      'coreFinance.accounts.statement.carryover'
                    )}
                  >
                    {amount(statement.signedCarryoverMinor)}
                  </DetailRow>
                  <DetailRow
                    label={translate('coreFinance.accounts.statement.opening')}
                  >
                    {amount(statement.signedOpeningInPeriodMinor)}
                  </DetailRow>
                  {data.configuredMinimumPaymentMinor !== null ? (
                    <DetailRow
                      label={translate(
                        'coreFinance.accounts.statement.recordedMinimum'
                      )}
                    >
                      {amount(data.configuredMinimumPaymentMinor)}
                    </DetailRow>
                  ) : null}
                </View>
              ) : null}
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  panel: { borderWidth: 1, borderRadius: radius.card },
  summary: { padding: spacing.lg, gap: spacing.sm },
  summaryHeading: {
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs
  },
  summaryLabel: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  dueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.xs
  },
  dueText: { flex: 1, gap: spacing.xs },
  dueLabel: { fontSize: 14, lineHeight: 21 },
  actions: { paddingHorizontal: spacing.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  entry: {
    alignItems: 'baseline',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    paddingVertical: spacing.sm,
    gap: spacing.xs,
    minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth
  },
  rowLabel: { flexShrink: 1 },
  breakdown: { paddingHorizontal: spacing.sm, paddingBottom: spacing.sm },
  ltrRow: { ...layoutDirectionStyle('ltr'), flexDirection: 'row' },
  rtlRow: { ...layoutDirectionStyle('ltr'), flexDirection: 'row-reverse' }
});
