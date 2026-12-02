import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { StyledText } from '@/components/StyledText';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMonthlySalaryPlan } from '@/features/financial-planning/financial-planning-queries';
import { readMonthlyPlan, postMonthlyIncome } from './monthly-salary-plan';
import { invalidateCoreFinanceScopes } from '@/features/core-finance/core-finance-queries';
import { financialPlanningService } from '@/services/financial-planning-service';
import { useAppShellStore } from '@/state/app-shell';
import { AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Ellipse } from 'react-native-svg';

import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { DesignIcon } from '@/design-system/icons';
import { colorTokens, spacing } from '@/design-system/tokens';
import type { Calculation } from '@/domain/financial-planning';
import { useZonedToday } from '@/features/filters/useZonedToday';
import { SalaryCycleForecastCard, type SalaryForecastStage } from './SalaryCycleForecastCard';
import { layoutDirectionStyle, leadingTextStyle } from '@/design-system/direction';
import type { MoneyValue } from '@/domain/core-finance';
import { addLocalDays, localDateInTimeZone } from '@/domain/financial-period';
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

function formatCycleDates(start: string, end: string, locale: string): string {
  const formatter = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-u-nu-latn' : 'en-US', {
    month: 'long',
    day: 'numeric'
  });
  const startDate = new Date(`${start}T00:00:00`);
  const endDate = new Date(`${end}T00:00:00`);
  return typeof formatter.formatRange === 'function'
    ? formatter.formatRange(startDate, endDate)
    : [formatter.format(startDate), formatter.format(endDate)].join(' – ');
}

function openReceipt(receiptId: string) {
  router.push({ pathname: '/salary/receipt/[receiptId]', params: { receiptId } });
}

/* ─── Screen ──────────────────────────────────────────────────────────── */

