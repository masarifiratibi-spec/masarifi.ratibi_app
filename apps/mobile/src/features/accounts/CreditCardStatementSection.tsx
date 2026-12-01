import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { layoutDirectionStyle } from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import {
  colorTokens,
  elevation,
  radius,
  spacing
} from '@/design-system/tokens';
import type { Locale } from '@/domain/foundation';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import {
  useStatementOperations,
  type useCreditCardStatement
} from '@/features/core-finance/core-finance-queries';
import { translate, translateDynamic } from '@/localization/i18n';
import type { CreditCardStatementResponse } from '@/services/contracts/core-finance-service';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial,
  offlineSnapshot
} from '@/services/read-snapshot';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import {
  formatDate,
  formatFinancialDisplayValue
} from '@/utils/format-financial-value';
import { getDateFormatter } from '@/utils/intl-formatters';

type Cycle = 'completed' | 'next';
type Statement = NonNullable<CreditCardStatementResponse['statement']>;
type StatementQuery = ReturnType<typeof useCreditCardStatement>;
type Display = { currencyCode: string; hidden: boolean };

function formatCardAmount(
  amount: number | null,
  currencyCode: string,
  hidden: boolean,
  locale: Locale,
  showPositiveSign = false
) {
  const value = formatFinancialDisplayValue({
    minorUnits: amount ?? undefined,
    currencyCode,
    locale,
    sign:
      amount !== null && amount < 0
        ? 'negative'
        : showPositiveSign && (amount ?? 0) > 0
          ? 'positive'
          : 'none',
    state: hidden ? 'hidden' : amount === null ? 'unknown' : 'estimated'
  });
  return hidden
    ? { ...value, accessibilityLabel: translate('designSystem.privacy.hidden') }
    : value;
}

