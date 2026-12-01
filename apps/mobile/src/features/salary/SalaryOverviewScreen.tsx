import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { StyledText } from '@/components/StyledText';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import React, { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMonthlySalaryPlan } from '@/features/financial-planning/financial-planning-queries';
import { readMonthlyPlan, postMonthlyIncome } from './monthly-salary-plan';
import { invalidateCoreFinanceScopes } from '@/features/core-finance/core-finance-queries';
import { financialPlanningService } from '@/services/financial-planning-service';
import { useAppShellStore } from '@/state/app-shell';
import { AppState, PixelRatio, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Rect,
  Stop
} from 'react-native-svg';

import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { DesignIcon } from '@/design-system/icons';
import { colorTokens, elevation, spacing } from '@/design-system/tokens';
import type { Calculation } from '@/domain/financial-planning';
import { useZonedToday } from '@/features/filters/useZonedToday';
import { SalaryCycleForecastCard } from './SalaryCycleForecastCard';
import type { MoneyValue } from '@/domain/core-finance';
import { localDateInTimeZone } from '@/domain/financial-period';
import {
  PlanningScreen,
  PlanningState,
  planningReason
} from '@/features/financial-planning/PlanningScaffold';
import {
  currentLocale,
  translate,
  translateDynamic
} from '@/localization/i18n';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { useSalaryOverview, useSalaryProfile } from './salary-queries';

/* ─── Helpers ─────────────────────────────────────────────────────────── */

function formatMoney(
  calculation: Calculation<MoneyValue>,
  hideBalances: boolean,
  revealed: boolean
): string {
  if (calculation.status === 'unavailable') {
    return planningReason(calculation.reason);
  }
  if (hideBalances && !revealed) {
    return translate('planning.state.hidden');
  }
  return formatMinorAmount(
    calculation.value.minorUnits,
    calculation.value.currencyCode,
    currentLocale()
  );
}

function formatLocalDate(isoDate: string, locale: string): string {
  const date = new Date(`${isoDate}T00:00:00`);
  const tag = locale === 'ar' ? 'ar-u-nu-latn' : 'en-US-u-nu-latn';
  return new Intl.DateTimeFormat(tag, {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  }).format(date);
}

/* ─── Screen ──────────────────────────────────────────────────────────── */

