import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { layoutDirectionStyle } from '@/design-system/direction';
import {
  colorTokens,
  minTouchTarget,
  radius,
  spacing
} from '@/design-system/tokens';
import { getCurrencyDetails, getCurrencySymbol } from '@/domain/currencies';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import type { useCreditCardStatement } from '@/features/core-finance/core-finance-queries';
import { translate, translateDynamic } from '@/localization/i18n';
import type { CreditCardStatementResponse } from '@/services/contracts/core-finance-service';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial,
  offlineSnapshot
} from '@/services/read-snapshot';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { getDateFormatter } from '@/utils/intl-formatters';

import {
  formatCardAmount,
  type StatementCycle
} from './credit-card-statement-presentation';

type Statement = NonNullable<CreditCardStatementResponse['statement']>;
type StatementQuery = ReturnType<typeof useCreditCardStatement>;
type Display = { currencyCode: string; hidden: boolean };

function useRowDirection() {
  const direction = usePreferenceStore((state) => state.direction);
  return direction === 'rtl' ? styles.rtlRow : styles.ltrRow;
}

function CardAmount({
  amount,
  currencyCode,
  hidden,
  headline = false,
  inverse = false
}: Display & { amount: number | null; headline?: boolean; inverse?: boolean }) {
  const locale = usePreferenceStore((state) => state.locale);
  const value = formatCardAmount(amount, currencyCode, hidden, locale);
  // Keep the ledger's exact decimal string. Only Arabic presentation abbreviates whole units.
  const numeric = value.text.replace(/[\u2066\u2069]/g, '').split(/\s+/)[0];
  const arabicNumber = numeric.replace(/[.٫]0+$/, '');
  const unit =
    currencyCode === 'SAR'
      ? translate('coreFinance.accounts.statement.riyal')
      : getCurrencySymbol(getCurrencyDetails(currencyCode), 'ar');
  const numberStyle = [
    styles.amount,
    headline ? styles.headlineAmount : styles.smallAmount,
    inverse && styles.inverse,
    headline && inverse && styles.heroAmount
  ];
  if (locale === 'ar') {
    return (
      <View
        accessible
        accessibilityLabel={value.accessibilityLabel}
        style={[styles.ltrRow, styles.amountWithUnit]}
      >
        <StyledText
          accessible={false}
          variant={headline ? 'amount' : 'subtitle'}
          style={numberStyle}
        >
          {arabicNumber}
        </StyledText>
        <StyledText
          accessible={false}
          variant="subtitle"
          style={[styles.smallAmount, inverse && styles.inverse]}
        >
          {unit}
        </StyledText>
      </View>
    );
  }
  return (
    <StyledText
      accessibilityLabel={value.accessibilityLabel}
      variant={headline ? 'amount' : 'subtitle'}
      style={numberStyle}
    >
      {value.text}
    </StyledText>
  );
}

