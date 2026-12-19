import { useOverviewBack } from '@/features/shell/useOverviewBack';
import { useNotificationAmountPrivacy } from '@/features/security/use-notification-amount-privacy';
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
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { StatusBadge } from '@/design-system/components/StatusBadge';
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
import { getDateFormatter } from '@/utils/intl-formatters';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { useSalaryOverview, useSalaryProfile } from './salary-queries';
import { dayCount, inlineAmount } from './salary-text';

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
  const date = new Date(`${isoDate}T00:00:00Z`);
  const tag = locale === 'ar' ? 'ar-u-nu-latn' : 'en-US-u-nu-latn';
  return getDateFormatter(tag, {
    year: 'numeric',
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric'
  }).format(date);
}

function formatCycleDates(start: string, end: string, locale: string): string {
  const formatter = getDateFormatter(locale === 'ar' ? 'ar-u-nu-latn' : 'en-US', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric'
  });
  const startDate = new Date(`${start}T00:00:00Z`);
  const endDate = new Date(`${end}T00:00:00Z`);
  return typeof formatter.formatRange === 'function'
    ? formatter.formatRange(startDate, endDate)
    : [formatter.format(startDate), formatter.format(endDate)].join(' – ');
}

function openReceipt(receiptId: string) {
  router.push({ pathname: '/salary/receipt/[receiptId]', params: { receiptId } });
}

/* ─── Screen ──────────────────────────────────────────────────────────── */

export function SalaryOverviewScreen({ details = false }: { details?: boolean } = {}) {
  const back = useOverviewBack(() => router.replace(details ? '/salary' : '/home'));
  return <SalaryOverviewContent back={back} details={details} />;
}

