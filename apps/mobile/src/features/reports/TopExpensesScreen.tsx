import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { leadingTextStyle } from '@/design-system/direction';
import { radius, spacing } from '@/design-system/tokens';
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
  const { width, fontScale } = useWindowDimensions();
  const stackAmounts = !hidden && width / fontScale < 380;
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
        <View style={[styles.cycles, { direction, backgroundColor: theme.colors.surfaces.card }]}>
          {(['current', 'previous'] as const).map((key) => {
            const selected = cycle === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setCycle(key)}
                style={[styles.cycle, selected && { backgroundColor: theme.colors.primary }]}
              >
                <StyledText style={[styles.cycleLabel, selected && { color: theme.colors.textInverse }]}>
                  {translate(key === 'current' ? 'reports.topExpenses.current' : 'reports.topExpenses.previous')}
                </StyledText>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.intro}>
          <StyledText variant="subtitle" style={text}>
            {dateFormatter.format(bounds.start)} – {dateFormatter.format(bounds.endExclusive - 1)}
          </StyledText>
          <StyledText style={[text, secondary]}>
            {translate('reports.topExpenses.hint')}
          </StyledText>
        </View>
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
        {items.length > 0 && (
          <View style={[styles.list, { backgroundColor: theme.colors.surfaces.card }]}>
            {items.map(({ transaction, netMinor }, index) => {
              const amount = hidden
                ? translate('designSystem.privacy.hidden')
                : formatMinorAmount(netMinor, transaction.currencyCode, locale);
              return (
                <Pressable
                  key={transaction.id}
                  accessibilityRole="button"
                  testID={`top-expense-${transaction.id}`}
                  onPress={() => router.push(`/transactions/${transaction.id}`)}
                  style={({ pressed }) => [
                    styles.row,
                    { direction, borderColor: theme.colors.border },
                    index > 0 && styles.divider,
                    pressed && { backgroundColor: theme.colors.surfaces.brandSubtle }
                  ]}
                >
                  <View style={[styles.rank, { backgroundColor: theme.colors.surfaces.brandSubtle }]}>
                    <StyledText style={[styles.number, { color: theme.colors.content.primary }]}>
                      {String(index + 1)}
                    </StyledText>
                  </View>
                  <View style={[styles.detail, !stackAmounts && styles.horizontal]}>
                    <View style={[styles.copy, !stackAmounts && styles.grow]}>
                      <StyledText variant="subtitle" style={text}>
                        {transaction.merchant || transaction.title}
                      </StyledText>
                      <StyledText style={[text, secondary, styles.date]}>
                        {dateFormatter.format(transaction.occurredAt)}
                      </StyledText>
                    </View>
                    <StyledText
                      accessibilityLabel={amount}
                      variant={hidden ? 'body' : 'subtitle'}
                      style={[
                        hidden ? secondary : styles.amount,
                        stackAmounts ? text : styles.trailingAmount
                      ]}
                    >
                      {hidden ? '••••' : amount}
                    </StyledText>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xl },
  cycles: { flexDirection: 'row', padding: spacing.xs, borderRadius: radius.card },
  cycle: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.control,
    justifyContent: 'center',
    padding: spacing.sm
  },
  cycleLabel: { textAlign: 'center', fontWeight: '600' },
  intro: { gap: spacing.xs },
  list: { borderRadius: radius.card, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 72,
    padding: spacing.md
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  rank: {
    minWidth: 34,
    minHeight: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs
  },
  number: { fontVariant: ['tabular-nums'], fontWeight: '700' },
  detail: { flex: 1, gap: spacing.xs },
  horizontal: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  grow: { flexGrow: 1, flexBasis: 140 },
  copy: { gap: spacing.xs },
  date: { fontSize: 14, lineHeight: 21 },
  amount: { fontVariant: ['tabular-nums'] },
  trailingAmount: { maxWidth: '100%', fontVariant: ['tabular-nums'] }
});