export function CreditCardOverview({
  response,
  projectedBalance,
  currencyCode,
  hidden,
  onTogglePrivacy,
  configuredLimit
}: Display & {
  response: CreditCardStatementResponse | undefined;
  projectedBalance: number | null;
  configuredLimit?: number | null;
  onTogglePrivacy?: () => void;
}) {
  const rowDirection = useRowDirection();
  const balance = response ? response.signedConfirmedMinor : projectedBalance;
  const limit = response
    ? response.configuredCreditLimitMinor
    : (configuredLimit ?? null);
  const usage =
    balance !== null && limit !== null && limit > 0
      ? Math.round(Math.min(1, Math.max(0, -balance / limit)) * 100)
      : null;
  const display = { currencyCode, hidden };
  const numbers = (value: number | null) => (
    <CardAmount {...display} amount={value} inverse />
  );
  return (
    <View testID="credit-card-overview" style={styles.overview}>
      <View
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={StyleSheet.absoluteFill}
      >
        <Svg width="100%" height="100%" accessible={false}>
          <Defs>
            <RadialGradient id="cardGlow" cx="0%" cy="0%" rx="90%" ry="110%">
              <Stop offset="0" stopColor={colorTokens.teal[600]} />
              <Stop offset="1" stopColor={colorTokens.teal[900]} />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#cardGlow)" />
        </Svg>
      </View>
      <StyledText variant="caption" style={styles.inverse}>
        {translate(
          hidden || balance === null
            ? 'coreFinance.accounts.statement.cardBalance'
            : balance > 0
              ? 'coreFinance.accounts.statement.currentCredit'
              : 'coreFinance.accounts.statement.currentDebt'
        )}
      </StyledText>
      <View style={rowDirection}>
        <CardAmount
          {...display}
          amount={balance === null ? null : Math.abs(balance)}
          headline
          inverse
        />
      </View>
      {usage !== null && !hidden ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={translate(
            'coreFinance.accounts.statement.limitUsage'
          )}
          accessibilityValue={{ min: 0, max: 100, now: usage }}
          style={[styles.progressTrack, rowDirection]}
        >
          <View style={[styles.progressFill, { width: `${usage}%` }]} />
        </View>
      ) : null}
      {limit !== null ? (
        <View style={[styles.headingRow, rowDirection]}>
          <View style={[styles.stat, rowDirection]}>
            <StyledText variant="caption" style={styles.inverse}>
              {translate('coreFinance.accounts.statement.availableCredit')}
            </StyledText>
            {numbers(response?.estimatedAvailableMinor ?? null)}
          </View>
          <View style={[styles.stat, rowDirection]}>
            <StyledText variant="caption" style={styles.inverse}>
              {translate('coreFinance.accounts.statement.creditLimit')}
            </StyledText>
            {numbers(limit)}
          </View>
        </View>
      ) : null}
      {!hidden && (response?.overLimitMinor ?? 0) > 0 ? (
        <View style={[styles.stat, rowDirection]}>
          <StyledText variant="caption" style={styles.inverse}>
            {translate('coreFinance.accounts.statement.overLimit')}
          </StyledText>
          {numbers(response?.overLimitMinor ?? null)}
        </View>
      ) : null}
      {onTogglePrivacy ? (
        <ActionButton
          label={translate(
            hidden
              ? 'coreFinance.accounts.statement.revealAmounts'
              : 'coreFinance.accounts.statement.hideAmounts'
          )}
          labelStyle={styles.inverse}
          onPress={onTogglePrivacy}
          style={styles.privacyAction}
          variant="quiet"
        />
      ) : null}
    </View>
  );
}

function StatementRow({
  label,
  children
}: {
  label: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const rowDirection = useRowDirection();
  return (
    <View
      style={[
        styles.row,
        rowDirection,
        { borderColor: theme.colors.borders.default }
      ]}
    >
      <StyledText variant="caption" style={styles.rowLabel}>
        {label}
      </StyledText>
      {children}
    </View>
  );
}

export function CardDisclosure({
  label,
  expanded,
  onPress
}: {
  label: string;
  expanded?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const rowDirection = useRowDirection();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.disclosure,
        rowDirection,
        pressed && { backgroundColor: theme.colors.surfaces.brandSubtle }
      ]}
    >
      <StyledText
        accessible={false}
        style={[styles.triangle, { color: theme.colors.content.link }]}
      >
        {expanded ? '▾' : direction === 'rtl' ? '◂' : '▸'}
      </StyledText>
      <StyledText
        accessible={false}
        variant="subtitle"
        style={[styles.controlLabel, { color: theme.colors.content.link }]}
      >
        {label}
      </StyledText>
    </Pressable>
  );
}

function StatementBox({
  testID,
  children
}: {
  testID: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View
      testID={testID}
      style={[
        styles.box,
        {
          backgroundColor: theme.colors.surfaces.card,
          borderColor: theme.colors.borders.default
        }
      ]}
    >
      {children}
    </View>
  );
}

