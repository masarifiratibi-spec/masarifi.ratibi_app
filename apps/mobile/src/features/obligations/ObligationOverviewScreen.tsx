import { useOverviewBack } from '@/features/shell/useOverviewBack';
import React, { useState } from 'react';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial
} from '@/services/read-snapshot';
import { router } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View, type DimensionValue } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { DesignIcon } from '@/design-system/icons';
import { elevation, radius, spacing } from '@/design-system/tokens';
import { useZonedToday } from '@/features/filters/useZonedToday';
import {
  daysBetween,
  type Obligation
} from '@/domain/financial-planning';
import {
  PlanningScreen,
  PlanningState
} from '@/features/financial-planning/PlanningScaffold';
import {
  currentLocale,
  translate,
  translateDynamic
} from '@/localization/i18n';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { formatDate, formatMinorAmount } from '@/utils/format-financial-value';
import { useObligationsOverview } from './obligation-queries';
import {
  dueRelative,
  ObligationHeroHeader,
  ObligationMetricStrip,
  ObligationSegmentedControl,
  obligationVisual,
  paymentScheduleLabel
} from './ObligationVisuals';

function formatDueDate(value: string) {
  return formatDate(Date.parse(`${value}T00:00:00Z`), currentLocale(), 'UTC');
}

type Filter = 'all' | 'upcoming' | 'completed';

export function ObligationOverviewScreen() {
  const back = useOverviewBack(() => router.replace('/(tabs)/more'));
  return <ObligationOverviewContent back={back} />;
}

