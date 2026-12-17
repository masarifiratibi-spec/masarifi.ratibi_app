import { useScreenPerformance } from '@/features/shell/useScreenPerformance';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import React, { useEffect, useMemo, useState } from 'react';
import {
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View
} from 'react-native';

import { layoutDirectionStyle } from '@/design-system/direction';
import { StateView } from '@/design-system/components/feedback/StateView';
import { ActionButton } from '@/design-system/components/ActionButton';
import { FinancialHorizonSurface } from '@/design-system/components/financial/FinancialHorizonSurface';
import { DesignIcon } from '@/design-system/icons';
import { minTouchTarget, radius, spacing } from '@/design-system/tokens';
import type {
  Account,
  Category,
  HomeSummary as HomeSummaryValue
} from '@/domain/core-finance';
import {
  useAccounts,
  useCategories,
  useHomeBalanceSummary
} from '@/features/core-finance/core-finance-queries';
import { DateRangeSheet } from '@/features/filters/DateRangeSheet';
import { useZonedToday } from '@/features/filters/useZonedToday';
import {
  formatPeriodLabel,
  currentFinancialCyclePeriod,
  type DatePeriod
} from '@/features/filters/date-period';
import { PrimaryShellHeader } from '@/features/shell/PrimaryShellHeader';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useCoreFinanceViewState } from '@/state/core-finance-view-state';
import { useTheme } from '@/state/theme-context';
import { HomeSummary } from './HomeSummary';
import type { HomeTodayActivity } from '@/services/contracts/core-finance-service';
import { useHomeTodayActivity } from './useHomeTodayActivity';
import { useHomeReadRecovery } from './useHomeReadRecovery';
import { OpenHomePeriod } from './HomePeriodHost';
import { HomeActivityScrollView } from './HomeActivityViewport';
import { useInitialHomeReadiness } from '@/features/shell/InitialHomeLoadingBoundary';

export const HomeScreen = React.memo(function HomeScreen({
  accounts,
  categories,
  summary,
  todayActivity = [],
  notice
}: {
  accounts?: Account[];
  categories?: Category[];
  summary?: HomeSummaryValue;
  todayActivity?: HomeTodayActivity[];
  notice?: React.ReactNode;
}) {
  // Memoized navigation renders must not suppress native text/layout changes.
  useWindowDimensions();
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const monthStartDay = usePreferenceStore((state) => state.monthStartDay);
  const [selectedPeriod, setPeriod] = useState<DatePeriod | null>(null);
  const today = useZonedToday(timeZone, selectedPeriod === null);
  const period = useMemo(
    () =>
      selectedPeriod ??
      currentFinancialCyclePeriod(today, { timeZone, monthStartDay }),
    [selectedPeriod, today, timeZone, monthStartDay]
  );
  const selectedAccountId = useCoreFinanceViewState(
    (state) => state.selectedAccountId
  );
  const selectedAccount =
    accounts?.find(({ id }) => id === selectedAccountId) ?? null;
  if (summary) {
    return (
      <HomeLayout period={period} onPeriodChange={setPeriod}>
        <HomeSummary
          accounts={accounts}
          categories={categories}
          notice={
            summary.dataState === 'empty' && Platform.OS !== 'ios'
              ? undefined
              : notice
          }
          selectedAccount={selectedAccount}
          summary={summary}
          todayActivity={todayActivity}
        />
      </HomeLayout>
    );
  }

  return (
    <QueriedHomeScreen
      notice={notice}
      period={period}
      onPeriodChange={setPeriod}
    />
  );
});

function QueriedHomeScreen({
  notice,
  period,
  onPeriodChange
}: {
  notice?: React.ReactNode;
  period: DatePeriod;
  onPeriodChange: (period: DatePeriod) => void;
}) {
  const selectedAccountId = useCoreFinanceViewState(
    (state) => state.selectedAccountId
  );
  const reconcileSelectedAccount = useCoreFinanceViewState(
    (state) => state.reconcileSelectedAccount
  );
  const baseCurrencyCode = usePreferenceStore(
    (state) => state.baseCurrencyCode
  );
  const query = useHomeBalanceSummary(baseCurrencyCode, selectedAccountId);
  const activity = useHomeTodayActivity(selectedAccountId);
  useHomeReadRecovery(query, activity);
  const accounts = useAccounts(true);
  const categories = useCategories();
  const onPerformanceLayout = useScreenPerformance(
    'home',
    [query, activity, accounts, categories],
    JSON.stringify([selectedAccountId, period])
  );
  const homeSummary = query.data;
  const empty = homeSummary?.dataState === 'empty';
  const initialReadsReady =
    empty ||
    [query, activity, accounts, categories].every(
      (read) => read.data !== undefined || read.isError
    );
  useInitialHomeReadiness(
    'home',
    query.isError && !homeSummary
      ? 'failed'
      : initialReadsReady
        ? 'ready'
        : 'pending'
  );
  useInitialHomeReadiness('notice', !notice || empty ? 'ready' : null);
  const activeAccountIds = useMemo(
    () =>
      ((accounts.data ?? []) as Account[])
        .filter((account) => account.status === 'active')
        .map((account) => account.id),
    [accounts.data]
  );

  useEffect(() => {
    if (accounts.data) reconcileSelectedAccount(activeAccountIds);
  }, [accounts.data, activeAccountIds, reconcileSelectedAccount]);

  const selectedAccount =
    ((accounts.data ?? []) as Account[]).find(
      ({ id }) => id === selectedAccountId
    ) ?? null;

  return (
    <HomeLayout
      period={period}
      onPeriodChange={onPeriodChange}
      onLayout={onPerformanceLayout}
    >
      {query.isError ? <FinancialRefreshStatus query={query} /> : null}
      {query.isError && homeSummary ? (
        <ActionButton
          label={translate('coreFinance.action.retry')}
          onPress={() => void query.refetch()}
          variant="quiet"
          disabled={query.isFetching}
        />
      ) : null}
      {query.isError && !homeSummary ? (
        <StateView
          state="error"
          title={translate('coreFinance.state.error')}
          actionLabel={translate('coreFinance.action.retry')}
          onAction={() => void query.refetch()}
        />
      ) : (
        <HomeSummary
          accounts={accounts.data}
          categories={categories.data}
          notice={
            homeSummary?.dataState === 'empty' && Platform.OS !== 'ios'
              ? undefined
              : notice
          }
          selectedAccount={selectedAccount}
          summary={homeSummary}
          todayActivity={activity.data}
          activityPending={activity.data === undefined && !activity.isError}
          activityStatus={
            activity.data !== undefined && activity.isError ? (
              <View>
                <FinancialRefreshStatus query={activity} />
                <ActionButton
                  label={translate('coreFinance.action.retry')}
                  onPress={() => void activity.refetch()}
                  disabled={activity.isFetching}
                  variant="quiet"
                />
              </View>
            ) : activity.data === undefined && activity.isError ? (
              <StateView
                state="error"
                title={translate('coreFinance.state.error')}
                actionLabel={translate('coreFinance.action.retry')}
                onAction={() => void activity.refetch()}
              />
            ) : undefined
          }
        />
      )}
    </HomeLayout>
  );
}