function CompletedBreakdown({
  statement,
  currencyCode,
  hidden
}: Display & { statement: Statement }) {
  const rows = [
    [
      'coreFinance.accounts.statement.carryover',
      statement.signedCarryoverMinor
    ],
    [
      'coreFinance.accounts.statement.opening',
      statement.signedOpeningInPeriodMinor
    ],
    ['coreFinance.accounts.statement.closingDebt', statement.closingDebtMinor],
    [
      'coreFinance.accounts.statement.appliedPayments',
      statement.repaymentsAppliedMinor
    ],
    [
      'coreFinance.accounts.statement.otherCredits',
      statement.otherCreditsAppliedMinor
    ]
  ] as const;
  return (
    <View style={styles.stack}>
      {rows.map(([label, amount]) => (
        <StatementRow key={label} label={translate(label)}>
          <CardAmount
            amount={amount}
            currencyCode={currencyCode}
            hidden={hidden}
          />
        </StatementRow>
      ))}
      <StyledText variant="caption">
        {translate('coreFinance.accounts.statement.allocationNote')}
      </StyledText>
    </View>
  );
}

const reasonLabels = {
  missing_terms: 'coreFinance.accounts.statement.missingTerms',
  invalid_timezone: 'coreFinance.accounts.statement.invalidTimezone',
  insufficient_history: 'coreFinance.accounts.statement.incomplete',
  unsupported_account_type: 'coreFinance.accounts.statement.unavailable'
} as const;