const ObligationOverviewContent = React.memo(function ObligationOverviewContent({ back }: { back: () => void }) {
  const query = useObligationsOverview();
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const currencyCode = usePreferenceStore((state) => state.baseCurrencyCode);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const [filter, setFilter] = useState<Filter>('all');
  const hidden = hideBalances && !revealed;
  const pending = !query.data && (query.isPending || query.isLoading);
  const rtl = direction === 'rtl';
  const { width, fontScale } = useWindowDimensions();
  const stackRows = fontScale >= 1.2 || (width > 0 && width < 380 * fontScale);
  const amount = (minor: number | null, currency = currencyCode) =>
    minor === null
      ? translate('reports.state.unavailable')
      : hidden
        ? translate('planning.state.hidden')
        : formatMinorAmount(minor, currency, currentLocale());
  const totals = (values?: Record<string, number | null>) => {
    if (hidden) return translate('planning.state.hidden');
    if (values === undefined) return '—';
    const entries = Object.entries(values);
    if (!entries.length)
      return amount(query.data?.dataState === 'offline' ? null : 0);
    return entries
      .map(([currency, minor]) => amount(minor, currency))
      .join('\n');
  };
  const items = query.data?.items ?? [];
  const visibleItems = items.filter((item) => {
    if (filter === 'completed')
      return item.status === 'completed' || item.status === 'closed';
    if (filter === 'upcoming') return item.status === 'active';
    return item.status !== 'archived';
  });
  const nextItem = items.find(
    (item) => item.id === query.data?.nextDueObligationId
  );
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const today = useZonedToday(timeZone);
  const nextDate = query.data?.nextDueDate
    ? formatDueDate(query.data.nextDueDate)
    : null;
  const daysUntilNext = query.data?.nextDueDate
    ? daysBetween(today, query.data.nextDueDate)
    : null;

  const overdue = daysUntilNext !== null && daysUntilNext < 0;
  if (overdue && nextItem) {
    const index = visibleItems.indexOf(nextItem);
    if (index > 0) visibleItems.unshift(...visibleItems.splice(index, 1));
  }
  const nextMeta = nextDate
    ? `${nextDate}${daysUntilNext === null ? '' : ` · ${dueRelative(daysUntilNext)}`}`
    : undefined;
  const rowSchedule = (item: Obligation) => {
    if (item.status !== 'active') {
      return { overdue: false, due: translate(`planning.obligation.status.${item.status}`) };
    }
    const isNext = item.id === nextItem?.id;
    // Older cached summaries only include the earliest due date.
    const date = query.data?.nextDueDateByObligationId?.[item.id] ??
      (isNext ? query.data?.nextDueDate : null);
    if (date && date < today) {
      return { overdue: true, due: formatDueDate(date) };
    }
    return { overdue: false, due: isNext ? nextMeta : undefined };
  };
  const nextDueAmount = !query.data
    ? '—'
    : amount(query.data?.nextDueAmountMinor ?? null, nextItem?.currencyCode);
  const filterOptions = (['all', 'upcoming', 'completed'] as const).map(
    (value) => ({
      value,
      label: translate(`planning.obligation.filter.${value}`)
    })
  );

  return (
    <PlanningScreen
      readOnlyOverview
      titleKey="planning.obligations.title"
      backgroundColor={theme.colors.surfaces.page}
      hideHeader={!(query.isError && isAuthoritativeReadDenial(query.error))}
    >
      {query.isError && isAuthoritativeReadDenial(query.error) ? (
        <PlanningState state="error" onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError ? <FinancialRefreshStatus query={query} /> : null}
          {!pending && !hasReadableSnapshot(query) ? (
            <PlanningState state="error" onRetry={() => void query.refetch()} />
          ) : null}
          <ObligationHeroHeader
            accessibilityLabel={`${translate(overdue ? 'planning.obligation.scheduleStatus.overdue' : 'planning.obligation.dueSoon')}, ${nextDueAmount}, ${translate('planning.obligation.currentTotal')}, ${totals(query.data?.payablesByCurrency)}`}
            title={translate('planning.obligations.title')}
            eyebrow={translate(overdue ? 'planning.obligation.scheduleStatus.overdue' : 'planning.obligation.dueSoon')}
            amount={nextDueAmount}
            description={
              query.data
                ? (nextItem?.title ??
                  translate('planning.obligation.noUpcoming'))
                : '—'
            }
            meta={nextMeta}
            onBack={back}
            onAction={() => router.push('/obligations/new')}
            testID="obligations-hero"
            variant="overview"
          >
            <ObligationMetricStrip
              accessibilityLabel={`${translate('planning.obligation.totalPayable')}, ${totals(query.data?.payablesByCurrency)}, ${translate('planning.obligation.receivables')}, ${totals(query.data?.receivablesByCurrency)}`}
              metrics={[
                {
                  label: translate('planning.obligation.totalPayable'),
                  value: totals(query.data?.payablesByCurrency),
                  icon: 'wallet'
                },
                {
                  label: translate('planning.obligation.owedToMeTotal'),
                  value: totals(query.data?.receivablesByCurrency),
                  icon: 'income'
                },
                {
                  label: translate('planning.obligation.upcomingCount'),
                  value: query.data
                    ? String(
                        items.filter((item) => item.status === 'active').length
                      )
                    : '—',
                  icon: 'calendar'
                }
              ]}
              testID="obligations-summary"
              variant="overview"
            />
          </ObligationHeroHeader>

          {query.data?.dataState === 'offline' ? (
            <StyledText variant="caption" accessibilityLiveRegion="polite">
              {translate('planning.state.offlineRead')}
            </StyledText>
          ) : null}

          <ObligationSegmentedControl
            value={filter}
            options={filterOptions}
            onChange={setFilter}
            testID="obligations-filters"
          />

          {query.data && !visibleItems.length ? (
            <SurfaceCard style={styles.emptyCard}>
              <DesignIcon
                name="obligation"
                decorative
                color={theme.colors.content.secondary}
              />
              <StyledText
                style={{ color: theme.colors.content.secondary, textAlign: 'center' }}
              >
                {translate('planning.obligation.emptyFilter')}
              </StyledText>
            </SurfaceCard>
          ) : null}
          {visibleItems.map((item) => (
            <ObligationRow
              key={item.id}
              item={item}
              {...rowSchedule(item)}
              remaining={query.data!.remainingByObligationId[item.id] ?? null}
              hidden={hidden}
              rtl={rtl}
              stacked={stackRows}
              onPress={() => router.push(`/obligations/${item.id}`)}
            />
          ))}
        </>
      )}
    </PlanningScreen>
  );
});