export function SalaryOverviewScreen({ details = false }: { details?: boolean } = {}) {
  const [forecastStage, setForecastStage] = useState<SalaryForecastStage>('summary');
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
      let receiptId: string | undefined;
      if (income && fresh.data.expected) {
        const linked = await financialPlanningService.getSalaryReceiptReview(income.id);
        if (!linked || linked.status === 'undone') {
          const confirmation = await financialPlanningService.confirmSalaryReceipt({
            salaryProfileId: profile.id, transactionId: income.id, expectedOccurrenceDate: fresh.data.expected,
            receivedDate: localDateInTimeZone(income.occurredAt, timeZone), timeZone
          }, `salary-confirm:${profile.id}:${fresh.data.expected}`);
          receiptId = confirmation.value.receipt.id;
        } else {
          receiptId = linked.id;
        }
      }
      return { result, receiptId };
    },
    onSuccess: async outcome => {
      if ((useAppShellStore.getState().session?.userId ?? null) !== owner) return;
      if (outcome?.result) await invalidateCoreFinanceScopes(client, outcome.result.affectedScopes);
      await Promise.all([plan.refetch(), query.refetch()]);
      if (outcome?.receiptId && (useAppShellStore.getState().session?.userId ?? null) === owner) {
        openReceipt(outcome.receiptId);
      }
    },
    onError: () => { void plan.refetch(); }
  });
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed, reveal, reset } = useSensitiveVisibility();
  const toggleHideBalances = usePreferenceStore((state) => state.toggleHideBalances);
  const theme = useTheme();
  const storedDirection = usePreferenceStore((state) => state.direction);
  const locale = currentLocale();
  const direction = locale === 'ar' ? 'rtl' : storedDirection;
  const hidden = hideBalances && !revealed;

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
    calc ? formatMoney(calc, hideBalances, revealed) : '—';
  const nextSalaryDate = !data
    ? '—'
    : data.projectedNextSalaryDate
      ? formatLocalDate(data.projectedNextSalaryDate, locale)
      : translate('planning.conflict.valueUnavailable');
  const cycleDates = data?.startDate && data.projectedNextSalaryDate && data.startDate < data.projectedNextSalaryDate
    ? formatCycleDates(data.startDate, addLocalDays(data.projectedNextSalaryDate, -1), locale)
    : undefined;
  const rail = !hidden && useConfirmedCycle && data?.remaining.status === 'available' &&
    data.income.status === 'available' && data.income.value.minorUnits > 0
    ? Math.max(0, Math.min(1, data.remaining.value.minorUnits / data.income.value.minorUnits))
    : null;
  const forecastForDisplay = useConfirmedCycle || forecast?.forecastMinor === null ? forecast : undefined;
  const showForecastStage = forecastStage !== 'summary' && !hidden &&
    forecastForDisplay?.forecastMinor != null;
  const forecastView = data?.profileId ? (
    <SalaryCycleForecastCard
      forecast={forecastForDisplay}
      hidden={hidden}
      stale={forecastStale}
      direction={direction}
      timeZone={timeZone}
      stage={forecastStage}
      onStageChange={setForecastStage}
    />
  ) : null;
  const receiptId = data?.startReceiptId;
  const receiptAction = receiptId ? (
    <SalaryLink direction={direction} label={overviewCopy[locale].receipt}
      onPress={() => openReceipt(receiptId)}
    />
  ) : null;
  const settings = (
    <SalaryLink
      direction={direction}
      label={translate('planning.salary.editSettings')}
      onPress={() => router.push('/salary/profile')}
    />
  );
  const showReceiptConfirmation = data?.profileId && (!data.startReceiptId || !useConfirmedCycle);
  const title = translate(details ? 'planning.salary.cycleDetails' : 'planning.salary.yourCycle');

  return (
    <PlanningScreen
      key={showForecastStage ? 'forecast' : 'overview'}
      titleKey={details ? 'planning.salary.cycleDetails' : 'planning.salary.title'}
      backgroundColor={theme.colors.surfaces.page}
      hideHeader
    >
      {!showForecastStage ? (
            <View style={[styles.row, styles.top, layoutDirectionStyle(direction), { borderBottomColor: theme.colors.borders.subtle }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={translate('common.back')}
                onPress={() => router.canGoBack() ? router.back() : router.replace(details ? '/salary' : '/home')}
                style={styles.topControl}
              >
                <DesignIcon name="back" direction={direction} decorative />
              </Pressable>
              <StyledText variant="subtitle">{translate(details ? 'planning.salary.cycleDetails' : 'planning.salary.title')}</StyledText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={hidden ? overviewCopy[locale].showBalances : translate('a11y.hideBalances')}
                style={styles.topControl}
                onPress={hidden ? reveal : hideBalances ? reset : toggleHideBalances}
              >
                <DesignIcon name={hidden ? 'eyeSlash' : 'eye'} decorative />
              </Pressable>
            </View>
          ) : null}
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
        <View style={[styles.screenStack, layoutDirectionStyle(direction)]} accessibilityState={{ busy: pending }}>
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
          {showForecastStage ? forecastView : needsSetup ? (
            <>
              <SalaryHeading title={overviewCopy[locale].setupHeading} direction={direction} />
              <View style={[styles.setupFigure, { backgroundColor: theme.colors.surfaces.brandSubtle }]}>
                <DesignIcon name="receipt" color={theme.colors.content.primary} size="hero" decorative />
              </View>
              <StyledText style={salaryTextStyle(direction)}>{translate('planning.salary.emptySubtitle')}</StyledText>
              <ActionButton label={translate('planning.salary.setup')} onPress={() => router.push('/salary/profile')} />
            </>
          ) : (
            <>
              <SalaryHeading
                title={forecastForDisplay?.unavailableReason === 'insufficient-history' && !details
                  ? overviewCopy[locale].started : title}
                direction={direction}
                eyebrow={details ? undefined : formatLocalDate(today, locale)}
                period={cycleDates}
              />
              {data && !useConfirmedCycle && !details ? (
                <StyledText variant="subtitle" style={salaryTextStyle(direction)}>
                  {overviewCopy[locale].awaiting}
                </StyledText>
              ) : null}
              <SalaryHero
                direction={direction}
                label={useConfirmedCycle ? translate('planning.forecast.available')
                  : labelMonthlyEstimate ? translate('planning.forecast.plannedAvailable')
                    : translate('planning.salary.remainingMine')}
                amount={money(data?.remaining)}
                rail={details ? null : rail}
                daily={details ? undefined : money(data?.suggestedDaily)}
                supporting={details ? overviewCopy[locale].availableBasis
                  : undefined}
              />
              {forecastForDisplay || !details ? forecastView : null}
              {details || !useConfirmedCycle ? (
                <SurfaceCard accessibilityLabel={translate('planning.salary.cycleDetails')} style={styles.detailsCard}>
                  <DetailRow label={translate('planning.salary.cycleSalary')} value={money(data?.income)} direction={direction} />
                  <DetailRow label={translate('planning.salary.spent')} value={money(data?.expenses)} direction={direction} />
                  <DetailRow label={translate('planning.salary.reservedForObligations')} value={money(data?.reservedObligations)} direction={direction} />
                  <DetailRow label={translate('planning.salary.nextSalaryMine')} value={nextSalaryDate} direction={direction} last />
                </SurfaceCard>
              ) : (
                <View>
                  <DetailRow label={translate('planning.salary.daysUntilSalary')} direction={direction}
                    value={translateDynamic('planning.salary.daysRemaining', { count: data?.daysRemaining ?? 0 })}
                  />
                  <DetailRow label={translate('planning.salary.nextSalaryMine')} value={nextSalaryDate} direction={direction} last />
                </View>
              )}
              {!details && !data ? <StyledText>{translate('planning.salary.cycleDetails')}</StyledText> : null}
              {!details && useConfirmedCycle ? (
                <SalaryLink direction={direction} label={overviewCopy[locale].details}
                  onPress={() => router.push('/salary/details')}
                />
              ) : null}
              {receiptAction}
              {useMonthlyEstimate && plan.isError ? (
                <PlanningState state="error" onRetry={() => { void plan.refetch(); }} />
              ) : null}
              {confirm.isError && !received ? (
                <StyledText accessibilityRole="alert">{translate('planning.state.error')}</StyledText>
              ) : null}
              {showReceiptConfirmation ? (
                <ActionButton
                  label={translate(received ? 'planning.salary.received' : 'planning.salary.confirmReceipt')}
                  disabled={!profile || profileQuery.isError || data.dataState === 'offline' ||
                    (monthly && (received || !plan.data || plan.isError || query.isError))}
                  loading={confirm.isPending}
                  onPress={() => monthly ? confirm.mutate() : router.push('/salary/receipt/select')}
                />
              ) : null}
              {data ? settings : null}
            </>
          )}
        </View>
      )}
    </PlanningScreen>
  );
}