export function SalaryOverviewScreen() {
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const today = useZonedToday(timeZone);
  const query = useSalaryOverview(today, timeZone);
  const { refetch: refetchSalary } = query;
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active' && localDateInTimeZone(Date.now(), timeZone) === today)
        void refetchSalary({ cancelRefetch: false });
    });
    return () => listener.remove();
  }, [refetchSalary, timeZone, today]);
  const profileQuery = useSalaryProfile(Boolean(query.data?.profileId));
  const profile = profileQuery.data;
  const owner = useAppShellStore(state => state.session?.userId ?? null);
  const client = useQueryClient();
  const monthly = profile?.frequency === 'monthly' && profile.status === 'active';
  const plan = useMonthlySalaryPlan(owner, profile, today, timeZone, query.data);
  const received = Boolean(plan.data?.received);
  const confirm = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!profile || received) return;
      const fresh = await plan.refetch({ throwOnError: true });
      if (!fresh.data || fresh.data.received || (useAppShellStore.getState().session?.userId ?? null) !== owner) return;
      if (fresh.data.ambiguous) {
        router.push('/salary/receipt/select');
        return;
      }
      const latest = await query.refetch({ throwOnError: true });
      if (latest.data?.startReceiptId !== query.data?.startReceiptId) {
        const updated = await readMonthlyPlan(profile, today, timeZone, undefined, latest.data?.startReceiptId);
        if (updated.received) return;
      }
      const existing = fresh.data.posted;
      const result = existing ? undefined : await postMonthlyIncome(profile, today, timeZone);
      const income = existing ?? result?.value;
      if ((useAppShellStore.getState().session?.userId ?? null) !== owner) return;
      if (income?.syncStatus === 'pending') throw new Error('Income pending sync');
      if (income && fresh.data.expected) {
        const linked = await financialPlanningService.getSalaryReceiptReview(income.id);
        if (!linked || linked.status === 'undone') {
          await financialPlanningService.confirmSalaryReceipt({
            salaryProfileId: profile.id, transactionId: income.id, expectedOccurrenceDate: fresh.data.expected,
            receivedDate: localDateInTimeZone(income.occurredAt, timeZone), timeZone
          }, `salary-confirm:${profile.id}:${fresh.data.expected}`);
        }
      }
      return result;
    },
    onSuccess: async result => {
      if ((useAppShellStore.getState().session?.userId ?? null) !== owner) return;
      if (result) await invalidateCoreFinanceScopes(client, result.affectedScopes);
      await Promise.all([plan.refetch(), query.refetch()]);
    },
    onError: () => { void plan.refetch(); }
  });
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const theme = useTheme();
  const storedDirection = usePreferenceStore((state) => state.direction);
  const locale = currentLocale();
  const direction = locale === 'ar' ? 'rtl' : storedDirection;
  const largeText = PixelRatio.getFontScale() >= 1.25;

  const cycle = query.data;
  const forecast = cycle?.cycleForecast;
  const useConfirmedCycle = Boolean(
    cycle?.startReceiptId && (forecast?.remainingDays ?? 0) > 0 &&
      forecast?.unavailableReason !== 'no-current-cycle'
  );
  const useMonthlyEstimate = monthly && !useConfirmedCycle && cycle?.dataState !== 'offline';
  const labelMonthlyEstimate = useMonthlyEstimate && forecast !== undefined;
  const data = useMonthlyEstimate && cycle
    ? (plan.data ? { ...cycle, ...plan.data, profileId: profile.id } : undefined)
    : cycle;
  const forecastStale = query.isError || query.isFetching || cycle?.dataState === 'offline' || cycle?.dataState === 'stale' ||
    (forecast !== undefined && localDateInTimeZone(Date.parse(forecast.calculatedAt), timeZone) !== today);
  const pending = !data && (query.isPending || (useMonthlyEstimate && plan.isPending));
  const needsSetup =
    data !== undefined && data.dataState !== 'offline' && !data.profileId;
  const offlineWithoutProfile = data?.dataState === 'offline' && !data.profileId;
  const readFailed = !pending && (!hasReadableSnapshot(query) || (useMonthlyEstimate && plan.isError && !plan.data) || (offlineWithoutProfile && query.isError));
  const retryRead = () => {
    void query.refetch({ cancelRefetch: false });
    if (monthly) void plan.refetch({ cancelRefetch: false });
  };
  const money = (calc?: Calculation<MoneyValue>) =>
    calc === undefined
      ? '—'
      : needsSetup
        ? '0'
        : formatMoney(calc, hideBalances, revealed);
  const nextSalaryDate = !data
    ? '—'
    : needsSetup
      ? '0'
      : data.projectedNextSalaryDate
        ? formatLocalDate(data.projectedNextSalaryDate, locale)
        : translate('planning.conflict.valueUnavailable');

  return (
    <PlanningScreen
      titleKey="planning.salary.title"
      backgroundColor={theme.colors.surfaces.page}
      hideHeader
    >
      {readFailed ? (
        <PlanningState state="error" onRetry={retryRead} />
      ) : offlineWithoutProfile ? (
        <StateView
          state="offline"
          title={translate('planning.salary.offlineWithoutProfile')}
          actionLabel={translate('planning.action.retry')}
          onAction={retryRead}
        />
      ) : (
        <View style={styles.screenStack} accessibilityState={{ busy: pending }}>
          {query.isError ? (
            <>
              <FinancialRefreshStatus query={query} />
              <ActionButton
                label={translate('planning.action.retry')}
                variant="secondary"
                disabled={query.isFetching}
                onPress={retryRead}
              />
            </>
          ) : null}
          {data?.dataState === 'offline' ? (
            <StyledText variant="caption" accessibilityLiveRegion="polite">
              {translate('planning.state.offlineRead')}
            </StyledText>
          ) : null}
          <SalaryCycleHeader
            direction={direction}
            income={money(data?.income)}
            incomeLabel={labelMonthlyEstimate ? translate('planning.salary.amount') : undefined}
            remaining={money(data?.remaining)}
            remainingLabel={
              useConfirmedCycle ? translate('planning.forecast.available')
                : labelMonthlyEstimate ? translate('planning.forecast.plannedAvailable') : undefined
            }
            daily={money(data?.suggestedDaily)}
            daysRemaining={
              !data
                ? '—'
                : needsSetup
                  ? '0'
                  : translateDynamic('planning.salary.daysRemaining', {
                      count: data.daysRemaining
                    })
            }
            largeText={largeText}
          />

          {data?.profileId ? (
            <SalaryCycleForecastCard
              forecast={useConfirmedCycle || forecast?.forecastMinor === null ? forecast : undefined}
              hidden={hideBalances && !revealed}
              stale={forecastStale}
              direction={direction}
              timeZone={timeZone}
            />
          ) : null}

          {needsSetup ? (
            <Text
              style={[
                styles.setupHint,
                {
                  color: theme.colors.content.secondary,
                  writingDirection: direction
                }
              ]}
            >
              {translate('planning.salary.emptySubtitle')}
            </Text>
          ) : null}

          <Text
            style={[
              styles.detailsTitle,
              {
                color: theme.colors.content.primary,
                textAlign: 'left'
              }
            ]}
          >
            {translate('planning.salary.cycleDetails')}
          </Text>

          <SalaryDetailsCard
            direction={direction}
            spent={money(data?.expenses)}
            reserved={money(data?.reservedObligations)}
            nextSalaryDate={nextSalaryDate}
          />

          {useMonthlyEstimate && plan.isError ? (
            <PlanningState state="error" onRetry={() => { void plan.refetch(); }} />
          ) : null}
          {confirm.isError && !received ? <StyledText accessibilityRole="alert">{translate('planning.state.error')}</StyledText> : null}
          <View style={[styles.salaryActions, { flexDirection: direction === 'rtl' ? 'row-reverse' : 'row' }]}>
            {data?.profileId ? (
              <ActionButton
                label={translate(received ? 'planning.salary.received' : 'planning.salary.confirmReceipt')}
                disabled={!profile || profileQuery.isError || (monthly && (received || !plan.data || plan.isError || profileQuery.isError || query.isError || data.dataState === 'offline'))}
                loading={confirm.isPending}
                onPress={() => monthly ? confirm.mutate() : router.push('/salary/receipt/select')}
                variant="secondary"
                style={styles.actionHalf}
              />
            ) : null}
            <ActionButton
              disabled={!data || confirm.isPending}
              label={translate(needsSetup ? 'planning.salary.setup' : 'planning.salary.editSettings')}
              onPress={() => router.push('/salary/profile')}
              style={[styles.primaryAction, styles.actionHalf]}
              labelStyle={styles.primaryActionLabel}
            />
          </View>
        </View>
      )}
    </PlanningScreen>
  );
}