function ObligationRow({
  due,
  overdue,
  item,
  remaining,
  hidden,
  rtl,
  stacked,
  onPress
}: {
  item: Obligation;
  due?: string;
  overdue: boolean;
  remaining: number | null;
  hidden: boolean;
  rtl: boolean;
  stacked: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const paid =
    item.contractedTotalMinor === null || remaining === null
      ? null
      : Math.max(0, item.contractedTotalMinor - remaining);
  const percent =
    paid === null || !item.contractedTotalMinor
      ? 0
      : Math.round((paid / item.contractedTotalMinor) * 100);
  const money = (minor: number | null) =>
    minor === null
      ? translate('reports.state.unavailable')
      : hidden
        ? translate('planning.state.hidden')
        : formatMinorAmount(minor, item.currencyCode, currentLocale());
  const visual = obligationVisual(item.type);
  const iconColors = theme.colors.iconBadges.category[visual.paletteIndex];
  const textAlign = rtl ? 'right' : 'left';
  const amountAlign = rtl ? 'left' : 'right';
  const lateLabel = overdue ? translate('planning.obligation.scheduleStatus.overdue') : '';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${item.provider ?? ''}, ${lateLabel} ${due ?? ''}, ${translate('planning.field.remaining')}, ${money(remaining)}`}
      onPress={onPress}
    >
      <SurfaceCard
        style={[
          styles.itemCard,
          {
            backgroundColor: theme.colors.surfaces.card,
            borderColor: overdue ? theme.colors.status.danger : theme.colors.borders.subtle
          }
        ]}
      >
        <View
          style={[styles.itemTop, stacked && styles.stackedTop]}
          testID={`obligation-row-${item.id}`}
        >
          <View style={[styles.itemIdentity, !stacked && styles.inlineIdentity]}>
            <View
              style={[
                styles.categoryIcon,
                {
                  backgroundColor: iconColors.background,
                  borderColor: iconColors.border
                }
              ]}
            >
              <View
                style={[
                  styles.categoryIconGlow,
                  { backgroundColor: iconColors.foreground }
                ]}
              />
              <DesignIcon
                name={visual.icon}
                decorative
                color={iconColors.foreground}
                size="lg"
                weight="medium"
              />
            </View>
            <View style={styles.itemCopy}>
              <StyledText
                variant="subtitle"
                style={[
                  styles.itemTitle,
                  { color: theme.colors.content.primary, textAlign, writingDirection: rtl ? 'rtl' : 'ltr' }
                ]}
              >
                {item.title}
              </StyledText>
              <StyledText
                numberOfLines={2}
                variant="caption"
                style={[
                  styles.itemProvider,
                  { color: theme.colors.content.secondary, textAlign }
                ]}
              >
                {rowMeta(item, !due)}
              </StyledText>
              {overdue && due ? (
                <View style={[styles.lateLine, { direction: rtl ? 'rtl' : 'ltr' }]}>
                  <StyledText style={[styles.lateStatus, { color: theme.colors.status.danger }]}>
                    {lateLabel}
                  </StyledText>
                  <StyledText style={[styles.lateDate, { textAlign, color: theme.colors.status.danger }]}>
                    {due}
                  </StyledText>
                </View>
              ) : due ? (
                <StyledText style={{ textAlign, color: theme.colors.primary }}>{due}</StyledText>
              ) : null}
            </View>
          </View>
          <View style={styles.itemAmountGroup}>
            <View
              style={[
                stacked ? styles.stackedAmount : hidden ? styles.maskedAmount : styles.itemAmount,
                { alignItems: 'flex-end' }
              ]}
            >
              <StyledText
                adjustsFontSizeToFit={!stacked}
                minimumFontScale={0.8}
                numberOfLines={stacked ? undefined : 1}
                variant="subtitle"
                style={[
                  styles.remainingAmount,
                  {
                    color: theme.colors.content.primary,
                    textAlign: amountAlign
                  }
                ]}
              >
                {hidden && remaining !== null ? '••••' : money(remaining)}
              </StyledText>
              <StyledText
                variant="caption"
                style={[
                  styles.remainingLabel,
                  {
                    color: theme.colors.content.secondary,
                    textAlign: amountAlign
                  }
                ]}
              >
                {translate('planning.field.remaining')}
              </StyledText>
            </View>
            <View style={styles.chevronButton}>
              <DesignIcon
                name="chevronEnd"
                decorative
                color={theme.colors.content.secondary}
                direction={rtl ? 'rtl' : 'ltr'}
                size="sm"
                weight="medium"
              />
            </View>
          </View>
        </View>
        {!hidden && (
          <View style={styles.progressRow}>
            <View style={styles.progressBar}>
              <ObligationProgress percent={percent} rtl={rtl} />
            </View>
            <StyledText
              variant="subtitle"
              style={[styles.percent, { color: theme.colors.primary }]}
            >
              {percent}%
            </StyledText>
          </View>
        )}
      </SurfaceCard>
    </Pressable>
  );
}

function ObligationProgress({
  percent,
  rtl
}: {
  percent: number;
  rtl: boolean;
}) {
  const theme = useTheme();
  const safePercent = Number.isFinite(percent)
    ? Math.min(Math.max(percent, 0), 100)
    : 0;
  const width = `${safePercent}%` as DimensionValue;

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={`${translate('planning.obligation.progress')} ${safePercent}%`}
      accessibilityValue={{ min: 0, max: 100, now: safePercent }}
      style={[
        styles.progressTrack,
        {
          backgroundColor: theme.colors.surfaceMuted,
          borderColor: theme.colors.borders.subtle
        },
        rtl ? styles.progressRtl : styles.progressLtr
      ]}
    >
      <View
        style={[
          styles.progressFill,
          { width, backgroundColor: theme.colors.primary }
        ]}
      />
    </View>
  );
}

function rowMeta(item: Obligation, showDay: boolean) {
  const side = translate(
    item.direction === 'payable'
      ? 'planning.obligation.iOwe'
      : 'planning.obligation.owedToMe'
  );
  const parts = [side, paymentScheduleLabel(item)];
  if (showDay && item.dueDay && item.scheduleKind !== 'irregular')
    parts.push(translateDynamic('planning.obligation.dueDayShort', { day: item.dueDay }));
  if (item.provider) parts.push(item.provider);
  return parts.join(' · ');
}

const styles = StyleSheet.create({
  itemCard: {
    ...elevation.raised,
    borderRadius: 21,
    gap: spacing.md,
    overflow: 'hidden',
    paddingBottom: spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg
  },
  itemTop: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.lg,
    justifyContent: 'space-between'
  },
  stackedTop: { flexDirection: 'column', alignItems: 'stretch', gap: spacing.sm },
  inlineIdentity: { flex: 1 },
  stackedAmount: { flex: 1, gap: 2 },
  itemIdentity: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    minWidth: 0
  },
  categoryIcon: {
    alignItems: 'center',
    borderRadius: 15,
    borderWidth: 1,
    height: 44,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 44
  },
  categoryIconGlow: {
    borderRadius: radius.pill,
    height: 32,
    opacity: 0.08,
    position: 'absolute',
    right: -8,
    top: -8,
    width: 32
  },
  itemCopy: { flex: 1, gap: 4, minWidth: 0 },
  itemTitle: { fontSize: 16, lineHeight: 22, width: '100%' },
  lateLine: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm, alignItems: 'center' },
  lateStatus: { fontSize: 14, lineHeight: 22, fontWeight: '700' },
  lateDate: { fontSize: 14, lineHeight: 22 },
  itemProvider: { fontSize: 14, lineHeight: 21 },
  itemAmountGroup: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 0,
    gap: spacing.sm
  },
  maskedAmount: { gap: 2, maxWidth: 84 },
  itemAmount: { gap: 2, maxWidth: 108, minWidth: 84 },
  remainingAmount: { fontSize: 15, lineHeight: 21 },
  remainingLabel: { fontSize: 14, lineHeight: 21 },
  chevronButton: {
    alignItems: 'center',
    height: 32,
    justifyContent: 'center',
    width: 20
  },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl
  },
  progressRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  progressBar: { flex: 1 },
  percent: { fontSize: 16, lineHeight: 22, minWidth: 40, textAlign: 'center' },
  progressTrack: {
    borderRadius: radius.pill,
    borderWidth: 1,
    height: 9,
    overflow: 'hidden'
  },
  progressFill: { borderRadius: radius.pill, height: '100%' },
  progressLtr: { alignItems: 'flex-start' },
  progressRtl: { alignItems: 'flex-start' }
});