const overviewCopy = {
  ar: {
    setupHeading: 'خلّينا نضبط راتبك',
    showBalances: 'إظهار الأرصدة',
    awaiting: 'في انتظار الراتب',
    started: 'دورتك بدأت',
    details: 'تفاصيل الدورة والحركات',
    receipt: 'عرض إيصال الراتب',
    availableBasis: 'بعد خصم المصروفات والالتزامات'
  },
  en: {
    setupHeading: 'Set up your salary',
    showBalances: 'Show balances',
    awaiting: 'Waiting for your salary',
    started: 'Your cycle has started',
    details: 'Cycle details and activity',
    receipt: 'View salary receipt',
    availableBasis: 'After expenses and reserved obligations'
  }
} as const;

function salaryTextStyle(direction: 'ltr' | 'rtl') {
  return [leadingTextStyle(direction), Platform.OS === 'android' && styles.androidLeading];
}

function SalaryHeading({ title, direction, eyebrow, period }: {
  title: string;
  direction: 'ltr' | 'rtl';
  eyebrow?: string;
  period?: string;
}) {
  const textStyle = salaryTextStyle(direction);
  return (
    <View style={styles.head}>
      {eyebrow ? <StyledText variant="caption" style={textStyle}>{eyebrow}</StyledText> : null}
      <StyledText variant="title" style={textStyle} accessibilityRole="header">{title}</StyledText>
      {period ? <StyledText variant="caption" style={textStyle}>{period}</StyledText> : null}
    </View>
  );
}

