import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { BrandedScreenHeader } from '@/design-system/components/navigation/AppNavigation';
import {
  layoutDirectionStyle,
  leadingTextStyle
} from '@/design-system/direction';
import { radius, spacing } from '@/design-system/tokens';
import {
  useAccount,
  useCreditCardStatement
} from '@/features/core-finance/core-finance-queries';
import { translate, translateDynamic } from '@/localization/i18n';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial
} from '@/services/read-snapshot';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { formatDate } from '@/utils/format-financial-value';
import { getDateFormatter } from '@/utils/intl-formatters';
import { CardAmount } from './CardAmount';
import { CardActionRow, StatementFeedback } from './CreditCardStatementSection';

function DetailRow({
  label,
  children,
  emphasis = false
}: {
  label: string;
  children: React.ReactNode;
  emphasis?: boolean;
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
        variant={emphasis ? 'subtitle' : 'body'}
        style={[
          styles.rowLabel,
          leadingTextStyle(direction),
          {
            color: emphasis
              ? theme.colors.content.primary
              : theme.colors.content.secondary
          }
        ]}
      >
        {label}
      </StyledText>
      {children}
    </View>
  );
}

export function CardStatementDetailScreen({
  accountId
}: {
  accountId: string;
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
  const query = useCreditCardStatement(accountId, Boolean(card));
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
  const canRetryAccount =
    account.isError && !isAuthoritativeReadDenial(account.error);
  const leading = leadingTextStyle(direction);

  return (
    <View
      style={[styles.screen, { backgroundColor: theme.colors.surfaces.page }]}
    >
      <BrandedScreenHeader
        compact
        direction={direction}
        title={translate('coreFinance.accounts.statement.detailsLink')}
        subtitle={card?.name}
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
              style={[
                styles.facts,
                {
                  backgroundColor: theme.colors.surfaces.card,
                  borderColor: theme.colors.borders.default
                }
              ]}
            >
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
                label={translate('coreFinance.accounts.statement.remainingDue')}
                emphasis
              >
                {amount(statement.remainingDueMinor)}
              </DetailRow>
              <DetailRow
                label={translate('coreFinance.accounts.statement.dueDate')}
              >
                <StyledText variant="subtitle">
                  {date(statement.dueDate, 'UTC')}
                </StyledText>
              </DetailRow>
              <CardActionRow
                label={translate('coreFinance.accounts.statement.breakdown')}
                icon="receipt"
                expanded={expanded}
                onPress={() => setExpanded(!expanded)}
              />
              {expanded ? (
                <View style={styles.breakdown}>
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
            <CardActionRow
              label={translate('coreFinance.accounts.statement.inside')}
              icon="transactions"
              onPress={() =>
                router.push({
                  pathname: '/accounts/[id]/statement-operations',
                  params: {
                    id: accountId,
                    cycle: 'completed',
                    origin: 'statement'
                  }
                })
              }
            />
            {card.status === 'active' &&
            (hidden || statement.remainingDueMinor > 0) ? (
              <ActionButton
                label={translate(
                  'coreFinance.accounts.statement.recordPayment'
                )}
                onPress={() =>
                  router.push({
                    pathname: '/accounts/[id]/repayment',
                    params: { id: accountId }
                  })
                }
              />
            ) : null}
            <View style={styles.note}>
              <StyledText
                variant="caption"
                style={[leading, { color: theme.colors.content.secondary }]}
              >
                {translate('coreFinance.accounts.statement.allocationNote')}
              </StyledText>
              <StyledText
                variant="caption"
                style={[leading, { color: theme.colors.content.secondary }]}
              >
                {translateDynamic(
                  'coreFinance.accounts.statement.estimatedAt',
                  {
                    date: getDateFormatter(
                      locale === 'ar' ? 'ar-u-ca-gregory-nu-latn' : 'en-US',
                      {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                        timeZone: data.timeZone ?? undefined
                      }
                    ).format(new Date(data.calculatedAt))
                  }
                )}
              </StyledText>
            </View>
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
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  facts: {
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md
  },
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
  breakdown: { paddingBottom: spacing.sm },
  ltrRow: { ...layoutDirectionStyle('ltr'), flexDirection: 'row' },
  rtlRow: { ...layoutDirectionStyle('ltr'), flexDirection: 'row-reverse' },
  note: { gap: spacing.xs }
});