export function CreditCardStatementSection({
  accountId,
  currencyCode,
  hidden,
  query,
  onPayment,
  onEdit
}: Display & {
  accountId: string;
  query: StatementQuery;
  onPayment?: () => void;
  onEdit?: () => void;
}) {
  const [details, setDetails] = useState(false);
  const locale = usePreferenceStore((state) => state.locale);
  const theme = useTheme();
  const rowDirection = useRowDirection();
  const data = hasReadableSnapshot(query) ? query.data : undefined;
  const statement = data?.statement;
  const calendarLocale = locale === 'ar' ? 'ar-u-ca-gregory-nu-latn' : 'en-US';
  const formatCalendar = (value: string, options: Intl.DateTimeFormatOptions) =>
    getDateFormatter(calendarLocale, { ...options, timeZone: 'UTC' }).format(
      new Date(value)
    );
  const shortDate = (value: string) =>
    formatCalendar(value, { month: 'long', day: 'numeric' });
  const estimatedAt =
    data &&
    getDateFormatter(calendarLocale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: data.timeZone ?? undefined
    }).format(new Date(data.calculatedAt));
  const openOperations = (cycle: StatementCycle) =>
    router.push({
      pathname: '/accounts/[id]/statement-operations',
      params: { id: accountId, cycle }
    });
  const amount = (value: number | null) => (
    <CardAmount amount={value} currencyCode={currencyCode} hidden={hidden} />
  );
  const paid = !hidden && statement?.remainingDueMinor === 0;
  const primaryAction =
    data?.reason === 'missing_terms' && onEdit ? onEdit : onPayment;
  return (
    <View style={styles.panels}>
      <StatementBox testID="credit-card-statement">
        <View style={[styles.headingRow, rowDirection]}>
          <StyledText
            variant="subtitle"
            accessibilityRole="header"
            style={[
              styles.panelTitle,
              { textAlign: locale === 'ar' ? 'right' : 'left' }
            ]}
          >
            {statement
              ? translateDynamic('coreFinance.accounts.statement.monthTitle', {
                  month: formatCalendar(statement.closingDate, {
                    month: 'long'
                  })
                })
              : translate('coreFinance.accounts.statement.title')}
          </StyledText>
          {data ? (
            <View
              style={[
                styles.badge,
                { backgroundColor: theme.colors.surfaces.brandSubtle }
              ]}
            >
              <StyledText
                variant="caption"
                style={[styles.badgeText, { color: theme.colors.content.link }]}
              >
                {translate(
                  statement
                    ? paid
                      ? 'coreFinance.accounts.statement.paidBadge'
                      : 'coreFinance.accounts.statement.estimateBadge'
                    : 'coreFinance.accounts.statement.incompleteBadge'
                )}
              </StyledText>
            </View>
          ) : null}
        </View>
        <FinancialRefreshStatus query={query} />
        {data &&
        (query.fetchStatus === 'paused' || offlineSnapshot(data)) &&
        !query.isError ? (
          <StyledText variant="caption" accessibilityLiveRegion="polite">
            {translate('coreFinance.accounts.statement.cached')}
          </StyledText>
        ) : null}
        {statement && data ? (
          <>
            <StyledText
              variant="caption"
              style={{ color: theme.colors.content.secondary }}
            >
              {translate(
                paid
                  ? 'coreFinance.accounts.statement.noAmountDue'
                  : 'coreFinance.accounts.statement.remainingDue'
              )}
            </StyledText>
            <View style={rowDirection}>
              <CardAmount
                amount={statement.remainingDueMinor}
                currencyCode={currencyCode}
                hidden={hidden}
                headline
              />
            </View>
            <StatementRow
              label={translate('coreFinance.accounts.statement.dueDate')}
            >
              <StyledText variant="subtitle" style={styles.controlLabel}>
                {shortDate(statement.dueDate)}
              </StyledText>
            </StatementRow>
            {data.configuredMinimumPaymentMinor !== null && !paid ? (
              <StatementRow
                label={translate(
                  'coreFinance.accounts.statement.recordedMinimum'
                )}
              >
                {amount(data.configuredMinimumPaymentMinor)}
              </StatementRow>
            ) : null}
          </>
        ) : (
          <StyledText variant="caption" accessibilityLiveRegion="polite">
            {translate(
              query.isLoading
                ? 'coreFinance.state.loading'
                : data?.reason
                  ? reasonLabels[data.reason]
                  : 'coreFinance.accounts.statement.unavailable'
            )}
          </StyledText>
        )}
        {query.isError && !isAuthoritativeReadDenial(query.error) ? (
          <ActionButton
            label={translate('coreFinance.action.retry')}
            variant="quiet"
            onPress={() => void query.refetch()}
          />
        ) : null}
        <View style={[styles.actions, rowDirection]}>
          {primaryAction && !paid ? (
            <ActionButton
              label={translate(
                primaryAction === onEdit
                  ? 'coreFinance.accounts.statement.editTerms'
                  : 'coreFinance.accounts.statement.recordPayment'
              )}
              style={styles.action}
              labelStyle={styles.controlLabel}
              onPress={primaryAction}
            />
          ) : null}
          {statement ? (
            <ActionButton
              label={translate('coreFinance.accounts.statement.detailsLink')}
              variant="secondary"
              style={[
                styles.action,
                { backgroundColor: theme.colors.surfaces.card }
              ]}
              labelStyle={styles.controlLabel}
              onPress={() => setDetails((current) => !current)}
              accessibilityState={{ expanded: details }}
            />
          ) : null}
        </View>
        {onPayment && (statement || primaryAction !== onPayment) ? (
          <CardDisclosure
            label={translate('coreFinance.accounts.statement.paymentLink')}
            onPress={onPayment}
          />
        ) : null}
        {statement ? (
          <>
            <CardDisclosure
              label={translate('coreFinance.accounts.statement.breakdown')}
              expanded={details}
              onPress={() => setDetails(!details)}
            />
            {details ? (
              <View
                style={[
                  styles.breakdown,
                  { backgroundColor: theme.colors.surfaces.brandSubtle }
                ]}
              >
                <StyledText variant="caption">
                  {translateDynamic(
                    'coreFinance.accounts.statement.closingOn',
                    {
                      date: formatCalendar(statement.closingDate, {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric'
                      })
                    }
                  )}
                </StyledText>
                <CompletedBreakdown
                  statement={statement}
                  currencyCode={currencyCode}
                  hidden={hidden}
                />
                {estimatedAt ? (
                  <StyledText variant="caption">
                    {translateDynamic(
                      'coreFinance.accounts.statement.estimatedAt',
                      { date: estimatedAt }
                    )}
                  </StyledText>
                ) : null}
                <CardDisclosure
                  label={translate(
                    'coreFinance.accounts.statement.completedOperations'
                  )}
                  onPress={() => openOperations('completed')}
                />
              </View>
            ) : null}
          </>
        ) : null}
      </StatementBox>
      <StatementBox
        testID={
          statement
            ? 'credit-card-next-statement'
            : 'credit-card-next-unavailable'
        }
      >
        <View style={[styles.headingRow, rowDirection]}>
          <StyledText
            variant="subtitle"
            accessibilityRole="header"
            style={[
              styles.panelTitle,
              { textAlign: locale === 'ar' ? 'right' : 'left' }
            ]}
          >
            {translate('coreFinance.accounts.statement.nextTitle')}
          </StyledText>
          {statement ? (
            <StyledText
              variant="caption"
              style={{ color: theme.colors.content.secondary }}
            >
              {shortDate(statement.nextClosingDate)}
            </StyledText>
          ) : null}
        </View>
        <StatementRow
          label={translate('coreFinance.accounts.statement.newPurchases')}
        >
          {amount(statement?.newCyclePurchasesMinor ?? null)}
        </StatementRow>
        {statement && (hidden || statement.newCycleRefundsMinor > 0) ? (
          <StatementRow
            label={translate('coreFinance.accounts.statement.newRefunds')}
          >
            {amount(statement.newCycleRefundsMinor)}
          </StatementRow>
        ) : null}
        {statement && (hidden || statement.otherNewCycleDebitsMinor > 0) ? (
          <StatementRow
            label={translate('coreFinance.accounts.statement.otherDebits')}
          >
            {amount(statement.otherNewCycleDebitsMinor)}
          </StatementRow>
        ) : null}
        {statement ? (
          <CardDisclosure
            label={translate('coreFinance.accounts.statement.nextOperations')}
            onPress={() => openOperations('next')}
          />
        ) : null}
      </StatementBox>
    </View>
  );
}