/* ─── Redesigned overview ─────────────────────────────────────────────── */

function SalaryCycleHeader({
  direction,
  income,
  incomeLabel = translate('planning.salary.cycleSalary'),
  remaining,
  remainingLabel,
  daily,
  daysRemaining,
  largeText
}: {
  direction: 'rtl' | 'ltr';
  income: string;
  incomeLabel?: string;
  remaining: string;
  remainingLabel?: string;
  daily: string;
  daysRemaining: string;
  largeText: boolean;
}) {
  return (
    <View
      accessibilityLabel={`${translate('planning.salary.yourCycle')}, ${incomeLabel}, ${income}`}
      style={styles.hero}
    >
      <Svg height="100%" style={StyleSheet.absoluteFillObject} width="100%">
        <Defs>
          <LinearGradient id="salaryHero" x1="0" x2="1" y1="0" y2="1">
            <Stop offset="0" stopColor={colorTokens.teal[700]} />
            <Stop offset="0.48" stopColor={colorTokens.raw['00B8A6']} />
            <Stop offset="1" stopColor={colorTokens.teal[900]} />
          </LinearGradient>
        </Defs>
        <Rect fill="url(#salaryHero)" height="100%" width="100%" />
        <Circle
          cx={direction === 'rtl' ? '6%' : '94%'}
          cy="0"
          fill={colorTokens.effects.glassStrong}
          r="150"
        />
        <Circle
          cx={direction === 'rtl' ? '85%' : '15%'}
          cy="86%"
          fill={colorTokens.effects.glass}
          r="130"
        />
      </Svg>
      <View style={styles.heroContent}>
        <Text
          accessibilityRole="header"
          style={[styles.heroTitle, { textAlign: 'left' }]}
        >
          {translate('planning.salary.yourCycle')}
        </Text>
        <View style={styles.heroAmountBlock}>
          <Text style={[styles.heroLabel, { textAlign: 'left' }]}>
            {incomeLabel}
          </Text>
          <Text
            adjustsFontSizeToFit
            minimumFontScale={0.66}
            numberOfLines={1}
            style={[
              styles.heroAmount,
              largeText ? styles.heroAmountLargeText : undefined,
              { textAlign: 'left' }
            ]}
          >
            {income}
          </Text>
        </View>
        <View style={[styles.summaryStrip, { flexDirection: 'row' }]}>
          <SummaryCell
            icon="wallet"
            label={remainingLabel ?? translate('planning.salary.remainingMine')}
            value={remaining}
          />
          <SummaryCell
            dividerStart
            dividerEnd
            icon="card"
            label={translate('planning.salary.dailyInsight')}
            value={daily}
          />
          <SummaryCell
            icon="calendar"
            label={translate('planning.salary.daysUntilSalary')}
            value={daysRemaining}
          />
        </View>
      </View>
    </View>
  );
}

