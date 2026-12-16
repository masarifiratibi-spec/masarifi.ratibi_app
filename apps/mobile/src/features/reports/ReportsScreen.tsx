import { getDateFormatter } from '@/utils/intl-formatters';
import { useScreenPerformance } from '@/features/shell/useScreenPerformance';
import { getCurrencyMinorUnitScale } from '@/domain/currencies';
import { useReportAnchorDate } from './useReportAnchorDate';
import React, { useEffect, useMemo, useState } from 'react';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial,
  offlineSnapshot
} from '@/services/read-snapshot';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions
} from 'react-native';
import { router } from 'expo-router';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  Stop
} from 'react-native-svg';

import { layoutDirectionStyle } from '@/design-system/direction';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AppIcon, IconBadge } from '@/design-system/icons';
import {
  elevation,
  minTouchTarget,
  radius,
  spacing
} from '@/design-system/tokens';
import {
  safeMinorSum,
  type Account
} from '@/domain/core-finance';
import {
  buildFinancialPeriod,
  localDateInTimeZone
} from '@/domain/financial-period';
import type { LocalDate } from '@/domain/financial-planning';
import type { FinancialReport, ReportBreakdownItem } from '@/domain/reports';
import { AccountScopeSheet } from '@/features/accounts/AccountScopeSheet';
import {
  useAccounts,
  useHomeBalanceSummary
} from '@/features/core-finance/core-finance-queries';
import { useBudgets } from '@/features/budgets/budget-queries';
import { formatMonthPeriod } from '@/utils/format-month-period';
import { DateRangeSheet } from '@/features/filters/DateRangeSheet';
import { formatDaySpan, type DatePeriod } from '@/features/filters/date-period';
import { translate, translateDynamic } from '@/localization/i18n';
import {
  useCoreFinanceViewState
} from '@/state/core-finance-view-state';
import { usePreferenceStore } from '@/state/preferences';
import { useReportsViewState } from '@/state/reports-view-state';
import { useTheme } from '@/state/theme-context';
import { formatMinorAmount } from '@/utils/format-financial-value';
import {
  type ReportTimeframe,
  useNetWorthTrend,
  useReport,
  useReportInput
} from './report-queries';
import { reportBreakdownItemLabel } from './report-labels';
import { pdfClearance, ReportPdfCaption, ReportPdfExport } from './ReportPdfExport';
import { ReportLocalStatus } from './ReportLocalStatus';

const timeframeOptions: readonly ReportTimeframe[] = [
  'week', 'month', 'quarter', 'year', 'all'
];