const styles = StyleSheet.create({
  amount: {
    fontVariant: ['tabular-nums'],
    writingDirection: 'ltr',
    textAlign: 'left'
  },
  smallAmount: { fontSize: 13, lineHeight: 20 },
  headlineAmount: { fontSize: 28, lineHeight: 39 },
  heroAmount: { fontSize: 32, lineHeight: 46 },
  amountWithUnit: { alignItems: 'baseline', gap: spacing.xs, flexShrink: 1 },
  box: {
    borderRadius: radius.card,
    borderWidth: 1,
    padding: spacing.md,
    gap: 2
  },
  inverse: { color: colorTokens.surface.white },
  overview: {
    backgroundColor: colorTokens.teal[900],
    borderRadius: 20,
    padding: spacing.lg,
    overflow: 'hidden',
    marginBottom: spacing.md,
    gap: spacing.xs
  },
  panels: { gap: spacing.md },
  progressFill: {
    backgroundColor: colorTokens.teal[300],
    height: '100%',
    borderRadius: radius.pill
  },
  privacyAction: {
    alignSelf: 'flex-start',
    backgroundColor: colorTokens.teal[900]
  },
  progressTrack: {
    backgroundColor: colorTokens.onboarding.start,
    borderRadius: radius.pill,
    height: 5,
    overflow: 'hidden',
    marginVertical: spacing.xs
  },
  ltrRow: { ...layoutDirectionStyle('ltr'), flexDirection: 'row' },
  rtlRow: { ...layoutDirectionStyle('ltr'), flexDirection: 'row-reverse' },
  headingRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs
  },
  stat: { alignItems: 'baseline', flexWrap: 'wrap', gap: spacing.xs },
  panelTitle: { fontSize: 16, flexGrow: 1, flexBasis: 150 },
  badge: {
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2
  },
  badgeText: { fontSize: 11, lineHeight: 18 },
  row: {
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: spacing.xs,
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth
  },
  rowLabel: { flexShrink: 1 },
  actions: { flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  action: {
    flexGrow: 1,
    flexBasis: 120,
    minHeight: minTouchTarget,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: spacing.md
  },
  controlLabel: { fontSize: 13, lineHeight: 21 },
  disclosure: {
    alignItems: 'center',
    minHeight: minTouchTarget,
    gap: spacing.xs
  },
  triangle: { fontSize: 12 },
  stack: { gap: spacing.xs },
  breakdown: { padding: spacing.sm, borderRadius: spacing.md, gap: spacing.xs }
});