function CardAmount({
  amount,
  currencyCode,
  hidden,
  headline = false,
  inverse = false
}: Display & {
  amount: number | null;
  headline?: boolean;
  inverse?: boolean;
}) {
  const locale = usePreferenceStore((state) => state.locale);
  const value = formatCardAmount(amount, currencyCode, hidden, locale);
  return (
    <StyledText
      accessibilityLabel={value.accessibilityLabel}
      variant={headline ? 'amount' : 'subtitle'}
      style={[styles.amount, inverse && styles.inverse]}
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
  trackingLabel
}: Display & {
  response: CreditCardStatementResponse | undefined;
  projectedBalance: number | null;
  onTogglePrivacy?: () => void;
  trackingLabel: string | null;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  const balance = response?.signedConfirmedMinor ?? projectedBalance;
  const hasCredit = balance !== null && balance > 0;
  const limit = response?.configuredCreditLimitMinor ?? null;
  const capacity = response?.estimatedAvailableMinor ?? null;
  const amount = balance === null ? null : Math.abs(balance);
  const usage =
    balance === null || limit === null || limit <= 0
      ? null
      : Math.round(Math.max(0, Math.min(100, (-balance / limit) * 100)));
  return (
    <View testID="credit-card-overview" style={styles.overview}>
      <View
        style={[
          styles.overviewHeading,
          { flexDirection: direction === 'rtl' ? 'row-reverse' : 'row' }
        ]}
      >
        <DesignIcon
          name="card"
          label=""
          decorative
          size="md"
          color={colorTokens.teal[100]}
        />
        <StyledText variant="caption" style={styles.inverse}>
          {translate(
            hidden || balance === null
              ? 'coreFinance.accounts.statement.cardBalance'
              : hasCredit
                ? 'coreFinance.accounts.statement.currentCredit'
                : 'coreFinance.accounts.statement.currentDebt'
          )}
        </StyledText>
      </View>
      <CardAmount
        amount={amount}
        currencyCode={currencyCode}
        hidden={hidden}
        headline
        inverse
      />
      {usage !== null && !hidden ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={translate(
            'coreFinance.accounts.statement.limitUsage'
          )}
          accessibilityValue={{ min: 0, max: 100, now: usage }}
          style={styles.progressTrack}
        >
          <View style={[styles.progressFill, { width: `${usage}%` }]} />
        </View>
      ) : null}
      {capacity !== null ? (
        <StatementRow
          label={translate('coreFinance.accounts.statement.availableCredit')}
          inverse
        >
          <CardAmount
            amount={capacity}
            currencyCode={currencyCode}
            hidden={hidden}
            inverse
          />
        </StatementRow>
      ) : null}
      {limit !== null ? (
        <StatementRow
          label={translate('coreFinance.accounts.statement.creditLimit')}
          inverse
        >
          <CardAmount
            amount={limit}
            currencyCode={currencyCode}
            hidden={hidden}
            inverse
          />
        </StatementRow>
      ) : null}
      {!hidden && (response?.overLimitMinor ?? 0) > 0 ? (
        <StatementRow
          label={translate('coreFinance.accounts.statement.overLimit')}
          inverse
        >
          <CardAmount
            amount={response?.overLimitMinor ?? null}
            currencyCode={currencyCode}
            hidden={hidden}
            inverse
          />
        </StatementRow>
      ) : null}
      {trackingLabel ? (
        <StyledText variant="caption" style={styles.inverse}>
          {trackingLabel}
        </StyledText>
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
  inverse = false,
  children
}: {
  label: string;
  inverse?: boolean;
  children: React.ReactNode;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  return (
    <View
      style={[
        styles.row,
        { flexDirection: direction === 'rtl' ? 'row-reverse' : 'row' }
      ]}
    >
      <StyledText
        variant="caption"
        style={[styles.rowLabel, inverse && styles.inverse]}
      >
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
  expanded: boolean;
  onPress: () => void;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  return (
    <ActionButton
      accessibilityState={{ expanded }}
      icon={
        <DesignIcon
          name={expanded ? 'chevronDown' : 'chevronEnd'}
          label=""
          decorative
          direction={direction}
          size="sm"
        />
      }
      label={label}
      onPress={onPress}
      variant="secondary"
    />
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
        elevation.card,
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

function CycleOperations({
  accountId,
  accountName,
  cycle,
  response,
  hidden,
  largeText,
  onRefresh
}: {
  accountId: string;
  accountName: string;
  cycle: Cycle;
  response: CreditCardStatementResponse;
  hidden: boolean;
  largeText: boolean;
  onRefresh: () => void;
}) {
  const query = useStatementOperations(accountId, cycle, response);
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  if (query.isOutdated) {
    return (
      <View style={styles.stack}>
        <StyledText variant="caption" accessibilityLiveRegion="polite">
          {translate('coreFinance.accounts.statement.operationsChanged')}
        </StyledText>
        <ActionButton
          label={translate('coreFinance.action.retry')}
          variant="quiet"
          onPress={onRefresh}
        />
      </View>
    );
  }
  if (query.isLoading) {
    return (
      <StyledText variant="caption" accessibilityLiveRegion="polite">
        {translate('coreFinance.state.loading')}
      </StyledText>
    );
  }
  if (query.isError && !hasReadableSnapshot(query)) {
    return (
      <View style={styles.stack}>
        <StyledText variant="caption" accessibilityLiveRegion="polite">
          {translate('coreFinance.state.error')}
        </StyledText>
        <ActionButton
          label={translate('coreFinance.action.retry')}
          variant="quiet"
          onPress={() => void query.refetch()}
        />
      </View>
    );
  }
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <View style={styles.stack}>
      <FinancialRefreshStatus query={query} />
      {items.length ? (
        items.map((transaction) => {
          const date = formatDate(
            transaction.occurredAt,
            locale,
            response.timeZone ?? undefined
          );
          const amount = formatCardAmount(
            transaction.statementSignedMinor,
            response.currencyCode,
            hidden,
            locale,
            true
          );
          return (
            <Pressable
              key={transaction.id}
              accessibilityRole="button"
              accessibilityLabel={[
                transaction.title,
                accountName,
                date,
                amount.accessibilityLabel
              ].join(', ')}
              onPress={() => router.push(`/transactions/${transaction.id}`)}
              style={[
                styles.operation,
                {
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
                <StyledText variant="caption">{date}</StyledText>
              </View>
              <StyledText style={styles.amount} variant="subtitle">
                {amount.text}
              </StyledText>
            </Pressable>
          );
        })
      ) : (
        <StyledText variant="caption">
          {translate('coreFinance.accounts.statement.noCycleOperations')}
        </StyledText>
      )}
      {query.hasNextPage ? (
        <ActionButton
          label={translate('coreFinance.accounts.statement.moreOperations')}
          variant="quiet"
          loading={query.isFetchingNextPage}
          onPress={() => void query.fetchNextPage()}
        />
      ) : null}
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
  accountName,
  currencyCode,
  hidden,
  largeText,
  query,
  onPayment,
  onEdit
}: Display & {
  accountId: string;
  accountName: string;
  largeText: boolean;
  query: StatementQuery;
  onPayment?: () => void;
  onEdit?: () => void;
}) {
  const [details, setDetails] = useState(false);
  const [operations, setOperations] = useState<Cycle | null>(null);
  const locale = usePreferenceStore((state) => state.locale);
  const data = hasReadableSnapshot(query) ? query.data : undefined;
  const statement = data?.statement;
  const calendarDate = (value: string) =>
    formatDate(Date.parse(value), locale, 'UTC');
  const estimatedAt =
    data &&
    getDateFormatter(locale === 'ar' ? 'ar-u-nu-latn' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: data.timeZone ?? undefined
    }).format(new Date(data.calculatedAt));
  const refresh = () => void query.refetch();
  const toggleOperations = (cycle: Cycle) =>
    setOperations((current) => (current === cycle ? null : cycle));
  const amount = (value: number) => (
    <CardAmount amount={value} currencyCode={currencyCode} hidden={hidden} />
  );

  return (
    <View style={styles.panels}>
      <StatementBox testID="credit-card-statement">
        <StyledText variant="subtitle" accessibilityRole="header">
          {translate('coreFinance.accounts.statement.title')}
        </StyledText>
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
            <StyledText variant="caption">
              {translateDynamic('coreFinance.accounts.statement.closingOn', {
                date: calendarDate(statement.closingDate)
              })}
            </StyledText>
            <StyledText variant="caption">
              {translate(
                !hidden && statement.remainingDueMinor === 0
                  ? 'coreFinance.accounts.statement.noAmountDue'
                  : 'coreFinance.accounts.statement.remainingDue'
              )}
            </StyledText>
            <CardAmount
              amount={statement.remainingDueMinor}
              currencyCode={currencyCode}
              hidden={hidden}
              headline
            />
            <StatementRow
              label={translate('coreFinance.accounts.statement.dueDate')}
            >
              <StyledText variant="subtitle">
                {calendarDate(statement.dueDate)}
              </StyledText>
            </StatementRow>
            {data.configuredMinimumPaymentMinor !== null ? (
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
            onPress={refresh}
          />
        ) : null}
        {data?.reason === 'missing_terms' && onEdit ? (
          <ActionButton
            label={translate('coreFinance.accounts.statement.editTerms')}
            variant="secondary"
            onPress={onEdit}
          />
        ) : null}
        {onPayment ? (
          <ActionButton
            label={translate('coreFinance.accounts.statement.recordPayment')}
            onPress={onPayment}
          />
        ) : null}
        {statement && data ? (
          <>
            <CardDisclosure
              label={translate('coreFinance.accounts.statement.breakdown')}
              expanded={details}
              onPress={() => {
                if (details && operations === 'completed') setOperations(null);
                setDetails(!details);
              }}
            />
            {details ? (
              <>
                <CompletedBreakdown
                  statement={statement}
                  currencyCode={currencyCode}
                  hidden={hidden}
                />
                <CardDisclosure
                  label={translate(
                    'coreFinance.accounts.statement.completedOperations'
                  )}
                  expanded={operations === 'completed'}
                  onPress={() => toggleOperations('completed')}
                />
                {operations === 'completed' ? (
                  <CycleOperations
                    accountId={accountId}
                    accountName={accountName}
                    cycle="completed"
                    response={data}
                    hidden={hidden}
                    largeText={largeText}
                    onRefresh={refresh}
                  />
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
        {estimatedAt ? (
          <StyledText variant="caption">
            {translateDynamic('coreFinance.accounts.statement.estimatedAt', {
              date: estimatedAt
            })}
          </StyledText>
        ) : null}
      </StatementBox>
      {statement && data ? (
        <StatementBox testID="credit-card-next-statement">
          <StyledText variant="subtitle" accessibilityRole="header">
            {translate('coreFinance.accounts.statement.nextTitle')}
          </StyledText>
          <StyledText variant="caption">
            {translateDynamic('coreFinance.accounts.statement.nextClosingOn', {
              date: calendarDate(statement.nextClosingDate)
            })}
          </StyledText>
          <StatementRow
            label={translate('coreFinance.accounts.statement.newPurchases')}
          >
            {amount(statement.newCyclePurchasesMinor)}
          </StatementRow>
          {hidden || statement.newCycleRefundsMinor > 0 ? (
            <StatementRow
              label={translate('coreFinance.accounts.statement.newRefunds')}
            >
              {amount(statement.newCycleRefundsMinor)}
            </StatementRow>
          ) : null}
          {hidden || statement.otherNewCycleDebitsMinor > 0 ? (
            <StatementRow
              label={translate('coreFinance.accounts.statement.otherDebits')}
            >
              {amount(statement.otherNewCycleDebitsMinor)}
            </StatementRow>
          ) : null}
          <CardDisclosure
            label={translate('coreFinance.accounts.statement.nextOperations')}
            expanded={operations === 'next'}
            onPress={() => toggleOperations('next')}
          />
          {operations === 'next' ? (
            <CycleOperations
              accountId={accountId}
              accountName={accountName}
              cycle="next"
              response={data}
              hidden={hidden}
              largeText={largeText}
              onRefresh={refresh}
            />
          ) : null}
        </StatementBox>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  amount: { fontVariant: ['tabular-nums'], writingDirection: 'ltr' },
  box: {
    borderRadius: radius.lg,
    borderWidth: 1,
    gap: spacing.sm,
    padding: spacing.md
  },
  inverse: { color: colorTokens.surface.white },
  overview: {
    backgroundColor: colorTokens.teal[950],
    borderRadius: radius.lg,
    gap: spacing.sm,
    marginBottom: spacing.md,
    padding: spacing.lg
  },
  overviewHeading: {
    ...layoutDirectionStyle('ltr'),
    alignItems: 'center',
    gap: spacing.sm
  },
  operation: {
    ...layoutDirectionStyle('ltr'),
    alignItems: 'baseline',
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
    justifyContent: 'space-between',
    minHeight: 44,
    paddingVertical: spacing.sm
  },
  operationCopy: { flexShrink: 1 },
  panels: { gap: spacing.md },
  progressFill: { backgroundColor: colorTokens.teal[300], height: '100%' },
  privacyAction: {
    alignSelf: 'flex-start',
    backgroundColor: colorTokens.teal[900]
  },
  progressTrack: {
    backgroundColor: colorTokens.teal[800],
    borderRadius: radius.sm,
    height: 5,
    overflow: 'hidden'
  },
  row: {
    ...layoutDirectionStyle('ltr'),
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: spacing.xs,
    justifyContent: 'space-between'
  },
  rowLabel: { flexShrink: 1 },
  stack: { gap: spacing.sm }
});