function SummaryCell({
  icon,
  label,
  value,
  dividerStart = false,
  dividerEnd = false
}: {
  icon: 'wallet' | 'card' | 'calendar';
  label: string;
  value: string;
  dividerStart?: boolean;
  dividerEnd?: boolean;
}) {
  return (
    <View
      accessibilityLabel={`${label}, ${value}`}
      style={[
        styles.summaryCell,
        dividerStart ? styles.summaryDividerStart : undefined,
        dividerEnd ? styles.summaryDividerEnd : undefined
      ]}
    >
      <DesignIcon name={icon} color={colorTokens.surface.white} decorative />
      <Text
        adjustsFontSizeToFit
        minimumFontScale={0.68}
        numberOfLines={1}
        style={styles.summaryValue}
      >
        {value}
      </Text>
      <Text numberOfLines={2} style={styles.summaryLabel}>
        {label}
      </Text>
    </View>
  );
}

function SalaryDetailsCard({
  direction,
  spent,
  reserved,
  nextSalaryDate
}: {
  direction: 'rtl' | 'ltr';
  spent: string;
  reserved: string;
  nextSalaryDate: string;
}) {
  return (
    <SurfaceCard
      accessibilityLabel={translate('planning.salary.cycleDetails')}
      style={styles.detailsCard}
    >
      <DetailRow
        direction={direction}
        dotColor={colorTokens.raw.EF5350}
        label={translate('planning.salary.spent')}
        value={spent}
        valueDirection="ltr"
      />
      <DetailRow
        direction={direction}
        dotColor={colorTokens.raw['42A5F5']}
        label={translate('planning.salary.reservedForObligations')}
        value={reserved}
        valueDirection="ltr"
      />
      <DetailRow
        direction={direction}
        dotColor={colorTokens.raw.A7F3D0}
        label={translate('planning.salary.nextSalaryMine')}
        last
        value={nextSalaryDate}
      />
    </SurfaceCard>
  );
}

