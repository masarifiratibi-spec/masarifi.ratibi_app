import React, { useMemo, useState } from 'react';
import {
  FlatList,
  useWindowDimensions,
  Pressable,
  StyleSheet,
  View
} from 'react-native';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import {
  layoutDirectionStyle,
  leadingTextStyle
} from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import { radius, spacing } from '@/design-system/tokens';
import { CardAllActivity } from './CardAllActivity';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import {
  useAccount,
  useCreditCardStatement,
  useStatementOperations
} from '@/features/core-finance/core-finance-queries';
import { translate } from '@/localization/i18n';
import type {
  CreditCardStatement,
  StatementOperationsPage
} from '@/services/contracts/core-finance-service';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial,
  offlineSnapshot
} from '@/services/read-snapshot';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { formatDate } from '@/utils/format-financial-value';

import { CardAmount } from './CardAmount';
import {
  formatCardAmount,
  type StatementCycle
} from './credit-card-statement-presentation';

type Operation = StatementOperationsPage['items'][number];

export function CardStatementOperationsScreen({
  accountId,
  cycle: initialCycle,
  closingDate,
  fromStatement = false
}: {
  accountId: string;
  cycle: StatementCycle | 'all' | null;
  fromStatement?: boolean;
  closingDate?: string;
}) {
  const [scope, setScope] = useState(initialCycle);
  const cycle = scope === 'all' ? null : scope;
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed, reveal, reset } = useSensitiveVisibility();
  const theme = useTheme();
  const account = useAccount(scope ? accountId : '');
  const card =
    hasReadableSnapshot(account) &&
    account.data?.type === 'credit_card' &&
    account.data.id === accountId
      ? account.data
      : undefined;
  const statement = useCreditCardStatement(accountId, Boolean(card && cycle), closingDate);
  const snapshot =
    card &&
    hasReadableSnapshot(statement) &&
    statement.data?.accountId === accountId &&
    statement.data.status === 'available'
      ? statement.data
      : undefined;
  const operations = useStatementOperations(accountId, cycle, snapshot, closingDate);
  const usableOperations =
    hasReadableSnapshot(operations) && !operations.isOutdated
      ? operations.data
      : undefined;
  const entries = useMemo(
    () => usableOperations?.pages.flatMap((page) => page.items) ?? [],
    [usableOperations]
  );
  // Adjacent virtualized rows compare the same dates to group operations by day.
  const dateLabels = new Map<number, string>();
  function operationDate(timestamp: number) {
    let label = dateLabels.get(timestamp);
    if (label === undefined) {
      label = formatDate(timestamp, locale, snapshot?.timeZone ?? undefined);
      dateLabels.set(timestamp, label);
    }
    return label;
  }
  const refreshStatement = () => void statement.refetch();
  const loading = Boolean(
    accountId &&
    scope &&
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
    scope &&
    account.isError &&
    !isAuthoritativeReadDenial(account.error)
  );
  const pausedWithoutData =
    !usableOperations &&
    [account, statement, operations].some(
      (query) => query.fetchStatus === 'paused'
    );

  function goBack() {
    if (!accountId) return router.dismissTo('/accounts');
    if (!fromStatement) return router.dismissTo(`/accounts/${accountId}`);
    if (closingDate) {
      return router.dismissTo({
        pathname: '/accounts/[id]/statement',
        params: { id: accountId, closingDate }
      });
    }
    return router.dismissTo(`/accounts/${accountId}/statement`);
  }

  return (
    <View
      style={[styles.screen, { backgroundColor: theme.colors.surfaces.page }]}
    >
      <AppBar
        variant="page"
        direction={direction}
        onBack={goBack}
        title={translate('coreFinance.accounts.statement.allActivity')}
      />
      {card && scope ? (
        <View
          accessibilityRole="tablist"
          style={[
            styles.tabs,
            { backgroundColor: theme.colors.surfaces.brandSubtle },
            direction === 'rtl' ? styles.rtlRow : styles.ltrRow
          ]}
        >
          {(
            [
              ['all', 'coreFinance.ledger.quick.all'],
              ['next', 'coreFinance.accounts.statement.tabCurrent'],
              ['completed', 'coreFinance.accounts.statement.tabCompleted']
            ] as const
          ).map(([value, label]) => (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: scope === value }}
              onPress={() => setScope(value)}
              style={({ pressed }) => [
                styles.tab,
                {
                  backgroundColor:
                    scope === value
                      ? theme.colors.surfaces.card
                      : pressed
                        ? theme.colors.interactions.quietPressed
                        : 'transparent',
                  borderColor:
                    scope === value
                      ? theme.colors.borders.default
                      : 'transparent'
                }
              ]}
            >
              <StyledText
                variant={scope === value ? 'subtitle' : 'body'}
                style={{
                  fontSize: 14,
                  lineHeight: 21,
                  textAlign: 'center',
                  writingDirection: direction,
                  color:
                    scope === value
                      ? theme.colors.content.link
                      : theme.colors.content.secondary
                }}
              >
                {translate(label)}
              </StyledText>
            </Pressable>
          ))}
        </View>
      ) : null}
      {scope === 'all' && card ? (
        <CardAllActivity accountId={card.id} />
      ) : snapshot?.statement && usableOperations && cycle ? (
        <FlatList
          testID="credit-card-operations-list"
          contentContainerStyle={styles.body}
          data={entries}
          initialNumToRender={10}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={
            <View style={styles.intro}>
              <CycleSummary
                cycle={cycle}
                statement={snapshot.statement}
                timeZone={snapshot.timeZone ?? undefined}
                currencyCode={snapshot.currencyCode}
                hidden={hideBalances && !revealed}
              />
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
                label={translate('coreFinance.accounts.statement.moreOperations')}
                variant="quiet"
                loading={operations.isFetchingNextPage}
                onPress={() => void operations.fetchNextPage()}
              />
            ) : null
          }
          onRefresh={refreshStatement}
          refreshing={statement.isRefetching}
          renderItem={({ item, index }) => {
            const date = operationDate(item.occurredAt);
            const previous = entries[index - 1];
            const next = entries[index + 1];
            const first =
              !previous ||
              operationDate(previous.occurredAt) !== date;
            const last =
              !next || operationDate(next.occurredAt) !== date;
            return (
              <>
                {first ? (
                  <StyledText
                    variant="subtitle"
                    accessibilityRole="header"
                    style={[
                      styles.dayLabel,
                      leadingTextStyle(direction),
                      { color: theme.colors.content.primary }
                    ]}
                  >
                    {date}
                  </StyledText>
                ) : null}
                <OperationRow
                  accountId={accountId}
                  currencyCode={snapshot.currencyCode}
                  hidden={hideBalances && !revealed}
                  date={date}
                  transaction={item}
                  first={first}
                  last={last}
                />
              </>
            );
          }}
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

function CycleSummary({
  cycle,
  statement,
  timeZone,
  currencyCode,
  hidden
}: {
  cycle: StatementCycle;
  statement: CreditCardStatement;
  timeZone?: string;
  currencyCode: string;
  hidden: boolean;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const completed = cycle === 'completed';
  const start = formatDate(
    Date.parse(
      completed
        ? statement.periodStartInclusive
        : statement.nextPeriodStartInclusive
    ),
    locale,
    timeZone
  );
  // Closing dates are calendar labels, while the start is a ledger instant.
  const end = formatDate(
    Date.parse(completed ? statement.closingDate : statement.nextClosingDate),
    locale,
    'UTC'
  );
  const leading = leadingTextStyle(direction);
  const row = direction === 'rtl' ? styles.rtlRow : styles.ltrRow;
  return (
    <View
      style={[
        styles.summary,
        {
          backgroundColor: theme.colors.surfaces.card,
          borderColor: theme.colors.borders.default
        }
      ]}
    >
      <View style={[styles.metricRow, row]}>
        <StyledText
          variant="body"
          style={[styles.metricLabel, leading]}
        >
          {translate(
            completed
              ? 'coreFinance.accounts.statement.closingDebt'
              : 'coreFinance.accounts.statement.newPurchases'
          )}
        </StyledText>
        <CardAmount
          currencyCode={currencyCode}
          hidden={hidden}
          amount={
            completed
              ? statement.closingDebtMinor
              : statement.newCyclePurchasesMinor
          }
          detail
        />
      </View>
      <View style={[styles.dates, row]}>
        <DesignIcon
          name="calendar"
          label=""
          decorative
          size="sm"
          color={theme.colors.content.secondary}
        />
        <StyledText
          variant="caption"
          style={[leading, { color: theme.colors.content.secondary }]}
        >
          {start} – {end}
        </StyledText>
      </View>
      {!completed
        ? (
            [
              [
                'coreFinance.accounts.statement.newRefunds',
                statement.newCycleRefundsMinor
              ],
              [
                'coreFinance.accounts.statement.otherDebits',
                statement.otherNewCycleDebitsMinor
              ]
            ] as const
          ).map(([label, amount]) =>
            hidden || amount > 0 ? (
              <View key={label} style={[styles.dates, row]}>
                <StyledText
                  variant="caption"
                  style={[leading, { color: theme.colors.content.secondary }]}
                >
                  {translate(label)}
                </StyledText>
                <CardAmount
                  currencyCode={currencyCode}
                  hidden={hidden}
                  amount={amount}
                />
              </View>
            ) : null
          )
        : null}
    </View>
  );
}

function OperationRow({
  accountId,
  transaction,
  currencyCode,
  hidden,
  date,
  first,
  last
}: {
  accountId: string;
  transaction: Operation;
  currencyCode: string;
  hidden: boolean;
  date: string;
  first: boolean;
  last: boolean;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const theme = useTheme();
  const { fontScale, width } = useWindowDimensions();
  const amount = formatCardAmount(
    transaction.statementSignedMinor,
    currencyCode,
    hidden,
    locale,
    true
  );
  const stacked = width / fontScale < 360 || amount.text.length > 16;
  const kind = translate(
    transaction.type === 'transfer' &&
      transaction.destinationAccountId === accountId
      ? 'coreFinance.accounts.statement.incomingRepayment'
      : `coreFinance.type.${transaction.type}`
  );
  const status =
    transaction.status === 'reversed'
      ? translate('coreFinance.status.reversed')
      : null;
  const caption = [kind, status].filter(Boolean).join(' · ');
  const row = direction === 'rtl' ? styles.rtlRow : styles.ltrRow;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        transaction.title,
        caption,
        date,
        amount.accessibilityLabel
      ].join(', ')}
      onPress={() =>
        router.push({
          pathname: '/transactions/[id]',
          params: { id: transaction.id, origin: 'card-statement' }
        })
      }
      style={({ pressed }) => [
        styles.operation,
        row,
        first && styles.first,
        last && styles.last,
        {
          backgroundColor: pressed
            ? theme.colors.interactions.quietPressed
            : theme.colors.surfaces.card,
          borderColor: theme.colors.borders.subtle
        }
      ]}
    >
      <View style={[styles.entry, !stacked && [styles.inlineEntry, row]]}>
        <View style={!stacked && styles.operationCopy}>
          <StyledText variant="subtitle" style={leadingTextStyle(direction)}>
            {transaction.title}
          </StyledText>
          <StyledText
            variant="caption"
            style={[
              leadingTextStyle(direction),
              { color: theme.colors.content.secondary, fontSize: 14, lineHeight: 21 }
            ]}
          >
            {caption}
          </StyledText>
        </View>
        <View style={row}>
          <StyledText style={[
              styles.amount,
              {
                color: hidden || transaction.statementSignedMinor === 0
                  ? theme.colors.content.primary
                  : transaction.statementSignedMinor > 0
                    ? theme.colors.financial.income
                    : theme.colors.financial.expense
              }
            ]}
            variant="subtitle">
            {amount.text}
          </StyledText>
        </View>
      </View>
      <DesignIcon
        name="chevronEnd"
        label=""
        decorative
        direction={direction}
        size="sm"
        color={theme.colors.content.link}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  tabs: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    padding: 3,
    borderRadius: radius.card,
    gap: 3,
    alignItems: 'stretch'
  },
  tab: {
    flex: 1,
    minHeight: 48,
    paddingVertical: spacing.xs,
    paddingHorizontal: 3,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.control
  },
  body: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl
  },
  intro: { gap: spacing.xs },
  summary: {
    padding: spacing.md,
    borderRadius: radius.card,
    borderWidth: 1,
    gap: spacing.sm
  },
  metricRow: {
    justifyContent: 'space-between',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: spacing.sm
  },
  dates: { alignItems: 'center', gap: spacing.sm },
  metricLabel: { flexShrink: 1 },
  dayLabel: {
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs
  },
  ltrRow: { ...layoutDirectionStyle('ltr'), flexDirection: 'row' },
  rtlRow: { ...layoutDirectionStyle('ltr'), flexDirection: 'row-reverse' },
  operation: {
    alignItems: 'center',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
    minHeight: 76,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  first: {
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    borderTopWidth: 1
  },
  last: {
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
    borderBottomWidth: 1
  },
  entry: { flex: 1, gap: spacing.sm },
  inlineEntry: { alignItems: 'center' },
  operationCopy: { flex: 1 },
  amount: { fontVariant: ['tabular-nums'], writingDirection: 'ltr' }
});