function HomeLayout({
  children,
  period,
  onPeriodChange,
  onLayout
}: {
  onLayout?: (event: import('react-native').LayoutChangeEvent) => void;
  children: React.ReactNode;
  period: DatePeriod;
  onPeriodChange: (period: DatePeriod) => void;
}) {
  const theme = useTheme();
  return (
    <HomeActivityScrollView
      style={{ backgroundColor: theme.colors.surfaces.page }}
      contentContainerStyle={styles.stack}
    >
      <FinancialHorizonSurface style={styles.horizon} onLayout={onLayout}>
        <HomeHeader period={period} onPeriodChange={onPeriodChange} />
        {children}
      </FinancialHorizonSurface>
    </HomeActivityScrollView>
  );
}

const HomeHeader = React.memo(function HomeHeader({
  period,
  onPeriodChange
}: {
  period: DatePeriod;
  onPeriodChange: (period: DatePeriod) => void;
}) {
  return (
    <View style={styles.header}>
      <PrimaryShellHeader appearance="financialHero" origin="/(tabs)/home">
        <HomePeriodControl period={period} onPeriodChange={onPeriodChange} />
      </PrimaryShellHeader>
    </View>
  );
});

const HomePeriodControl = React.memo(function HomePeriodControl({
  period,
  onPeriodChange
}: {
  period: DatePeriod;
  onPeriodChange: (period: DatePeriod) => void;
}) {
  useWindowDimensions();
  const theme = useTheme();
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const [visible, setVisible] = useState(false);
  const openPeriod = React.useContext(OpenHomePeriod);
  const [periodSheetMounted, setPeriodSheetMounted] = useState(false);
  useEffect(() => {
    if (!openPeriod || Platform.OS !== 'android') return;
    let idle: number | undefined;
    const timer = setTimeout(() => {
      idle = requestIdleCallback(() => {
        if (AppState.currentState === 'active') {
          openPeriod({ period, onApply: onPeriodChange }, true);
        }
      });
    }, 1800);
    return () => {
      clearTimeout(timer);
      if (idle !== undefined) cancelIdleCallback(idle);
    };
  }, [openPeriod, period, onPeriodChange]);
  const label = formatPeriodLabel(period, locale, timeZone);

  const pillStyle = [
    styles.periodPill,
    {
      backgroundColor: `${theme.colors.content.onFinancialHero}16`,
      borderColor: `${theme.colors.content.onFinancialHero}30`,
      flexDirection:
        direction === 'rtl' ? ('row-reverse' as const) : ('row' as const)
    }
  ];

  return (
    <>
      <Pressable
        testID="home-period-control"
        pointerEvents={openPeriod ? 'box-only' : 'auto'}
        accessibilityHint={translate('coreFinance.home.period.open')}
        accessibilityLabel={label}
        accessibilityRole="button"
        onPress={() => {
          if (openPeriod) {
            openPeriod({ period, onApply: onPeriodChange });
            return;
          }
          setPeriodSheetMounted(true);
          setVisible(true);
        }}
        style={
          openPeriod
            ? pillStyle
            : ({ pressed }) => [
                ...pillStyle,
                pressed && {
                  backgroundColor: `${theme.colors.content.onFinancialHero}28`
                }
              ]
        }
      >
        <DesignIcon
          name="chevronDown"
          label={label}
          color={theme.colors.content.onFinancialHero}
          decorative
        />
        <Text
          testID="home-period-label"
          style={[
            styles.periodLabel,
            { color: theme.colors.content.onFinancialHero }
          ]}
        >
          {label}
        </Text>
      </Pressable>
      {periodSheetMounted ? (
        <DateRangeSheet
          visible={visible}
          period={period}
          onApply={onPeriodChange}
          onDismiss={() => setVisible(false)}
        />
      ) : null}
    </>
  );
});

const styles = StyleSheet.create({
  stack: { flexGrow: 1 },
  horizon: { flexGrow: 1 },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  periodPill: {
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.pill,
    ...layoutDirectionStyle('ltr'),
    gap: spacing.sm,
    justifyContent: 'center',
    maxWidth: '100%',
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.lg
  },
  periodLabel: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22
  }
});