const SalaryOverviewContent = React.memo(function SalaryOverviewContent({ back, details }: { back: () => void; details: boolean }) {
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
        if (updated.ambiguous || updated.posted?.id !== fresh.data.posted?.id) {
          router.push('/salary/receipt/select');
          return;
        }
      }
      const existing = fresh.data.posted;
      if ((useAppShellStore.getState().session?.userId ?? null) !== owner) return;
      if (existing && existing.amountMinor !== profile.expectedAmountMinor) {
        openReceipt(existing.id);
        return;
      }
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
          }, linked?.status === 'undone'
            ? `salary-relink:${linked.id}:${linked.version}`
            : `salary-confirm:${profile.id}:${fresh.data.expected}`);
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
  const privacy = useNotificationAmountPrivacy();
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
  const forecastStale = query.isError || cycle?.dataState === 'offline' || cycle?.dataState === 'stale' ||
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
  const minorMoney = (minor: number, currencyCode: string) =>
    hidden ? translate('planning.state.hidden') : formatMinorAmount(minor, currencyCode, locale);
  const nextSalaryDate = !data
    ? '—'
    : data.projectedNextSalaryDate
      ? formatLocalDate(data.projectedNextSalaryDate, locale)
      : translate('planning.conflict.valueUnavailable');
  const cycleDates = data?.startDate && data.projectedNextSalaryDate && data.startDate < data.projectedNextSalaryDate
    ? formatCycleDates(data.startDate, addLocalDays(data.projectedNextSalaryDate, -1), locale)
    : undefined;
  const cycleLength = data?.startDate && data.projectedNextSalaryDate
    ? daysBetween(data.startDate, data.projectedNextSalaryDate)
    : null;
  const cycleDay = cycleLength && data
    ? Math.min(cycleLength, Math.max(1, cycleLength - data.daysRemaining + 1))
    : null;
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
  // T47: check a purchase against this cycle without recording it.
  const canAfford = useConfirmedCycle ? (
    <ActionButton
      variant="secondary"
      testID="salary-can-afford"
      style={{ borderColor: theme.colors.primary, backgroundColor: theme.colors.surfaces.brandSubtle }}
      label={translate('planning.canAfford.open')}
      onPress={() => router.push('/salary/can-afford')}
    />
  ) : null;
  const finalWeek = useConfirmedCycle && !forecastStale && forecast?.finalWeekPayments && data ? (
    <SurfaceCard style={styles.finalWeekCard}>
      <View style={[styles.finalWeekHead, layoutDirectionStyle(direction)]}>
        <StyledText variant="subtitle" accessibilityRole="header" style={[salaryTextStyle(direction), styles.shrink]}>
          {translate('planning.salary.finalWeek')}
        </StyledText>
        <StatusBadge status="warning" label={translateDynamic('planning.salary.finalWeekDaysLeft', { days: dayCount(data.daysRemaining) })} />
      </View>
      <View style={[styles.todayTiles, layoutDirectionStyle(direction)]}>
        <FinalWeekTile direction={direction} label={translate('planning.salary.finalWeekSpent')}
          value={forecast.todaySpendingMinor === null ? '—' : minorMoney(forecast.todaySpendingMinor, forecast.currencyCode)} />
        <FinalWeekTile direction={direction} label={translate('planning.salary.finalWeekLimit')}
          value={forecast.openingThresholdMinor === null ? translate('planning.conflict.valueUnavailable') : minorMoney(forecast.openingThresholdMinor, forecast.currencyCode)} />
      </View>
      <View style={[styles.finalWeekLine, layoutDirectionStyle(direction)]}>
        <StyledText style={[salaryTextStyle(direction), styles.shrink, { color: theme.colors.content.secondary }]}>{translate('planning.forecast.available')}</StyledText>
        <StyledText variant="subtitle" style={styles.rowValue}>{money(data.remaining)}</StyledText>
      </View>
      <View style={[styles.finalWeekDivider, { backgroundColor: theme.colors.borders.subtle }]} />
      {forecast.finalWeekPayments.length === 0 ? (
        <StyledText style={[salaryTextStyle(direction), { color: theme.colors.content.secondary }]}>{translate('planning.salary.finalWeekEmpty')}</StyledText>
      ) : (
        <View>
          <StyledText variant="subtitle" accessibilityRole="header" style={[salaryTextStyle(direction), styles.sectionTitle]}>
            {translate('planning.salary.finalWeekPayments')}
          </StyledText>
          {forecast.finalWeekPayments.map((payment, index) => {
            const due = formatLocalDate(payment.dueDay, locale);
            const remaining = Number.isSafeInteger(Number(payment.remainingMinor)) ? minorMoney(Number(payment.remainingMinor), forecast.currencyCode) : '—';
            return (
              <Pressable
                key={payment.scheduleItemId}
                accessibilityRole="button"
                accessibilityLabel={`${payment.name}, ${due}, ${remaining}`}
                onPress={() => router.push(`/obligations/${payment.obligationId}`)}
                style={({ pressed }) => [
                  styles.row, styles.paymentRow, layoutDirectionStyle(direction),
                  index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.borders.subtle },
                  pressed && { backgroundColor: theme.colors.surfaces.inset }
                ]}
              >
                <View style={[styles.linkIcon, { backgroundColor: theme.colors.surfaces.brandSubtle }]}>
                  <DesignIcon name="obligation" color={theme.colors.primary} size="sm" decorative />
                </View>
                <View style={styles.rowLabel}>
                  <StyledText style={[salaryTextStyle(direction), styles.linkTitle]}>{payment.name}</StyledText>
                  <StyledText variant="caption" style={[salaryTextStyle(direction), { color: theme.colors.content.secondary }]}>{due}</StyledText>
                </View>
                <StyledText variant="subtitle" style={styles.rowValue}>{remaining}</StyledText>
                <DesignIcon name="chevronEnd" direction={direction} color={theme.colors.content.secondary} decorative />
              </Pressable>
            );
          })}
        </View>
      )}
    </SurfaceCard>
  ) : null;
  const today_ = useConfirmedCycle && forecast && forecast.openingThresholdMinor !== null &&
    forecast.todaySpendingMinor !== null && !forecastStale
    ? {
        spent: forecast.todaySpendingMinor,
        limit: forecast.openingThresholdMinor,
        currencyCode: forecast.currencyCode
      }
    : null;
  const receiptId = data?.startReceiptId;
  const settingsRow = (
    <SalaryLink
      direction={direction}
      icon="settings"
      label={translate('planning.salary.editSettings')}
      subtitle={translate('planning.salary.settingsSubtitle')}
      onPress={() => router.push('/salary/profile')}
    />
  );
  const showReceiptConfirmation = data?.profileId && (!data.startReceiptId || !useConfirmedCycle);
  const title = translate(details ? 'planning.salary.cycleDetails' : 'planning.salary.yourCycle');
  const strip = useConfirmedCycle && data ? (
    <CycleStrip
      direction={direction}
      dayLabel={details
        ? (cycleDates ?? '—')
        : cycleDay && cycleLength
          ? translateDynamic('planning.salary.dayOfCycle', { day: cycleDay, total: cycleLength })
          : (cycleDates ?? '—')}
      nextLabel={translateDynamic('planning.salary.nextSalaryIn', {
        date: data.projectedNextSalaryDate ? formatShortDate(data.projectedNextSalaryDate, locale) : nextSalaryDate,
        days: dayCount(data.daysRemaining)
      })}
      progress={cycleDay && cycleLength ? (cycleDay - 1) / cycleLength : null}
    />
  ) : null;

  return (
    <PlanningScreen
      readOnlyOverview
      key={showForecastStage ? 'forecast' : 'overview'}
      titleKey={details ? 'planning.salary.cycleDetails' : 'planning.salary.title'}
      backgroundColor={theme.colors.surfaces.page}
      hideHeader
    >
      {!showForecastStage ? (
            <View style={[styles.row, styles.top, layoutDirectionStyle(direction)]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={translate('common.back')}
                pointerEvents={Platform.OS === 'android' ? 'box-only' : 'auto'}
                hitSlop={8}
                onPress={back}
                style={styles.topControl}
              >
                <DesignIcon name="back" direction={direction} decorative />
              </Pressable>
              <StyledText variant="subtitle">{translate(details ? 'planning.salary.cycleDetails' : 'planning.salary.title')}</StyledText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={hidden ? overviewCopy[locale].showBalances : translate('a11y.hideBalances')}
                style={styles.topControl}
                onPress={hidden ? reveal : hideBalances ? reset : () => privacy.setBalancesHidden(true)}
              >
                <DesignIcon name={hidden ? 'eyeSlash' : 'eye'} decorative />
              </Pressable>
            </View>
          ) : null}
      {privacy.mutation.isError ? (
        <>
          <StyledText accessibilityRole="alert">{translate('notifications.privacy.syncError')}</StyledText>
          <ActionButton variant="quiet" label={translate('planning.action.retry')} onPress={() => privacy.setBalancesHidden(true)} />
        </>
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
            <View style={[styles.banner, { backgroundColor: theme.colors.iconBadges.warning.background }]}>
              <DesignIcon name="warning" size="xs" color={theme.colors.status.warning} decorative />
              <StyledText variant="caption" accessibilityLiveRegion="polite" style={[salaryTextStyle(direction), styles.shrink, { color: theme.colors.status.warning }]}>
                {translate('planning.state.offlineRead')}
              </StyledText>
            </View>
          ) : null}
          {showForecastStage ? forecastView : needsSetup ? (
            <>
              <SalaryHeading title={overviewCopy[locale].setupHeading} direction={direction} />
              <StyledText style={salaryTextStyle(direction)}>{translate('planning.salary.emptySubtitle')}</StyledText>
              <SetupPreview direction={direction} />
              <ActionButton size="large" label={translate('planning.salary.setup')} onPress={() => router.push('/salary/profile')} />
            </>
          ) : useConfirmedCycle && data && details ? (
            <>
              {strip}
              <StyledText variant="subtitle" accessibilityRole="header" style={[salaryTextStyle(direction), styles.sectionTitle]}>
                {translate('planning.salary.availableSource')}
              </StyledText>
              <SurfaceCard accessibilityLabel={translate('planning.salary.cycleDetails')} style={styles.groupCard}>
                <DetailRow label={translate('planning.salary.cycleSalary')} value={money(data.income)} direction={direction} />
                <DetailRow label={`− ${translate('planning.salary.spent')}`} value={money(data.expenses)} direction={direction} />
                <DetailRow label={`− ${translate('planning.salary.reservedForObligations')}`} note={translate('planning.salary.reservedNote')} value={money(data.reservedObligations)} direction={direction} />
                <DetailRow label={`= ${translate('planning.forecast.available')}`} value={money(data.remaining)} direction={direction} strong last />
              </SurfaceCard>
              <StyledText variant="subtitle" accessibilityRole="header" style={[salaryTextStyle(direction), styles.sectionTitle]}>
                {translate('planning.salary.todayLabel')}
              </StyledText>
              <SurfaceCard style={styles.groupCard}>
                {today_ ? (
                  <>
                    <DetailRow label={translate('planning.forecast.openingThreshold')} note={translate('planning.salary.todayHelp')} value={minorMoney(today_.limit, today_.currencyCode)} direction={direction} />
                    <DetailRow label={translate('planning.salary.spentToday')} value={minorMoney(today_.spent, today_.currencyCode)} direction={direction} />
                  </>
                ) : null}
                <DetailRow label={translate('planning.salary.suggestedFromNow')} note={translate('planning.salary.suggestedFromNowNote')} value={money(data.suggestedDaily)} direction={direction} last />
              </SurfaceCard>
              <View style={[styles.links, { backgroundColor: theme.colors.surfaces.card, borderColor: theme.colors.borders.subtle }]}>
                {receiptId ? (
                  <SalaryLink
                    direction={direction}
                    icon="receipt"
                    label={overviewCopy[locale].receipt}
                    subtitle={money(data.income)}
                    onPress={() => openReceipt(receiptId)}
                  />
                ) : null}
                {settingsRow}
              </View>
            </>
          ) : useConfirmedCycle && data ? (
            <>
              {strip}
              <ConfirmedHero
                direction={direction}
                amount={money(data.remaining)}
                today={today_ ? {
                  spent: inlineAmount(minorMoney(today_.spent, today_.currencyCode)),
                  limit: inlineAmount(minorMoney(today_.limit, today_.currencyCode)),
                  fraction: hidden || today_.limit <= 0 ? 0 : Math.min(1, today_.spent / today_.limit),
                  over: !hidden && today_.spent > today_.limit
                    ? inlineAmount(formatMinorAmount(today_.spent - today_.limit, today_.currencyCode, locale))
                    : null,
                  hidden
                } : null}
                daily={money(data.suggestedDaily)}
              />
              {finalWeek}
              {forecastView}
              {canAfford}
              <View style={[styles.links, { backgroundColor: theme.colors.surfaces.card, borderColor: theme.colors.borders.subtle }]}>
                <SalaryLink
                  direction={direction}
                  icon="receipt"
                  label={translate('planning.salary.cycleDetails')}
                  subtitle={translate('planning.salary.cycleDetailsSubtitle')}
                  onPress={() => router.push('/salary/details')}
                />
                {settingsRow}
              </View>
            </>
          ) : (
            <>
              <SalaryHeading
                title={title}
                direction={direction}
                eyebrow={details ? undefined : formatLocalDate(today, locale)}
                period={cycleDates}
              />
              {data && !details ? (
                <StyledText variant="subtitle" style={salaryTextStyle(direction)}>
                  {overviewCopy[locale].awaiting}
                </StyledText>
              ) : null}
              <SalaryHero
                direction={direction}
                label={labelMonthlyEstimate ? translate('planning.forecast.plannedAvailable')
                  : translate('planning.salary.remainingMine')}
                amount={money(data?.remaining)}
                rail={details ? null : rail}
                daily={details ? undefined : money(data?.suggestedDaily)}
              />
              {finalWeek}
              {forecastView}
              {canAfford}
              <SurfaceCard accessibilityLabel={translate('planning.salary.cycleDetails')} style={styles.groupCard}>
                <DetailRow label={translate('planning.salary.cycleSalary')} value={money(data?.income)} direction={direction} />
                <DetailRow label={translate('planning.salary.spent')} value={money(data?.expenses)} direction={direction} />
                <DetailRow label={translate('planning.salary.reservedForObligations')} value={money(data?.reservedObligations)} direction={direction} />
                <DetailRow label={translate('planning.salary.nextSalaryMine')} value={nextSalaryDate} direction={direction} last />
              </SurfaceCard>
              {!details && !data ? <StyledText>{translate('planning.salary.cycleDetails')}</StyledText> : null}
              {useMonthlyEstimate && plan.isError ? (
                <PlanningState state="error" onRetry={() => { void plan.refetch(); }} />
              ) : null}
              {confirm.isError && !received ? (
                <StyledText accessibilityRole="alert">{translate('planning.state.error')}</StyledText>
              ) : null}
              {showReceiptConfirmation ? (
                <ActionButton
                  size="large"
                  label={translate(received ? 'planning.salary.received' : 'planning.salary.confirmReceipt')}
                  disabled={!profile || profileQuery.isError || data.dataState === 'offline' ||
                    (monthly && (received || !plan.data || plan.isError || query.isError))}
                  loading={confirm.isPending}
                  onPress={() => monthly ? confirm.mutate() : router.push('/salary/receipt/select')}
                />
              ) : null}
              {data ? (
                <View style={[styles.links, { backgroundColor: theme.colors.surfaces.card, borderColor: theme.colors.borders.subtle }]}>
                  {receiptId && details ? (
                    <SalaryLink
                      direction={direction}
                      icon="receipt"
                      label={overviewCopy[locale].receipt}
                      onPress={() => openReceipt(receiptId)}
                    />
                  ) : null}
                  {settingsRow}
                </View>
              ) : null}
            </>
          )}
        </View>
      )}
    </PlanningScreen>
  );
});