function DetailRow({
  direction,
  label,
  value,
  dotColor,
  valueDirection,
  last = false
}: {
  direction: 'rtl' | 'ltr';
  label: string;
  value: string;
  dotColor: string;
  valueDirection?: 'ltr' | 'rtl';
  last?: boolean;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.detailRow,
        { flexDirection: 'row' },
        last ? undefined : styles.detailRowBorder
      ]}
    >
      <View style={[styles.detailLabelGroup, { flexDirection: 'row' }]}>
        <View style={[styles.detailDot, { backgroundColor: dotColor }]} />
        <Text
          numberOfLines={2}
          style={[
            styles.detailLabel,
            { color: theme.colors.content.secondary }
          ]}
        >
          {label}
        </Text>
      </View>
      <Text
        adjustsFontSizeToFit
        minimumFontScale={0.72}
        numberOfLines={1}
        style={[
          styles.detailValue,
          {
            color: theme.colors.content.primary,
            textAlign: direction === 'rtl' ? 'left' : 'right',
            writingDirection: valueDirection
          }
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

/* ─── Styles ──────────────────────────────────────────────────────────── */

const styles = StyleSheet.create({
  setupHint: {
    fontSize: 14,
    lineHeight: 22
  },
  screenStack: {
    gap: spacing.xl
  },
  hero: {
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    marginHorizontal: -spacing.lg,
    marginTop: -spacing.lg,
    minHeight: 336,
    overflow: 'hidden'
  },
  heroContent: {
    flex: 1,
    justifyContent: 'space-between',
    paddingBottom: spacing.xxl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxl
  },
  heroTitle: {
    color: colorTokens.surface.white,
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 36,
    width: '100%'
  },
  heroAmountBlock: {
    gap: spacing.sm
  },
  heroLabel: {
    color: colorTokens.teal[50],
    fontSize: 18,
    fontWeight: '500',
    lineHeight: 26,
    width: '100%'
  },
  heroAmount: {
    color: colorTokens.surface.white,
    fontSize: 46,
    fontVariant: ['tabular-nums'],
    fontWeight: '800',
    lineHeight: 54,
    width: '100%',
    writingDirection: 'ltr'
  },
  heroAmountLargeText: {
    fontSize: 38,
    lineHeight: 46
  },
  summaryStrip: {
    alignItems: 'stretch',
    backgroundColor: colorTokens.effects.glassStrong,
    borderColor: colorTokens.effects.glassBorder,
    borderRadius: 22,
    borderWidth: 1,
    minHeight: 108,
    overflow: 'hidden'
  },
  summaryCell: {
    alignItems: 'center',
    flex: 1,
    gap: spacing.xs,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md
  },
  summaryDividerStart: {
    borderStartColor: colorTokens.effects.glassBorder,
    borderStartWidth: 1
  },
  summaryDividerEnd: {
    borderEndColor: colorTokens.effects.glassBorder,
    borderEndWidth: 1
  },
  summaryValue: {
    color: colorTokens.surface.white,
    fontSize: 16,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    lineHeight: 22,
    textAlign: 'center',
    writingDirection: 'ltr'
  },
  summaryLabel: {
    color: colorTokens.teal[50],
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 17,
    textAlign: 'center'
  },
  detailsTitle: {
    fontSize: 26,
    fontWeight: '800',
    lineHeight: 34,
    marginTop: spacing.md,
    width: '100%'
  },
  detailsCard: {
    ...elevation.raised,
    borderColor: 'transparent',
    borderRadius: 18,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md
  },
  detailRow: {
    alignItems: 'center',
    gap: spacing.md,
    justifyContent: 'space-between',
    minHeight: 70
  },
  detailRowBorder: {
    borderBottomColor: colorTokens.neutral.warmBorder,
    borderBottomWidth: 1
  },
  detailLabelGroup: {
    alignItems: 'center',
    flexShrink: 1,
    gap: spacing.md
  },
  detailDot: {
    borderRadius: 5,
    height: 10,
    width: 10
  },
  detailLabel: {
    flexShrink: 1,
    fontSize: 18,
    lineHeight: 26
  },
  detailValue: {
    flexShrink: 0,
    fontSize: 19,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    lineHeight: 27,
    maxWidth: '46%'
  },
  salaryActions: { gap: spacing.sm, alignItems: 'stretch' },
  actionHalf: { flex: 1 },
  primaryAction: {
    backgroundColor: colorTokens.raw['00B8A6'],
    borderColor: colorTokens.raw['00B8A6'],
    borderRadius: 18,
    minHeight: 64
  },
  primaryActionLabel: {
    color: colorTokens.surface.white,
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 26
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
    marginBottom: spacing.xs
  }
});
