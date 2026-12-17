import { useQuery } from '@tanstack/react-query';
import { budgetLedgerPeriod, readBudgetLedger } from './budget-ledger';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { useAppShellStore } from '@/state/app-shell';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { formatMonthPeriod } from '@/utils/format-month-period';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import {
  type Transaction
} from '@/domain/core-finance';
import {
  useCategories,
  readForQueryOwner
} from '@/features/core-finance/core-finance-queries';
import {
  PlanningScreen,
  PlanningState
} from '@/features/financial-planning/PlanningScaffold';
import { SectionHeading } from '@/features/notifications/PreferenceRows';
import { currentLocale, translate, translateDynamic } from '@/localization/i18n';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { usePreferenceStore } from '@/state/preferences';
import { formatDate, formatMinorAmount } from '@/utils/format-financial-value';
import { useBudgetById } from './budget-queries';
import { leaveBudgetScreen } from './budget-navigation';
import { BudgetProgressSummary, budgetProgressView } from './BudgetProgressSummary';

export function BudgetTransactionsScreen({
  budgetId = ''
}: {
  budgetId?: string;
}) {
  const theme = useTheme();
  const query = useBudgetById(budgetId);
  const categories = useCategories(true);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const owner = useAppShellStore((state) => state.session?.userId ?? null);
  const monthStartDay = usePreferenceStore(state => state.monthStartDay);
  const period = query.data ? budgetLedgerPeriod(query.data.budget, timeZone, monthStartDay) : null;
  const categoryIds = query.data?.categories.filter(item => item.status !== 'deleted').map(item => item.categoryId) ?? [];
  const transactions = useQuery({
    queryKey: ['core-finance', 'transactions', 'budget', owner, budgetId, period, categoryIds],
    enabled: Boolean(period) && hasReadableSnapshot(query),
    queryFn: ({ signal }) => readForQueryOwner(owner, () =>
      readBudgetLedger(coreFinanceService, period!, categoryIds, signal))
  });
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const direction = usePreferenceStore((state) => state.direction);
  const isRtl = direction === 'rtl';
  const text = {
    direction: 'ltr' as const,
    textAlign: isRtl ? ('right' as const) : ('left' as const),
    writingDirection: direction
  };
  const row = {
    direction: 'ltr' as const,
    flexDirection: isRtl ? ('row-reverse' as const) : ('row' as const)
  };
  const { revealed } = useSensitiveVisibility();
  const amount = (minor: number, currency = query.data?.budget.currencyCode ?? 'SAR') =>
    hideBalances && !revealed
      ? translate('planning.state.hidden')
      : formatMinorAmount(
          minor,
          currency,
          currentLocale()
        );
  // Isolated so "SAR" keeps its side inside Arabic text.
  const isolated = (minor: number) => `⁦${amount(minor)}⁩`;
  const locale = currentLocale();
  const categoryNames = React.useMemo(() => new Map(categories.data?.map(category =>
    [category.id, locale === 'ar' ? category.labelAr : category.labelEn]
  )), [categories.data, locale]);

  return (
    <PlanningScreen backgroundColor={theme.colors.surfaces.page} titleKey="planning.budgets.transactions" onBack={leaveBudgetScreen}>
      <FinancialRefreshStatus
        query={{
          dataUpdatedAt: Math.min(
            query.dataUpdatedAt,
            transactions.dataUpdatedAt,
            categories.dataUpdatedAt
          ),
          isFetching:
            query.isFetching ||
            transactions.isFetching ||
            categories.isFetching,
          isError: query.isError || transactions.isError || categories.isError
        }}
      />
      {!budgetId ? (
        <PlanningState state="empty" />
      ) : query.isLoading || transactions.isLoading || categories.isLoading ? (
        <PlanningState state="loading" />
      ) : (query.isError && !hasReadableSnapshot(query)) ||
        (transactions.isError && !hasReadableSnapshot(transactions)) ||
        (categories.isError && !hasReadableSnapshot(categories)) ||
        !query.data ? (
        <PlanningState
          state="error"
          onRetry={() => {
            void query.refetch();
            void transactions.refetch();
            void categories.refetch();
          }}
        />
      ) : (
        <>
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surfaces.card,
                borderColor: theme.colors.borders.default
              }
            ]}
          >
            <StyledText variant="subtitle" style={text}>{query.data.budget.name}</StyledText>
            <StyledText variant="body" style={[text, { color: theme.colors.content.secondary }]}>
              {query.data.budget.periodStart && query.data.budget.periodEnd && period
                ? [
                    formatDate(period.periodStart, locale, timeZone),
                    formatDate(period.periodEnd, locale, timeZone)
                  ].join(' – ')
                : formatMonthPeriod(query.data.budget.periodKey, locale)}
            </StyledText>
            <BudgetProgressSummary
              view={budgetProgressView(query.data, isolated, hideBalances && !revealed)}
              muted={query.data.budget.status !== 'active'}
            />
          </View>
          <SectionHeading
            title={translateDynamic('planning.budget.transactionsCount', {
              count: String(transactions.data?.length ?? 0)
            })}
          />
          {!transactions.data?.length ? (
            <PlanningState state="empty" />
          ) : (
            <View
              style={[
                styles.list,
                {
                  backgroundColor: theme.colors.surfaces.card,
                  borderColor: theme.colors.borders.default
                }
              ]}
            >
              {transactions.data.map((transaction: Transaction, index: number) => (
                <View
                  key={transaction.id}
                  accessible
                  style={[
                    styles.item,
                    row,
                    index > 0
                      ? {
                          borderTopColor: theme.colors.borders.default,
                          borderTopWidth: StyleSheet.hairlineWidth * 2
                        }
                      : null
                  ]}
                >
                  <View style={styles.flex}>
                    <StyledText
                      numberOfLines={2}
                      style={[styles.title, text, { color: theme.colors.content.primary }]}
                    >
                      {transaction.title}
                    </StyledText>
                    <StyledText
                      variant="body"
                      numberOfLines={2}
                      style={[text, { color: theme.colors.content.secondary }]}
                    >
                      {categoryNames.get(transaction.categoryId ?? '') ??
                        translate('coreFinance.ledger.uncategorized')}
                      {' · '}{formatDate(transaction.occurredAt, currentLocale(), timeZone)}
                    </StyledText>
                  </View>
                  <StyledText style={[styles.title, { color: theme.colors.content.primary }]}>
                    {`⁦${amount(transaction.type === 'refund' ? -transaction.amountMinor : transaction.amountMinor, transaction.currencyCode)}⁩`}
                  </StyledText>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </PlanningScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 14
  },
  list: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 16 },
  item: { alignItems: 'center', flexWrap: 'wrap', columnGap: 12, rowGap: 4, minHeight: 64, paddingVertical: 10 },
  flex: { flexGrow: 1, flexBasis: 150, gap: 4 },
  title: { fontSize: 15, fontWeight: '600', lineHeight: 22 }
});