function SalaryHero({ label, amount, daily, supporting, direction, rail }: {
  label: string;
  amount: string;
  daily?: string;
  supporting?: string;
  direction: 'rtl' | 'ltr';
  rail: number | null;
}) {
  const textStyle = salaryTextStyle(direction);
  return (
    <View style={styles.hero}>
      <Svg pointerEvents="none" accessible={false} viewBox="0 0 360 170" preserveAspectRatio="xMidYMid slice"
        height="100%" width="100%" style={StyleSheet.absoluteFillObject}>
        {[37, 52, 69, 87, 106, 126, 147, 169].map(radius => (
          <Ellipse key={radius} cx={direction === 'rtl' ? 0 : 360} cy={176}
            rx={radius} ry={radius * 0.94} fill="none" stroke={colorTokens.effects.glassBorder} strokeWidth={1} />
        ))}
      </Svg>
      <StyledText style={[textStyle, styles.heroCaption]}>{label}</StyledText>
      <StyledText variant="amount" style={[textStyle, styles.heroAmount]}>{amount}</StyledText>
      {rail !== null ? (
        <View style={styles.rail} importantForAccessibility="no" accessibilityElementsHidden>
          <View style={[styles.railFill, { width: `${rail * 100}%` }]} />
        </View>
      ) : null}
      {supporting ? <StyledText variant="caption" style={[textStyle, styles.heroCaption]}>{supporting}</StyledText> : null}
      {daily ? (
        <View style={styles.daily}>
          <StyledText variant="caption" style={[textStyle, styles.heroCaption]}>{translate('planning.salary.dailyInsight')}</StyledText>
          <StyledText variant="caption" style={styles.heroValue}>{daily}</StyledText>
        </View>
      ) : null}
    </View>
  );
}

function DetailRow({ label, value, direction, last }: {
  label: string;
  value: string;
  direction: 'rtl' | 'ltr';
  last?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borders.subtle }]}>
      <StyledText style={[salaryTextStyle(direction), styles.rowLabel, { color: colors.content.secondary }]}>{label}</StyledText>
      <StyledText variant="subtitle" style={styles.rowValue}>{value}</StyledText>
    </View>
  );
}

function SalaryLink({ label, direction, onPress }: {
  label: string;
  direction: 'rtl' | 'ltr';
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={[styles.row, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borders.subtle }]}>
      <StyledText style={[salaryTextStyle(direction), styles.rowLabel]}>{label}</StyledText>
      <DesignIcon name="chevronEnd" direction={direction} color={colors.content.secondary} decorative />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screenStack: { gap: spacing.md },
  head: { gap: spacing.xs },
  top: { borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: spacing.xs },
  topControl: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' },
  setupFigure: { minHeight: 140, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  hero: { backgroundColor: colorTokens.teal[800], borderRadius: 18, gap: spacing.xs, overflow: 'hidden', padding: spacing.xl },
  heroCaption: { color: colorTokens.teal[100] },
  heroValue: { color: colorTokens.surface.white, flexShrink: 1 },
  heroAmount: { color: colorTokens.surface.white, fontSize: 43, lineHeight: 55, fontVariant: ['tabular-nums'] },
  androidLeading: { textAlign: 'left' },
  rail: { height: 6, borderRadius: 4, backgroundColor: colorTokens.effects.glassStrong, marginTop: spacing.sm, overflow: 'hidden' },
  railFill: { height: '100%', backgroundColor: colorTokens.teal[300], borderRadius: 4 },
  daily: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginTop: spacing.xs },
  detailsCard: { paddingVertical: spacing.xs },
  row: { minHeight: 48, gap: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowLabel: { flexShrink: 1 },
  rowValue: { flexShrink: 1, fontSize: 15, lineHeight: 21, fontVariant: ['tabular-nums'] }
});