const overviewCopy = {
  ar: {
    setupHeading: 'خطّط من راتب إلى راتب',
    showBalances: 'إظهار الأرصدة',
    awaiting: 'بانتظار الراتب',
    receipt: 'إيداع الراتب',
    availableBasis: 'بعد المصروفات والالتزامات المحجوزة'
  },
  en: {
    setupHeading: 'Plan from payday to payday',
    showBalances: 'Show balances',
    awaiting: 'Waiting for your salary',
    receipt: 'Salary deposit',
    availableBasis: 'After expenses and reserved bills'
  }
} as const;

function daysBetween(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
}

function formatShortDate(isoDate: string, locale: string): string {
  return getDateFormatter(locale === 'ar' ? 'ar-u-nu-latn' : 'en-US-u-nu-latn', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric'
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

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

function CycleStrip({ direction, dayLabel, nextLabel, progress, start, end }: {
  direction: 'ltr' | 'rtl';
  dayLabel: string;
  nextLabel: string;
  progress: number | null;
  start?: string;
  end?: string;
}) {
  const { colors } = useTheme();
  const textStyle = salaryTextStyle(direction);
  return (
    <View style={styles.strip} accessibilityLabel={`${dayLabel}. ${nextLabel}`} accessible>
      <View style={[styles.stripRow, layoutDirectionStyle(direction)]}>
        <StyledText variant="subtitle" style={textStyle}>{dayLabel}</StyledText>
        <StyledText variant="caption" style={[textStyle, { color: colors.content.secondary }]}>{nextLabel}</StyledText>
      </View>
      {progress !== null ? (
        <View style={[styles.stripTrack, layoutDirectionStyle(direction), { backgroundColor: colors.borders.default }]}>
          <View style={[styles.stripFill, { width: `${Math.round(progress * 100)}%`, backgroundColor: colors.primary }]} />
        </View>
      ) : null}
      {start && end ? (
        <View style={[styles.stripRow, layoutDirectionStyle(direction)]}>
          <StyledText variant="caption" style={{ color: colors.content.muted }}>{start}</StyledText>
          <StyledText variant="caption" style={{ color: colors.content.muted }}>{end}</StyledText>
        </View>
      ) : null}
    </View>
  );
}

function HeroArcs({ direction }: { direction: 'ltr' | 'rtl' }) {
  const { colors } = useTheme();
  const dark = colors.surfaces.financialHero === colorTokens.teal['950'];
  const stops = dark
    ? [colorTokens.teal['950'], colorTokens.teal['900'], colorTokens.teal['800']]
    : [colorTokens.teal['900'], colorTokens.teal['700'], colorTokens.teal['600']];
  const cx = direction === 'rtl' ? 50 : 310;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="salaryHeroGradient" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={stops[0]} />
            <Stop offset="0.62" stopColor={stops[1]} />
            <Stop offset="1" stopColor={stops[2]} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#salaryHeroGradient)" />
      </Svg>
      <Svg width="100%" height="100%" viewBox="0 0 360 220" preserveAspectRatio="xMidYMid slice" style={StyleSheet.absoluteFill}>
        {[40, 62, 86, 112, 140, 170].map((radius, index) => (
          <Circle key={radius} cx={cx} cy={20} r={radius} fill="none"
            stroke={colorTokens.surface.white} strokeOpacity={0.09 - index * 0.012} strokeWidth={1} />
        ))}
      </Svg>
    </View>
  );
}

function ActualTag({ label }: { label: string }) {
  return (
    <View style={styles.actualTag}>
      <View style={styles.actualDot} />
      <StyledText variant="caption" style={styles.actualTagText}>{label}</StyledText>
    </View>
  );
}

/** Large amount with a smaller currency code, as in the design. */
function HeroAmount({ text, direction }: { text: string; direction: 'ltr' | 'rtl' }) {
  const match = /^(.*\d)\s+([A-Z]{3})$/u.exec(text);
  return (
    <StyledText variant="amount" style={[salaryTextStyle(direction), styles.heroAmount]}>
      {match ? match[1] : text}
      {match ? <StyledText style={styles.heroCurrency}>{` ${match[2]}`}</StyledText> : null}
    </StyledText>
  );
}

function FinalWeekTile({ label, value, direction }: {
  label: string;
  value: string;
  direction: 'ltr' | 'rtl';
}) {
  const { colors } = useTheme();
  const textStyle = salaryTextStyle(direction);
  return (
    <View style={[styles.todayTile, { backgroundColor: colors.surfaces.inset }]}>
      <StyledText variant="caption" style={[textStyle, { color: colors.content.secondary }]}>{label}</StyledText>
      <StyledText variant="subtitle" style={[textStyle, styles.finalWeekValue]}>{value}</StyledText>
    </View>
  );
}

// The hero states the privacy setting once. Keep the spoken label on each
// repeated value while giving long Arabic row labels room to wrap.
function compactValue(value: string) {
  return value === translate('planning.state.hidden') ? '••••' : value;
}

function TodayTile({ label, value, valueColor, direction }: {
  label: string;
  value: string;
  valueColor?: string;
  direction: 'ltr' | 'rtl';
}) {
  const textStyle = salaryTextStyle(direction);
  return (
    <View style={styles.todayTile}>
      <StyledText variant="caption" style={[textStyle, styles.heroCaption]}>{label}</StyledText>
      <StyledText style={[textStyle, styles.todayTileValue, valueColor ? { color: valueColor } : null]}>{compactValue(value)}</StyledText>
    </View>
  );
}

function ConfirmedHero({ direction, amount, today, daily }: {
  direction: 'ltr' | 'rtl';
  amount: string;
  today: { spent: string; limit: string; fraction: number; over: string | null; hidden: boolean } | null;
  daily: string;
}) {
  const { colors } = useTheme();
  const textStyle = salaryTextStyle(direction);
  const locale = currentLocale();
  return (
    <View
      style={[styles.hero, { backgroundColor: colors.surfaces.financialHero }]}
      accessibilityLabel={`${translate('planning.forecast.available')}, ${translate('planning.salary.actualTag')}`}
    >
      <HeroArcs direction={direction} />
      <View style={[styles.stripRow, layoutDirectionStyle(direction)]}>
        <StyledText style={[textStyle, styles.heroCaption]}>{translate('planning.forecast.available')}</StyledText>
        <ActualTag label={translate('planning.salary.actualTag')} />
      </View>
      <HeroAmount text={amount} direction={direction} />
      <StyledText variant="caption" style={[textStyle, styles.heroCaption]}>{overviewCopy[locale].availableBasis}</StyledText>
      <View style={styles.heroDivider} />
      {today ? (
        <View style={styles.today}>
          <StyledText variant="subtitle" style={[textStyle, styles.todayLabel]}>{translate('planning.salary.todayLabel')}</StyledText>
          <View
            accessible
            accessibilityLabel={translateDynamic('planning.salary.todaySpent', { spent: today.spent, limit: today.limit })}
            style={[styles.todayTiles, layoutDirectionStyle(direction)]}
          >
            <TodayTile direction={direction} label={translate('planning.salary.finalWeekSpent')} value={today.spent}
              valueColor={today.over ? colors.financial.expenseOnHero : undefined} />
            <TodayTile direction={direction} label={translate('planning.salary.finalWeekLimit')} value={today.limit} />
          </View>
          {today.hidden ? null : (
            <View style={[styles.meter, layoutDirectionStyle(direction)]} importantForAccessibility="no" accessibilityElementsHidden>
              <View style={[styles.meterFill, {
                width: `${today.fraction * 100}%`,
                backgroundColor: today.over ? colors.financial.expenseOnHero : colors.financial.incomeOnHero
              }]} />
            </View>
          )}
          {today.over ? (
            <View
              accessibilityRole="alert"
              style={[styles.overChip, layoutDirectionStyle(direction), { backgroundColor: colors.financial.expenseSurface }]}
            >
              <DesignIcon name="warning" size="sm" color={colors.financial.expense} decorative />
              <StyledText style={[textStyle, styles.overText, { color: colors.financial.expense }]}>
                {translateDynamic('planning.salary.todayOver', { amount: today.over })}
              </StyledText>
            </View>
          ) : null}
          <StyledText variant="caption" style={[textStyle, styles.heroCaption]}>
            {translate('planning.salary.todayLimitHelp')}
          </StyledText>
        </View>
      ) : (
        <View style={[styles.stripRow, layoutDirectionStyle(direction)]}>
          <StyledText style={[textStyle, styles.heroCaption]}>{translate('planning.salary.dailyInsight')}</StyledText>
          <StyledText variant="subtitle" style={styles.heroValue} accessibilityLabel={daily}>{compactValue(daily)}</StyledText>
        </View>
      )}
    </View>
  );
}

function SetupPreview({ direction }: { direction: 'ltr' | 'rtl' }) {
  const { colors } = useTheme();
  const textStyle = salaryTextStyle(direction);
  const items = [
    ['planning.salary.setupQuestionNow', 'planning.forecast.available'],
    ['planning.salary.setupQuestionToday', 'planning.salary.todayHelpShort'],
    ['planning.salary.setupQuestionEnd', 'planning.salary.setupQuestionEndNote']
  ] as const;
  return (
    <View style={[styles.hero, { backgroundColor: colors.surfaces.financialHero, gap: spacing.md }]}>
      <HeroArcs direction={direction} />
      <StyledText variant="subtitle" style={[textStyle, styles.heroValue]}>{translate('planning.salary.setupPreviewTitle')}</StyledText>
      {items.map(([question, note]) => (
        <View key={question} style={styles.head}>
          <StyledText style={[textStyle, styles.heroValue]}>{translate(question)}</StyledText>
          <StyledText variant="caption" style={[textStyle, styles.heroCaption]}>{translate(note)}</StyledText>
        </View>
      ))}
    </View>
  );
}

function SalaryHero({ label, amount, daily, direction, rail }: {
  label: string;
  amount: string;
  daily?: string;
  direction: 'rtl' | 'ltr';
  rail: number | null;
}) {
  const textStyle = salaryTextStyle(direction);
  const { colors } = useTheme();
  return (
    <View style={[styles.hero, { backgroundColor: colors.surfaces.financialHero }]}>
      <HeroArcs direction={direction} />
      <StyledText style={[textStyle, styles.heroCaption]}>{label}</StyledText>
      <StyledText variant="amount" style={[textStyle, styles.heroAmount]}>{amount}</StyledText>
      {rail !== null ? (
        <View style={styles.meter} importantForAccessibility="no" accessibilityElementsHidden>
          <View style={[styles.meterFill, { width: `${rail * 100}%` }]} />
        </View>
      ) : null}
      {daily ? (
        <View style={styles.daily}>
          <StyledText variant="caption" style={[textStyle, styles.heroCaption]}>{translate('planning.salary.dailyInsight')}</StyledText>
          <StyledText variant="caption" style={styles.heroValue} accessibilityLabel={daily}>{compactValue(daily)}</StyledText>
        </View>
      ) : null}
    </View>
  );
}

function DetailRow({ label, value, direction, last, note, strong }: {
  label: string;
  value: string;
  direction: 'rtl' | 'ltr';
  last?: boolean;
  note?: string;
  strong?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={[
      styles.row, styles.detailRow,
      strong && { backgroundColor: colors.surfaces.inset },
      !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borders.subtle }
    ]}>
      <View style={styles.rowLabel}>
        <StyledText style={[salaryTextStyle(direction), { color: strong ? colors.content.primary : colors.content.secondary }]}>{label}</StyledText>
        {note ? <StyledText variant="body" style={[salaryTextStyle(direction), { color: colors.content.secondary }]}>{note}</StyledText> : null}
      </View>
      <StyledText variant="subtitle" style={styles.rowValue} accessibilityLabel={value}>{compactValue(value)}</StyledText>
    </View>
  );
}