export function ReportsScreen({ onBack }: { onBack?: () => void } = {}) {
  const anchorDate = useReportAnchorDate();
  const theme = useTheme();
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const monthStartDay = usePreferenceStore((state) => state.monthStartDay);
  const baseCurrencyCode = usePreferenceStore(
    (state) => state.baseCurrencyCode
  );
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const selectedAccountId = useCoreFinanceViewState(
    (state) => state.selectedAccountId
  );
  const setPeriod = useReportsViewState((state) => state.setPeriod);
  const setScrollOffset = useReportsViewState((state) => state.setScrollOffset);
  // Restore on mount. While browsing, native scrolling owns the offset.
  const [initialOffset] = useState(() => ({
    x: 0,
    y: useReportsViewState.getState().scrollOffset
  }));
  const { fontScale, width } = useWindowDimensions();
  const stackMetrics = width < 350 || fontScale >= 1.6;
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [timeframe, setTimeframe] = useState<ReportTimeframe>('month');
  const accountIds = selectedAccountId ? [selectedAccountId] : [];
  const accounts = useAccounts(false);
  const selectedAccount = accounts.data?.find(
    (account: Account) => account.id === selectedAccountId
  );
  const currencyCode = selectedAccount?.currencyCode ?? baseCurrencyCode;
  const isToday = anchorDate === localDateInTimeZone(Date.now(), timeZone);
  const home = useHomeBalanceSummary(currencyCode, selectedAccountId, isToday);
  const reportInput = useReportInput(
    'monthly',
    anchorDate,
    currencyCode,
    accountIds
  );
  const reportQuery = useReport(reportInput);
  const trendQuery = useNetWorthTrend({
    accountIds,
    anchorDate,
    currencyCode,
    timeframe
  });
  const period = useMemo(
    () => monthDatePeriod(anchorDate, timeZone, monthStartDay),
    [anchorDate, timeZone, monthStartDay]
  );

  const onPerformanceLayout = useScreenPerformance(
    'reports',
    isToday ? [accounts, home, reportQuery, trendQuery] : [accounts, reportQuery, trendQuery],
    JSON.stringify(reportInput) + timeframe
  );
  const denied = [accounts, home, reportQuery, trendQuery].some((read) =>
    isAuthoritativeReadDenial(read.error)
  );
  const trend =
    !denied && hasReadableSnapshot(reportQuery) && hasReadableSnapshot(trendQuery)
      ? trendQuery.data
      : undefined;
  const savedOffline = home.isPaused || offlineSnapshot(home.data);
  const [, expireOnlineBalance] = useState(0);
  useEffect(() => {
    if (!isToday || savedOffline || !home.dataUpdatedAt) return;
    const remaining = home.dataUpdatedAt + 60_000 - Date.now();
    if (remaining <= 0 || remaining > 60_000) return;
    // Expire the online fallback even when the report request stays pending.
    const timeout = setTimeout(() => expireOnlineBalance((value) => value + 1), remaining);
    return () => clearTimeout(timeout);
  }, [home.dataUpdatedAt, isToday, savedOffline]);
  const balanceAge = Date.now() - home.dataUpdatedAt;
  const currentBalance =
    !denied && isToday && hasReadableSnapshot(home) &&
    home.data?.currencyCode === currencyCode && home.data.dataState === 'ready' &&
    (savedOffline || (balanceAge >= 0 && balanceAge < 60_000 &&
      localDateInTimeZone(home.dataUpdatedAt, timeZone) === anchorDate))
      ? home.data
      : undefined;
  const showBalanceStatus = !trend?.length && currentBalance !== undefined;
  return (
    <View
      onLayout={onPerformanceLayout}
      style={{ flex: 1, backgroundColor: theme.colors.surfaces.page }}
    >
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.colors.surfaces.page }}
        contentOffset={initialOffset}
        contentContainerStyle={styles.page}
        onMomentumScrollEnd={(event) =>
          setScrollOffset(event.nativeEvent.contentOffset.y)
        }
        onScrollEndDrag={(event) =>
          setScrollOffset(event.nativeEvent.contentOffset.y)
        }
      >
        <View style={styles.ltrCanvas}>
          <AnalyticsHeader direction={direction} onBack={onBack} />
          <FinancialRefreshStatus query={reportQuery} />
          <ReportLocalStatus report={reportQuery.data} />
          <View
            style={[
              styles.selectorRow,
              {
                direction: 'ltr',
                flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
              }
            ]}
          >
            <Selector
              direction={direction}
              label={
                selectedAccount?.name ??
                translate('coreFinance.home.allAccounts')
              }
              onPress={() => setAccountSheetOpen(true)}
            />
            <Selector
              accent
              direction={direction}
              label={
                monthStartDay === 1
                  ? formatMonthLabel(anchorDate, locale, timeZone)
                  : formatDaySpan(
                      period.periodStart,
                      period.periodEnd,
                      locale,
                      timeZone
                    )
              }
              onPress={() => setDateSheetOpen(true)}
            />
          </View>

          {!reportQuery.data && !reportQuery.isPending ? (
            <StateView
              state="error"
              title={translate('reports.state.error')}
              actionLabel={translate('reports.action.retry')}
              onAction={() => {
                void reportQuery.refetch();
                if (isToday) void home.refetch();
                void trendQuery.refetch();
              }}
            />
          ) : (
            <AnalyticsContent
              direction={direction}
              hidden={hideBalances}
              currencyCode={currencyCode}
              report={reportQuery.data}
              netWorthMinor={
                trend?.at(-1)?.minorUnits ?? currentBalance?.totalBalanceMinor ?? null
              }
              stackMetrics={stackMetrics}
              timeframe={timeframe}
              trend={trend ?? []}
              trendPending={reportQuery.isPending || trendQuery.isPending}
              trendFeedback={
                showBalanceStatus && !trendQuery.isError ? (
                  <>
                    {savedOffline ? (
                      <DirectionalText direction={direction} style={styles.cardLabel} muted>
                        {translate('reports.local.basedOn')}
                      </DirectionalText>
                    ) : <FinancialRefreshStatus query={home} />}
                    {currentBalance.isEstimated && (
                      <DirectionalText direction={direction} style={styles.cardLabel} muted>
                        {translate('reports.state.estimated')}
                      </DirectionalText>
                    )}
                  </>
                ) : trendQuery.isError && hasReadableSnapshot(trendQuery) ? (
                  <FinancialRefreshStatus query={trendQuery} />
                ) : trendQuery.isError ? (
                  <StateView
                    state="error"
                    title={translate('reports.state.error')}
                    actionLabel={translate('reports.action.retry')}
                    onAction={() => void trendQuery.refetch()}
                  />
                ) : undefined
              }
              onTimeframeChange={setTimeframe}
            />
          )}
          <SectionTitle direction={direction}>
            {translate('reports.analytics.budget')}
          </SectionTitle>
          <BudgetCard
            currency={
              selectedAccountId && !selectedAccount ? undefined : currencyCode
            }
            direction={direction}
            hidden={hideBalances}
            startDate={
              reportQuery.data?.period.startDate ??
              localDateInTimeZone(period.periodStart, timeZone)
            }
            endDate={
              reportQuery.data?.period.endDate ??
              localDateInTimeZone(period.periodEnd, timeZone)
            }
          />
          <ActionButton
            testID="reports-top-expenses"
            variant="secondary"
            label={translate('reports.topExpenses.open')}
            onPress={() => router.push('/reports/top-expenses')}
          />
          <AssistantActions
            accountName={selectedAccountId ? selectedAccount?.name : null}
            direction={direction}
            report={
              reportQuery.data ?? {
                key: `monthly:${anchorDate}:${currencyCode}:${timeZone}${selectedAccountId ? `:${selectedAccountId}` : ''}`,
                period: {
                  startDate: localDateInTimeZone(period.periodStart, timeZone),
                  endDate: localDateInTimeZone(period.periodEnd, timeZone)
                },
                currencyCode
              }
            }
            stacked={stackMetrics}
          />
        </View>

        <AccountScopeSheet
          visible={accountSheetOpen}
          onDismiss={() => setAccountSheetOpen(false)}
        />
        <DateRangeSheet
          visible={dateSheetOpen}
          period={period}
          monthlyOnly
          onApply={(next) => {
            if (next.kind !== 'month') return;
            setPeriod(
              'monthly',
              localDateInTimeZone(next.periodEnd, timeZone) as LocalDate
            );
          }}
          onDismiss={() => setDateSheetOpen(false)}
        />
      </ScrollView>
      <View
        testID="reports-export-area"
        style={[
          styles.exportArea,
          Platform.OS === 'ios' && direction === 'rtl' && styles.iosRtlExportArea
        ]}
      >
        <ReportPdfCaption />
        <ReportPdfExport
          input={reportInput}
          offline={reportQuery.data?.dataState === 'offline'}
        />
      </View>
    </View>
  );
}

