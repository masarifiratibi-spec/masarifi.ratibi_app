import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { SegmentedControl } from '@/design-system/components/navigation/NavigationControls';
import { leadingTextStyle } from '@/design-system/direction';
import { spacing } from '@/design-system/tokens';
import {
  emptyTransactionFilters,
  type Transaction
} from '@/domain/core-finance';
import {
  addLocalDays,
  buildFinancialPeriod,
  localDateInTimeZone
} from '@/domain/financial-period';
import { topExpenses } from '@/domain/top-expenses';
import { translate } from '@/localization/i18n';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { formatMinorAmount } from '@/utils/format-financial-value';

type Cycle = 'current' | 'previous';

export function cycleBounds(
  cycle: Cycle,
  now: number,
  timeZone: string,
  monthStartDay: number
) {
  const current = buildFinancialPeriod({
    anchorDate: localDateInTimeZone(now, timeZone),
    monthStartDay,
    preset: 'current_cycle',
    timeZone
  });
  const period =
    cycle === 'current'
      ? current
      : buildFinancialPeriod({
          anchorDate: addLocalDays(current.startDate, -1),
          monthStartDay,
          preset: 'current_cycle',
          timeZone
        });
  return { start: period.startInstant, endExclusive: period.endInstant + 1 };
}

/** Reads every spending, refund and reversal from the cycle start until now. */
async function loadCycleTransactions(start: number, now: number) {
  const items: Transaction[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await coreFinanceService.listTransactions(
      {
        ...emptyTransactionFilters,
        periodStart: start,
        periodEnd: now,
        types: [
          'expense',
          'obligation_payment',
          'recurring_payment',
          'refund',
          'reversal'
        ],
        sort: 'newest'
      },
      cursor,
      100
    );
    items.push(...page.items);
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) break;
    if (cursor) seen.add(cursor);
  } while (cursor);
  return items;
}

export function TopExpensesScreen({ now = Date.now() }: { now?: number }) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const monthStartDay = usePreferenceStore((state) => state.monthStartDay);
  const currencyCode = usePreferenceStore((state) => state.baseCurrencyCode);
  const hidden = usePreferenceStore((state) => state.hideBalances);
  const [cycle, setCycle] = useState<Cycle>('current');
  const bounds = useMemo(
    () => cycleBounds(cycle, now, timeZone, monthStartDay),
    [cycle, now, timeZone, monthStartDay]
  );
  const query = useQuery({
    queryKey: ['reports', 'top-expenses', bounds.start, currencyCode],
    queryFn: () => loadCycleTransactions(bounds.start, now)
  });
  const items = useMemo(
    () =>
      query.data ? topExpenses(query.data, { ...bounds, currencyCode }) : [],
    [query.data, bounds, currencyCode]
  );
  const text = leadingTextStyle(direction);
  const secondary = { color: theme.colors.content.secondary };
  const dateFormatter = new Intl.DateTimeFormat(
    locale === 'ar' ? 'ar-u-nu-latn' : 'en-US',
    { day: 'numeric', month: 'short', timeZone }
  );

  return (
    <View
      style={[styles.screen, { backgroundColor: theme.colors.surfaces.page }]}
    >
      <AppBar
        title={translate('reports.topExpenses.title')}
        onBack={() => router.back()}
        direction={direction}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <SegmentedControl
          options={[
            { key: 'current', label: translate('reports.topExpenses.current') },
            {
              key: 'previous',
              label: translate('reports.topExpenses.previous')
            }
          ]}
          selected={cycle}
          onSelect={(key) => setCycle(key as Cycle)}
        />
        <StyledText variant="body" style={[text, secondary, { paddingVertical: spacing.xs }]}>
          {translate('reports.topExpenses.hint')}
        </StyledText>
        {query.isFetching ? (
          <StyledText variant="body" style={text} accessibilityLiveRegion="polite" accessibilityState={{ busy: true }}>
            {translate('designSystem.state.loading')}
          </StyledText>
        ) : query.isError ? (
          <View>
            <StyledText variant="body" style={text}>
              {translate('reports.topExpenses.error')}
            </StyledText>
            <ActionButton label={translate('coreFinance.action.retry')} onPress={() => void query.refetch()} />
          </View>
        ) : null}
        {query.isSuccess && items.length === 0 ? (
          <StyledText variant="body" style={text}>
            {translate('reports.topExpenses.empty')}
          </StyledText>
        ) : null}
        {items.map(({ transaction, netMinor }, index) => (
          <Pressable
            key={transaction.id}
            accessibilityRole="button"
            testID={`top-expense-${transaction.id}`}
            onPress={() => router.push(`/transactions/${transaction.id}`)}
            style={[
              styles.row,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                direction, flexDirection: 'row'
              }
            ]}
          >
            <StyledText variant="subtitle" style={styles.rank}>
              {String(index + 1)}
            </StyledText>
            <View style={styles.rowCopy}>
              <StyledText variant="body" style={text} numberOfLines={1}>
                {transaction.merchant || transaction.title}
              </StyledText>
              <StyledText variant="body" style={[text, secondary]}>
                {dateFormatter.format(new Date(transaction.occurredAt))}
              </StyledText>
            </View>
            <StyledText variant="body" style={secondary}>
              {hidden
                ? translate('designSystem.privacy.hidden')
                : formatMinorAmount(netMinor, transaction.currencyCode, locale)}
            </StyledText>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: 6 },
  row: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md
  },
  rank: { minWidth: 24, textAlign: 'center' },
  rowCopy: { flex: 1, gap: 2 }
});