function SalaryLink({ label, subtitle, icon, direction, onPress }: {
  label: string;
  subtitle?: string;
  icon?: 'receipt' | 'settings';
  direction: 'rtl' | 'ltr';
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={subtitle ? `${label}, ${subtitle}` : label} onPress={onPress}
      style={[styles.row, styles.linkRow, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borders.subtle }]}>
      {icon ? (
        <View style={[styles.linkIcon, { backgroundColor: colors.surfaces.brandSubtle }]}>
          <DesignIcon name={icon} color={colors.primary} size="sm" decorative />
        </View>
      ) : null}
      <View style={styles.rowLabel}>
        <StyledText style={[salaryTextStyle(direction), styles.linkTitle]}>{label}</StyledText>
        {subtitle ? <StyledText variant="body" style={[salaryTextStyle(direction), { color: colors.content.secondary }]}>{subtitle}</StyledText> : null}
      </View>
      <DesignIcon name="chevronEnd" direction={direction} color={colors.content.secondary} decorative />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screenStack: { gap: spacing.md + 2 },
  head: { gap: spacing.xs },
  top: { marginBottom: spacing.xs },
  topControl: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: 14, padding: spacing.md },
  shrink: { flexShrink: 1 },
  strip: { gap: spacing.sm },
  stripRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  stripTrack: { height: 6, borderRadius: 4, overflow: 'hidden', flexDirection: 'row' },
  stripFill: { height: '100%', borderRadius: 4 },
  hero: { borderRadius: 22, gap: 6, overflow: 'hidden', paddingVertical: 18, paddingHorizontal: 20 },
  heroCaption: { color: colorTokens.teal[100], fontSize: 14, lineHeight: 22 },
  heroValue: { color: colorTokens.surface.white, flexShrink: 1 },
  heroAmount: { color: colorTokens.surface.white, fontSize: 40, lineHeight: 48, fontWeight: '700', fontVariant: ['tabular-nums'] },
  heroCurrency: { color: colorTokens.surface.white, fontSize: 24, fontWeight: '500', opacity: 0.85 },
  todayTiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  todayTile: { flexGrow: 1, flexBasis: 140, borderRadius: 14, paddingVertical: spacing.sm + 2, paddingHorizontal: spacing.md, gap: 2, backgroundColor: colorTokens.effects.glass },
  todayTileValue: { color: colorTokens.surface.white, fontSize: 20, lineHeight: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  finalWeekCard: { gap: spacing.md },
  finalWeekHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  finalWeekValue: { fontSize: 18, lineHeight: 26, fontWeight: '700', fontVariant: ['tabular-nums'] },
  finalWeekLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  finalWeekDivider: { height: StyleSheet.hairlineWidth },
  paymentRow: { minHeight: 64, paddingVertical: spacing.sm },
  overChip: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: 12, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  overText: { flexShrink: 1, fontWeight: '600' },
  todayLabel: { color: colorTokens.surface.white, fontWeight: '600' },
  heroDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.14)', marginVertical: spacing.sm },
  actualTag: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: 999, minHeight: 26, paddingHorizontal: spacing.sm + 2, backgroundColor: colorTokens.effects.glassStrong },
  actualDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colorTokens.surface.white },
  actualTagText: { color: colorTokens.surface.white, fontWeight: '600' },
  today: { gap: spacing.sm },
  meter: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden', flexDirection: 'row' },
  meterFill: { height: '100%', backgroundColor: colorTokens.bronze[300], borderRadius: 4 },
  androidLeading: { textAlign: 'left' },
  daily: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginTop: spacing.xs },
  sectionTitle: { marginTop: spacing.sm },
  groupCard: { paddingVertical: 0, paddingHorizontal: 0, overflow: 'hidden' },
  links: { borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  row: { minHeight: 48, gap: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  detailRow: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  linkRow: { minHeight: 64, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  linkIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  linkTitle: { fontWeight: '600' },
  rowLabel: { flex: 1, flexShrink: 1, gap: 2 },
  rowValue: { flexShrink: 1, fontSize: 15, lineHeight: 21, fontVariant: ['tabular-nums'] }
});