function AnalyticsHeader({
  direction,
  onBack
}: {
  direction: 'ltr' | 'rtl';
  onBack?: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.header,
        {
          direction: 'ltr',
          flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
        }
      ]}
    >
      {onBack ? (
        <Pressable
          accessibilityLabel={translate('appShell.navigation.back')}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onBack}
          style={styles.headerAction}
        >
          <AppIcon
            name="back"
            direction={direction}
            label={translate('appShell.navigation.back')}
            size="md"
            color={theme.colors.content.primary}
            decorative
          />
        </Pressable>
      ) : null}
      <Text
        accessibilityRole="header"
        style={[
          styles.screenTitle,
          {
            color: theme.colors.content.primary,
            textAlign: direction === 'rtl' ? 'right' : 'left',
            writingDirection: direction
          }
        ]}
      >
        {translate('reports.analytics.title')}
      </Text>
    </View>
  );
}

function Selector({
  accent = false,
  direction,
  label,
  onPress
}: {
  accent?: boolean;
  direction: 'ltr' | 'rtl';
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={[
        styles.selector,
        {
          direction: 'ltr',
          flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
        }
      ]}
    >
      <AppIcon
        name="chevronDown"
        label={label}
        size="sm"
        color={accent ? theme.colors.content.link : theme.colors.content.muted}
        decorative
      />
      <Text
        style={[
          styles.selectorText,
          {
            color: accent
              ? theme.colors.content.link
              : theme.colors.content.primary,
            writingDirection: direction
          }
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function ReportCard({ style, ...props }: React.ComponentProps<typeof View>) {
  const theme = useTheme();
  return (
    <View
      {...props}
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surfaces.card,
          borderColor: theme.colors.borders.default
        },
        style
      ]}
    />
  );
}

function AnalyticsContent({
  currencyCode,
  direction,
  hidden,
  netWorthMinor,
  onTimeframeChange,
  report,
  stackMetrics,
  timeframe,
  trend,
  trendPending,
  trendFeedback
}: {
  currencyCode: string;
  direction: 'ltr' | 'rtl';
  hidden: boolean;
  netWorthMinor: number | null;
  onTimeframeChange: (value: ReportTimeframe) => void;
  report?: FinancialReport;
  stackMetrics: boolean;
  timeframe: ReportTimeframe;
  trend: readonly { at: number; minorUnits: number }[];
  trendPending: boolean;
  trendFeedback?: React.ReactNode;
}) {
  const currency = report?.currencyCode ?? currencyCode;
  const income = report?.summary.income.value?.minorUnits ?? null;
  const expense = report?.summary.expense.value?.minorUnits ?? null;
  const netCashFlow = report?.summary.netCashFlow.value?.minorUnits ?? null;
  const savingsRate = report?.summary.savingsRateBasisPoints.value ?? null;

  return (
    <View
      style={styles.contentStack}
      accessibilityState={{ busy: report === undefined }}
    >
      <NetWorthCard
        currency={currency}
        direction={direction}
        hidden={hidden}
        netWorthMinor={netWorthMinor}
        timeframe={timeframe}
        trend={trend}
        trendPending={trendPending}
        trendFeedback={trendFeedback}
        onTimeframeChange={onTimeframeChange}
      />

      <SectionTitle direction={direction}>
        {translate('reports.analytics.cashFlow')}
      </SectionTitle>
      <ExpenseCard
        currency={currency}
        direction={direction}
        hidden={hidden}
        pending={report === undefined}
        breakdownItems={report?.breakdowns[0]?.items ?? []}
        value={expense}
      />
      <View
        style={[
          styles.metricPair,
          stackMetrics && styles.metricPairStacked,
          {
            flexDirection: stackMetrics
              ? 'column'
              : direction === 'rtl'
                ? 'row-reverse'
                : 'row'
          }
        ]}
      >
        <SmallMetricCard
          currency={currency}
          direction={direction}
          hidden={hidden}
          label={translate('reports.metric.income')}
          tone="income"
          value={income}
        />
        <SmallMetricCard
          currency={currency}
          direction={direction}
          hidden={hidden}
          label={translate('reports.metric.netCashFlow')}
          tone={netCashFlow !== null && netCashFlow < 0 ? 'expense' : 'income'}
          value={netCashFlow}
        />
      </View>

      <SavingsRateCard
        currency={currency}
        direction={direction}
        expense={expense}
        hidden={hidden}
        income={income}
        pending={report === undefined}
        savingsRateBasisPoints={savingsRate}
      />
    </View>
  );
}

function NetWorthCard({
  currency,
  direction,
  hidden,
  netWorthMinor,
  onTimeframeChange,
  timeframe,
  trend,
  trendPending,
  trendFeedback
}: {
  currency: string;
  direction: 'ltr' | 'rtl';
  hidden: boolean;
  netWorthMinor: number | null;
  onTimeframeChange: (value: ReportTimeframe) => void;
  timeframe: ReportTimeframe;
  trend: readonly { at: number; minorUnits: number }[];
  trendPending: boolean;
  trendFeedback?: React.ReactNode;
}) {
  const theme = useTheme();
  const first = trend[0]?.minorUnits ?? netWorthMinor;
  const change =
    netWorthMinor !== null && first !== null ? netWorthMinor - first : 0;
  const changePercent =
    first !== null &&
    Math.abs(first) >= 10 ** getCurrencyMinorUnitScale(currency)
      ? Math.round((change * 10_000) / Math.abs(first)) / 100
      : null;
  return (
    <ReportCard testID="reports-net-worth" style={styles.netWorthCard}>
      <DirectionalText direction={direction} style={styles.cardLabel} muted>
        {translate('reports.analytics.netWorth')}
      </DirectionalText>
      <ReportAmount
        align={direction === 'rtl' ? 'right' : 'left'}
        currency={currency}
        hidden={hidden}
        size="hero"
        value={netWorthMinor}
      />
      {trend.length > 0 && netWorthMinor !== null ? (
        <View
          style={[
            styles.changeBadge,
            {
              alignSelf: direction === 'rtl' ? 'flex-end' : 'flex-start',
              backgroundColor:
                change < 0
                  ? theme.colors.financial.expenseSurface
                  : theme.colors.financial.incomeSurface
            }
          ]}
        >
          <Text
            style={[
              styles.changeText,
              {
                color:
                  change < 0
                    ? theme.colors.financial.expense
                    : theme.colors.financial.income
              }
            ]}
          >
            {hidden
              ? translate('designSystem.privacy.hidden')
              : `${change < 0 ? '▼' : '▲'} ${moneyInline(change, currency)} · ${changePercent === null ? '—' : `${changePercent}%`}`}
          </Text>
        </View>
      ) : null}
      {trendFeedback}
      {trend.length > 0 ? (
        <>
          <NetWorthLine trend={trend} />
          <ChartDateLabels trend={trend} />
        </>
      ) : trendPending ? (
        <>
          <View style={styles.chartPlaceholder} />
          <View style={styles.chartDatesPlaceholder} />
        </>
      ) : null}
      <View
        style={[
          styles.timeframeRow,
          {
            direction: 'ltr',
            flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
          }
        ]}
      >
        {timeframeOptions.map((value) => {
          const label = translate(`reports.timeframe.${value}`);
          const selected = timeframe === value;
          return (
            <Pressable
              key={value}
              accessibilityLabel={label}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onTimeframeChange(value)}
              style={[
                styles.timeframeButton,
                selected && {
                  backgroundColor: theme.colors.interactions.primary
                }
              ]}
            >
              <Text
                style={[
                  styles.timeframeText,
                  {
                    writingDirection: direction,
                    color: selected
                      ? theme.colors.content.inverse
                      : theme.colors.content.secondary
                  }
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </ReportCard>
  );
}

function NetWorthLine({
  trend
}: {
  trend: readonly { at: number; minorUnits: number }[];
}) {
  const theme = useTheme();
  const trendValues = trend.length
    ? trend.map((point) => point.minorUnits)
    : [0, 0];
  const min = Math.min(...trendValues);
  const max = Math.max(...trendValues);
  const range = max - min || 1;
  const chartPoints = trendValues.map((value, index) => ({
    x: 4 + (312 * index) / Math.max(trendValues.length - 1, 1),
    y: 12 + ((max - value) * 116) / range
  }));
  const linePath = chartPoints
    .map((point, index) => `${index ? 'L' : 'M'}${point.x} ${point.y}`)
    .join(' ');
  const areaPath = `${linePath} L316 140 L4 140 Z`;
  const lastPoint = chartPoints.at(-1)!;
  return (
    <Svg height={150} width="100%" viewBox="0 0 320 150">
      <Defs>
        <LinearGradient id="reportTrendFill" x1="0" y1="0" x2="0" y2="1">
          <Stop
            offset="0"
            stopColor={theme.colors.horizon.heroEnd}
            stopOpacity={0.2}
          />
          <Stop
            offset="1"
            stopColor={theme.colors.horizon.heroEnd}
            stopOpacity={0}
          />
        </LinearGradient>
      </Defs>
      <Path d={areaPath} fill="url(#reportTrendFill)" />
      <Path
        d={linePath}
        fill="none"
        stroke={theme.colors.financial.income}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={3}
      />
      <Circle
        cx={lastPoint.x}
        cy={lastPoint.y}
        fill={theme.colors.financial.income}
        r={4.5}
        stroke={theme.colors.surface}
        strokeWidth={2}
      />
    </Svg>
  );
}

function ChartDateLabels({
  trend
}: {
  trend: readonly { at: number; minorUnits: number }[];
}) {
  const theme = useTheme();
  const locale = usePreferenceStore((state) => state.locale);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const formatter = getDateFormatter(`${locale}-u-nu-latn`, {
    day: 'numeric',
    month: 'short',
    timeZone
  });
  const start = trend[0]?.at;
  const end = trend.at(-1)?.at;
  const labels = [start, end];
  return (
    <View testID="reports-trend-dates" style={styles.chartDateRow}>
      {labels.map((value, index) => (
        <Text
          key={`${value}-${index}`}
          style={[styles.chartDateText, { color: theme.colors.content.secondary }]}
        >
          {value ? formatter.format(value) : '—'}
        </Text>
      ))}
    </View>
  );
}

function ExpenseCard({
  breakdownItems,
  currency,
  direction,
  hidden,
  pending,
  value
}: {
  breakdownItems: readonly ReportBreakdownItem[];
  currency: string;
  direction: 'ltr' | 'rtl';
  hidden: boolean;
  pending: boolean;
  value: number | null;
}) {
  return (
    <ReportCard style={styles.expenseCard}>
      <DirectionalText direction={direction} style={styles.cardLabel} muted>
        {translate('reports.metric.expense')}
      </DirectionalText>
      <ReportAmount
        align={direction === 'rtl' ? 'right' : 'left'}
        currency={currency}
        hidden={hidden}
        size="large"
        value={value}
      />
      {pending ? (
        <View style={styles.miniBars} />
      ) : (
        <MiniBars breakdownItems={breakdownItems} direction={direction} />
      )}
    </ReportCard>
  );
}

function MiniBars({
  breakdownItems,
  direction
}: {
  breakdownItems: readonly ReportBreakdownItem[];
  direction: 'ltr' | 'rtl';
}) {
  const theme = useTheme();
  const bars = breakdownItems.flatMap((item) =>
    item.value.status === 'available' && item.value.value !== null
      ? [{ item, value: item.value.value.minorUnits }]
      : []
  );
  if (!bars.length)
    return (
      <DirectionalText direction={direction} muted>
        {translate('reports.state.empty')}
      </DirectionalText>
    );
  const max = Math.max(...bars.map(({ value }) => Math.abs(value)), 1);
  return (
    <View testID="reports-expense-breakdown" style={styles.miniBars}>
      {bars.map(({ item, value }) => (
        <View key={item.id} style={[styles.miniBarRow, { direction }]}>
          <DirectionalText direction={direction} style={styles.miniBarLabel}>
            {reportBreakdownItemLabel(item)}
          </DirectionalText>
          <View style={[styles.miniBarTrack, { backgroundColor: theme.colors.borders.subtle }]}>
            <View
              style={[
                styles.miniBar,
                {
                  backgroundColor: theme.colors.primary,
                  width: `${100 * Math.abs(value) / max}%`
                }
              ]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

function SmallMetricCard({
  currency,
  direction,
  hidden,
  label,
  tone,
  value
}: {
  currency: string;
  direction: 'ltr' | 'rtl';
  hidden: boolean;
  label: string;
  tone: 'income' | 'expense';
  value: number | null;
}) {
  const theme = useTheme();
  const color = theme.colors.financial[tone];
  return (
    <ReportCard style={styles.smallMetricCard}>
      <DirectionalText direction={direction} style={styles.cardLabel} muted>
        {label}
      </DirectionalText>
      <ReportAmount
        align={direction === 'rtl' ? 'right' : 'left'}
        color={color}
        currency={currency}
        hidden={hidden}
        size="large"
        value={value}
      />
      {tone === 'expense' && value !== null && value < 0 ? (
        <DirectionalText
          direction={direction}
          style={[styles.negativeLabel, { color }]}
        >
          {translate('reports.analytics.negative')}
        </DirectionalText>
      ) : null}
      <View
        style={[
          styles.metricTrack,
          { backgroundColor: theme.colors.surfaces.inset }
        ]}
      >
        <View style={[styles.metricProgress, { backgroundColor: color }]} />
      </View>
    </ReportCard>
  );
}

function SavingsRateCard({
  currency,
  direction,
  expense,
  hidden,
  income,
  pending,
  savingsRateBasisPoints
}: {
  currency: string;
  direction: 'ltr' | 'rtl';
  expense: number | null;
  hidden: boolean;
  income: number | null;
  pending: boolean;
  savingsRateBasisPoints: number | null;
}) {
  const theme = useTheme();
  const percentage =
    savingsRateBasisPoints === null
      ? null
      : Math.round(savingsRateBasisPoints / 100);
  const progress = Math.min(100, Math.abs(percentage ?? 0));
  return (
    <ReportCard style={styles.savingsCard}>
      <View
        style={[
          styles.savingsTop,
          {
            direction: 'ltr',
            flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
          }
        ]}
      >
        <View style={styles.savingsCopy}>
          <DirectionalText direction={direction} style={styles.cardLabel} muted>
            {translate('reports.analytics.savingsRate')}
          </DirectionalText>
          <View
            style={[
              styles.savingsValueRow,
              {
                direction: 'ltr',
                flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
              }
            ]}
          >
            <Text
              style={[
                styles.savingsPercent,
                { color: theme.colors.content.primary }
              ]}
            >
              {hidden
                ? '••••'
                : percentage === null
                  ? '—'
                  : `\u2066${percentage}%\u2069`}
            </Text>
            <DirectionalText
              direction={direction}
              style={styles.savingsSupport}
              muted
            >
              {translate('reports.analytics.ofIncome')}
            </DirectionalText>
          </View>
        </View>
        <AppIcon
          name="chevronEnd"
          direction={direction}
          label={translate('reports.analytics.savingsRate')}
          size="sm"
          color={theme.colors.content.muted}
          decorative
        />
      </View>
      <View
        style={[
          styles.savingsTrack,
          { backgroundColor: theme.colors.surfaces.inset }
        ]}
      >
        <View
          style={[
            styles.savingsProgress,
            {
              backgroundColor:
                (percentage ?? 0) < 0
                  ? theme.colors.financial.expense
                  : theme.colors.financial.income,
              width: `${progress}%`
            }
          ]}
        />
      </View>
      <DirectionalText direction={direction} style={styles.savingsFooter} muted>
        {hidden
          ? translate('designSystem.privacy.hidden')
          : pending
            ? '—'
            : expense === null || income === null
              ? translate('reports.state.unavailable')
              : translateDynamic('reports.analytics.spentOfIncome', {
                  expense: moneyInline(expense, currency),
                  income: moneyInline(income, currency)
                })}
      </DirectionalText>
    </ReportCard>
  );
}

export function BudgetCard({
  currency,
  direction,
  hidden,
  startDate,
  endDate
}: {
  currency?: string;
  direction: 'ltr' | 'rtl';
  hidden: boolean;
  startDate: string;
  endDate: string;
}) {
  const theme = useTheme();
  const locale = usePreferenceStore((state) => state.locale);
  const month = startDate.slice(0, 7);
  const periodKey = month === endDate.slice(0, 7) ? month : '';
  const query = useBudgets(periodKey);
  const label = translate('planning.budgets.title');
  let title = label;
  let detail = '';
  const scope =
    periodKey && currency
      ? translateDynamic('reports.analytics.budgetScope', {
          month: formatMonthPeriod(periodKey, locale),
          currency
        })
      : '';
  if (periodKey) {
    if (!currency || query.isError || (!query.isPending && !query.data)) {
      detail = translate('reports.state.unavailable');
    } else if (query.isPending) {
      detail = translate('planning.state.loading');
    } else if (query.data) {
      const budgets = query.data.filter(
        ({ budget }) =>
          budget.periodKey === periodKey && budget.status !== 'deleted'
      );
      const active = budgets.filter(
        ({ budget }) =>
          budget.currencyCode === currency && budget.status === 'active'
      );
      if (!budgets.length) {
        title = translate('reports.analytics.setBudget');
        detail = translate('reports.analytics.setBudgetHint');
      } else if (!active.length) {
        detail = translate('reports.analytics.noActiveBudget');
      } else {
        const remaining = active.reduce<number | null>(
          (sum, { progress }) =>
            sum === null || progress.remainingMinor.status !== 'available'
              ? null
              : safeMinorSum(sum, progress.remainingMinor.value),
          0
        );
        title = translate('reports.insight.budget_performance');
        detail =
          remaining === null
            ? translate('reports.state.unavailable')
            : hidden
              ? translate('designSystem.privacy.hidden')
              : formatMinorAmount(remaining, currency, locale);
      }
    }
  }
  return (
    <Pressable
      testID="reports-budget-card"
      accessibilityRole="button"
      accessibilityLabel={[title, scope, detail].filter(Boolean).join(', ')}
      onPress={() =>
        router.push(
          periodKey
            ? { pathname: '/budgets', params: { periodKey } }
            : '/budgets'
        )
      }
      style={[
        styles.card,
        styles.navigationCard,
        {
          backgroundColor: theme.colors.surfaces.card,
          borderColor: theme.colors.borders.default,
          direction: 'ltr',
          flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
        }
      ]}
    >
      <View
        style={[
          styles.addCircle,
          { backgroundColor: theme.colors.surfaces.inset }
        ]}
      >
        <AppIcon
          name="budget"
          label={label}
          size="md"
          color={theme.colors.content.link}
          decorative
        />
      </View>
      <View style={styles.navigationCopy}>
        <DirectionalText direction={direction} style={styles.navigationTitle}>
          {title}
        </DirectionalText>
        {scope ? (
          <DirectionalText
            direction={direction}
            style={styles.navigationSubtitle}
            muted
          >
            {scope}
          </DirectionalText>
        ) : null}
        {detail ? (
          <DirectionalText
            direction={direction}
            style={styles.navigationSubtitle}
            muted
          >
            {detail}
          </DirectionalText>
        ) : null}
      </View>
      <AppIcon
        name="chevronEnd"
        direction={direction}
        label={label}
        size="sm"
        color={theme.colors.borders.default}
        decorative
      />
    </Pressable>
  );
}

function AssistantActions({
  accountName,
  direction,
  report,
  stacked
}: {
  accountName: string | null | undefined;
  direction: 'ltr' | 'rtl';
  report: Pick<FinancialReport, 'key' | 'currencyCode'> & {
    period: Pick<FinancialReport['period'], 'startDate' | 'endDate'>;
  };
  stacked: boolean;
}) {
  const actions = [
    ['explain', 'reports.action.explain'],
    ['spending_increase', 'reports.action.spendingIncrease'],
    ['find_savings', 'reports.action.findSavings'],
    ['compare', 'reports.action.compare'],
    ['create_plan', 'reports.action.createPlan']
  ] as const;
  const [primaryAction, ...suggestions] = actions;
  const openAssistant = (action: (typeof actions)[number][0]) =>
    router.push({
      pathname: '/assistant',
      params: {
        action,
        reportKey: report.key,
        reportContext: JSON.stringify({
          startDate: report.period.startDate,
          endDate: report.period.endDate,
          currencyCode: report.currencyCode,
          accountName
        }),
        returnTo: '/(tabs)/reports'
      }
    });

  return (
    <ReportCard testID="reports-assistant-card" style={styles.assistantCard}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={translate('assistant.hero.title')}
        disabled={accountName === undefined}
        onPress={() => openAssistant('explain')}
        style={[
          styles.assistantHeader,
          {
            direction: 'ltr',
            flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
          }
        ]}
      >
        <IconBadge
          decorative
          icon="assistant"
          label={translate('assistant.hero.title')}
          testID="reports-assistant-icon"
        />
        <View style={styles.assistantCopy}>
          <DirectionalText
            accessibilityRole="header"
            direction={direction}
            style={styles.assistantTitle}
          >
            {translate('assistant.hero.title')}
          </DirectionalText>
          <DirectionalText
            direction={direction}
            muted
            style={styles.assistantSubtitle}
          >
            {translate('assistant.hero.subtitle')}
          </DirectionalText>
        </View>
      </Pressable>
      <ActionButton
        size="large"
        label={translate(primaryAction[1])}
        disabled={accountName === undefined}
        onPress={() => openAssistant(primaryAction[0])}
      />
      <View
        style={[
          styles.assistantGrid,
          {
            flexDirection: stacked
              ? 'column'
              : direction === 'rtl'
                ? 'row-reverse'
                : 'row'
          }
        ]}
      >
        {suggestions.map(([action, labelKey]) => (
          <ActionButton
            key={action}
            disabled={accountName === undefined}
            label={translate(labelKey)}
            variant="secondary"
            labelStyle={styles.assistantActionLabel}
            style={
              stacked ? styles.assistantActionStacked : styles.assistantAction
            }
            onPress={() => openAssistant(action)}
          />
        ))}
      </View>
    </ReportCard>
  );
}

function SectionTitle({
  children,
  direction
}: {
  children: React.ReactNode;
  direction: 'ltr' | 'rtl';
}) {
  return (
    <DirectionalText
      accessibilityRole="header"
      direction={direction}
      style={styles.sectionTitle}
    >
      {children}
    </DirectionalText>
  );
}

function DirectionalText({
  children,
  direction,
  muted = false,
  style,
  ...props
}: React.ComponentProps<typeof Text> & {
  direction: 'ltr' | 'rtl';
  muted?: boolean;
}) {
  const theme = useTheme();
  return (
    <Text
      {...props}
      style={[
        style,
        {
          color: muted
            ? theme.colors.content.muted
            : theme.colors.content.primary,
          textAlign: direction === 'rtl' ? 'right' : 'left',
          writingDirection: direction
        }
      ]}
    >
      {children}
    </Text>
  );
}

function ReportAmount({
  align,
  color,
  currency,
  hidden,
  size,
  value
}: {
  align: 'left' | 'right';
  color?: string;
  currency: string;
  hidden: boolean;
  size: 'hero' | 'large';
  value: number | null;
}) {
  const theme = useTheme();
  const amountColor = color ?? theme.colors.content.primary;
  const locale = usePreferenceStore((state) => state.locale);
  const formatted = hidden
    ? '••••'
    : value === null
      ? '—'
      : formatMinorAmount(value, currency, locale).split('\u00a0')[0];
  return (
    <View
      accessible
      accessibilityLabel={
        hidden
          ? translate('designSystem.privacy.hidden')
          : value === null
            ? translate('reports.state.unavailable')
            : formatMinorAmount(value, currency, locale)
      }
      style={[
        styles.amountRow,
        { alignSelf: align === 'right' ? 'flex-end' : 'flex-start' }
      ]}
    >
      <Text style={[styles.currencyCode, { color: amountColor }]}>
        {currency}
      </Text>
      <Text
        style={[
          size === 'hero' ? styles.heroAmount : styles.largeAmount,
          { color: amountColor }
        ]}
      >
        {formatted}
      </Text>
    </View>
  );
}

function monthDatePeriod(
  anchorDate: LocalDate,
  timeZone: string,
  monthStartDay: number
): DatePeriod {
  const boundary = buildFinancialPeriod({
    anchorDate,
    monthStartDay,
    preset: 'current_cycle',
    timeZone
  });
  return {
    kind: 'month',
    periodStart: boundary.startInstant,
    periodEnd: boundary.endInstant
  };
}

function formatMonthLabel(
  anchorDate: LocalDate,
  locale: 'ar' | 'en',
  timeZone: string
) {
  return getDateFormatter(locale, {
    month: 'long',
    timeZone,
    year: 'numeric'
  }).format(new Date(`${anchorDate}T12:00:00Z`));
}

function moneyInline(value: number, currency: string) {
  const locale = usePreferenceStore.getState().locale;
  return `\u2066${formatMinorAmount(value, currency, locale)}\u2069`;
}

const styles = StyleSheet.create({
  // Keep the floating control over its own hint area, clear of every scroll position.
  exportArea: {
    direction: 'ltr',
    minHeight: pdfClearance,
    paddingLeft: spacing.lg,
    paddingRight: pdfClearance + spacing.sm,
    paddingVertical: spacing.md,
    justifyContent: 'center'
  },
  iosRtlExportArea: { paddingLeft: pdfClearance + spacing.sm, paddingRight: spacing.lg },
  page: {
    flexGrow: 1,
    paddingBottom: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg
  },
  ltrCanvas: {
    ...layoutDirectionStyle('ltr'),
    writingDirection: 'ltr',
    gap: spacing.xl,
    width: '100%'
  },
  header: {
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 52
  },
  headerAction: {
    alignItems: 'center',
    height: minTouchTarget,
    justifyContent: 'center',
    width: minTouchTarget
  },
  screenTitle: {
    flex: 1,
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 30
  },
  selectorRow: {
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  selector: {
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
    maxWidth: '48%'
  },
  selectorText: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 24
  },
  contentStack: {
    gap: spacing.xl
  },
  card: {
    ...elevation.card,
    borderRadius: radius.card,
    borderWidth: 1
  },
  netWorthCard: {
    minHeight: 340,
    padding: spacing.xl
  },
  cardLabel: {
    fontSize: 16,
    fontWeight: '500',
    lineHeight: 23
  },
  amountRow: {
    alignItems: 'baseline',
    flexDirection: 'row',
    gap: spacing.sm,
    maxWidth: '100%'
  },
  currencyCode: {
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 28,
    writingDirection: 'ltr'
  },
  heroAmount: {
    flexShrink: 1,
    fontSize: 38,
    fontVariant: ['tabular-nums'],
    fontWeight: '900',
    letterSpacing: -1,
    lineHeight: 48,
    writingDirection: 'ltr'
  },
  largeAmount: {
    flexShrink: 1,
    fontSize: 25,
    fontVariant: ['tabular-nums'],
    fontWeight: '800',
    lineHeight: 34,
    writingDirection: 'ltr'
  },
  changeBadge: {
    borderRadius: radius.sm,
    marginTop: spacing.md,
    maxWidth: '100%',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  changeText: {
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
    writingDirection: 'ltr'
  },
  chartPlaceholder: {
    height: 150
  },
  chartDatesPlaceholder: {
    height: 22
  },
  chartDateRow: {
    direction: 'ltr',
    flexDirection: 'row',
    justifyContent: 'space-between'
  },
  chartDateText: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 22,
    writingDirection: 'ltr'
  },
  timeframeRow: {
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    justifyContent: 'space-between',
    marginTop: spacing.sm
  },
  timeframeButton: {
    alignItems: 'center',
    borderRadius: radius.md,
    justifyContent: 'center',
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.sm
  },
  timeframeText: {
    fontSize: 15,
    fontWeight: '700'
  },
  sectionTitle: {
    fontSize: 25,
    fontWeight: '800',
    lineHeight: 34,
    marginTop: spacing.md
  },
  expenseCard: {
    minHeight: 150,
    padding: spacing.xl
  },
  miniBars: { gap: spacing.sm, minHeight: 58, marginTop: spacing.lg },
  miniBarRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  miniBarLabel: { width: '42%', fontSize: 14, lineHeight: 21 },
  miniBarTrack: { flex: 1, height: 8, borderRadius: radius.sm },
  miniBar: { height: 8, borderRadius: radius.sm },
  metricPair: {
    gap: spacing.md
  },
  metricPairStacked: {
    alignItems: 'stretch'
  },
  smallMetricCard: {
    flex: 1,
    gap: spacing.md,
    minHeight: 176,
    padding: spacing.xl
  },
  negativeLabel: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20
  },
  metricTrack: {
    borderRadius: radius.pill,
    height: 9,
    justifyContent: 'center',
    marginTop: 'auto'
  },
  metricProgress: {
    alignSelf: 'flex-end',
    borderRadius: radius.pill,
    height: 9,
    width: '62%'
  },
  savingsCard: {
    gap: spacing.lg,
    minHeight: 190,
    padding: spacing.xl
  },
  savingsTop: {
    alignItems: 'flex-start',
    gap: spacing.md,
    justifyContent: 'space-between'
  },
  savingsCopy: {
    flex: 1,
    gap: spacing.sm
  },
  savingsValueRow: {
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: spacing.sm
  },
  savingsPercent: {
    fontSize: 34,
    fontVariant: ['tabular-nums'],
    fontWeight: '900',
    lineHeight: 44,
    writingDirection: 'ltr'
  },
  savingsSupport: {
    flexShrink: 1,
    fontSize: 16,
    lineHeight: 24
  },
  savingsTrack: {
    borderRadius: radius.pill,
    height: 8,
    overflow: 'hidden'
  },
  savingsProgress: {
    borderRadius: radius.pill,
    height: 8
  },
  savingsFooter: {
    fontSize: 14,
    lineHeight: 21
  },
  navigationCard: {
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 110,
    padding: spacing.xl
  },
  addCircle: {
    alignItems: 'center',
    borderRadius: radius.pill,
    height: 56,
    justifyContent: 'center',
    width: 56
  },
  navigationCopy: {
    flex: 1,
    gap: spacing.xs
  },
  navigationTitle: {
    fontSize: 19,
    fontWeight: '700',
    lineHeight: 27
  },
  navigationSubtitle: {
    fontSize: 14,
    lineHeight: 21
  },
  assistantCard: {
    gap: spacing.lg,
    padding: spacing.xl
  },
  assistantHeader: {
    alignItems: 'center',
    gap: spacing.md
  },
  assistantCopy: {
    flex: 1,
    gap: spacing.xs
  },
  assistantTitle: {
    fontSize: 19,
    fontWeight: '800',
    lineHeight: 27
  },
  assistantSubtitle: {
    fontSize: 14,
    lineHeight: 21
  },
  assistantGrid: {
    flexWrap: 'wrap',
    gap: spacing.sm
  },
  assistantAction: {
    flexBasis: '48%',
    flexGrow: 1
  },
  assistantActionLabel: {
    textAlign: 'center'
  },
  assistantActionStacked: {
    width: '100%'
  }
});
