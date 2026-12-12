import React, { useState } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { DesignIcon } from '@/design-system/icons';
import { minTouchTarget, spacing } from '@/design-system/tokens';
import {
  getCurrencyMinorUnitScale,
  minorToMajorAmountText
} from '@/domain/currencies';
import { currentLocale, translateDynamic } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import type {
  BudgetAlertData,
  BudgetCategoryAlert
} from '@/services/contracts/budget-alerts';
import type { BudgetDetail } from '@/services/contracts/financial-planning-service';
import { HttpError } from '@/services/live/http-client';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { formatMinorAmount } from '@/utils/format-financial-value';

import { usePlanningMutation } from './budget-queries';

type Item = BudgetAlertData['items'][number];
type Outcome =
  | { kind: 'moved'; alert: BudgetCategoryAlert; category: Item; donor: Item }
  | { kind: 'dismissed' }
  | { kind: 'changed' }
  | { kind: 'failed' };

const t = (key: string, values?: Record<string, string | number>) =>
  translateDynamic(`planning.budgetAlert.${key}`, values);

function percentOf(item: Item): number | null {
  return item.limit > 0 ? Math.round((item.spent * 100) / item.limit) : null;
}

/**
 * Category alert card and category list on the Budgets screen.
 *
 * The move effect is visible before the tap, so one tap confirms it. A
 * notification never moves money by itself; it only opens this card.
 */
export function BudgetCategoryAlerts({
  budget,
  focus,
  collapsed = false
}: {
  budget: BudgetDetail['budget'];
  focus?: string;
  /** Several budgets on screen: show one line per budget until it is opened. */
  collapsed?: boolean;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((s) => s.direction);
  const owner = useAppShellStore((s) => s.session?.userId);
  const query = useQuery({
    staleTime: 30_000,
    queryKey: ['planning', 'category-alerts', owner, budget.id],
    refetchOnMount: focus ? 'always' : true,
    queryFn: () => financialPlanningService.getBudgetAlerts!(budget.id)
  });
  const [selected, select] = useState(focus);
  const [outcome, setOutcome] = useState<Outcome>();
  const [open, setOpen] = useState(false);
  const { revealed, reveal } = useSensitiveVisibility();
  const masked = usePreferenceStore((s) => s.hideBalances) && !revealed;
  const locale = currentLocale();
  const row: ViewStyle = {
    direction: 'ltr',
    flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
  };
  // Text inside a row is pinned to physical LTR and aligned by hand, because
  // the RTL layout swaps an explicit left/right.
  const start = {
    direction: 'ltr' as const,
    textAlign: direction === 'rtl' ? ('right' as const) : ('left' as const),
    writingDirection: direction
  };
  const digits = getCurrencyMinorUnitScale(budget.currencyCode);
  const scale = 10 ** digits;
  // Whole amounts read better without ".00"; fractions are kept when present.
  const wholeFraction =
    digits > 0 ? new RegExp(`[^0-9]0{${digits}}(?= )`) : null;
  const plain = (value: number) => {
    const text = formatMinorAmount(value, budget.currencyCode, locale);
    return wholeFraction ? text.replace(wholeFraction, '') : text;
  };
  const money = (value: number) =>
    masked ? `•••• ${budget.currencyCode}` : plain(value);
  const bare = (value: number) =>
    masked ? '••••' : plain(value).replace(` ${budget.currencyCode}`, '');
  const approximate = (value: number) =>
    money(Math.round(value / (10 * scale)) * 10 * scale);

  const change = usePlanningMutation(
    ({
      alert,
      action
    }: {
      alert: BudgetCategoryAlert;
      action: 'apply' | 'dismiss';
    }) => {
      if (useAppShellStore.getState().session?.userId !== owner)
        throw new Error('Budget owner changed');
      return financialPlanningService.actOnBudgetAlert!(budget.id, alert, action);
    },
    {
      // Offline taps wait for the network and resend with the same operation id.
      networkMode: 'online',
      retry: (attempt, error) =>
        attempt < 2 && error instanceof HttpError && Boolean(error.failureSource)
    }
  );

  if (!query.data || !hasReadableSnapshot(query)) {
    if (!query.isError) return null;
    return (
      <SurfaceCard style={styles.card}>
        <StyledText accessibilityRole="alert">{t('loadError')}</StyledText>
        <ActionButton
          variant="secondary"
          label={t('retry')}
          onPress={() => void query.refetch()}
        />
      </SurfaceCard>
    );
  }

  const { items, alerts, salaryDays } = query.data;
  const hasAllocationChoices = items.length >= 2;
  const alert = alerts.find((a) => a.id === selected) ?? alerts[0];
  const category = items.find((i) => i.categoryId === alert?.categoryId);
  const donor = items.find((i) => i.categoryId === alert?.donorId);
  const name = (item: Item) => (locale === 'ar' ? item.ar : item.en);
  const busy = change.isPending || query.isFetching || query.isError;
  const canMove = Boolean(donor && alert?.amount != null && alert.amount > 0);
  const budgetName = budget.name ?? translateDynamic('planning.budget.defaultName');
  const summaryLabel =
    alert && category
      ? `${t(alert.threshold >= 100 ? 'titleOver' : 'titleNear', { category: name(category) })}، ${budgetName}`
      : '';
  const alertColor =
    alert && alert.threshold >= 100 ? theme.colors.status.danger : theme.colors.status.warning;
  // One line of the before/after table: name, limit now → limit after, change.
  const limitRow = (item: Item, delta: number, note?: string) => (
    <View key={item.categoryId} style={[styles.tableRow, row]}>
      <View style={styles.flex}>
        <StyledText style={[styles.bold, start]}>{name(item)}</StyledText>
        {note ? (
          <StyledText variant="caption" style={[start, { color: theme.colors.content.muted }]}>
            {note}
          </StyledText>
        ) : null}
      </View>
      <StyledText style={{ color: theme.colors.content.secondary }}>
        {`\u2066${bare(item.limit)}\u2069`}
      </StyledText>
      <StyledText style={{ color: theme.colors.content.muted }}>
        {direction === 'rtl' ? '←' : '→'}
      </StyledText>
      <StyledText style={styles.bold}>{`\u2066${bare(item.limit + delta)}\u2069`}</StyledText>
      <StyledText
        style={[
          styles.delta,
          { color: delta > 0 ? theme.colors.status.success : theme.colors.status.danger }
        ]}
      >
        {`\u2066${delta > 0 ? '+' : '−'}${bare(Math.abs(delta))}\u2069`}
      </StyledText>
    </View>
  );

  function act(action: 'apply' | 'dismiss') {
    if (!alert || !category || busy) return;
    const before = { alert, category, donor };
    setOutcome(undefined);
    change.mutate(
      { alert, action },
      {
        onSuccess: () =>
          setOutcome(
            action === 'apply' && before.donor
              ? {
                  kind: 'moved',
                  alert: before.alert,
                  category: before.category,
                  donor: before.donor
                }
              : { kind: 'dismissed' }
          ),
        onError: (error) =>
          setOutcome({
            kind:
              (error as { status?: number }).status === 409 ? 'changed' : 'failed'
          })
      }
    );
  }

  const barColor = (percent: number | null) =>
    percent === null
      ? theme.colors.borders.subtle
      : percent >= 100
        ? theme.colors.status.danger
        : percent >= 80
          ? theme.colors.status.warning
          : theme.colors.primary;

  // The fill grows from the reading start: right in Arabic, left in English.
  const bar = (percent: number | null, height = 6) => (
    <View
      style={[
        styles.track,
        { height, backgroundColor: theme.colors.surfaces.inset, direction: 'ltr' }
      ]}
    >
      <View
        style={{
          height,
          borderRadius: height / 2,
          width: `${Math.min(100, Math.max(0, percent ?? 0))}%`,
          alignSelf: direction === 'rtl' ? 'flex-end' : 'flex-start',
          backgroundColor: barColor(percent)
        }}
      />
    </View>
  );

  const expired =
    Boolean(focus) &&
    query.isFetchedAfterMount && !query.isFetching && !query.isError &&
    !alerts.some((a) => a.id === focus) &&
    outcome?.kind !== 'moved' &&
    outcome?.kind !== 'dismissed';

  return (
    <View style={styles.stack}>
      {outcome?.kind === 'moved' ? (
        <SurfaceCard
          accessibilityRole="alert"
          style={[
            styles.card,
            { backgroundColor: theme.colors.surfaces.brandSubtle }
          ]}
        >
          <StyledText variant="subtitle">
            {t('movedTitle', {
              amount: money(outcome.alert.amount ?? 0),
              donor: name(outcome.donor),
              category: name(outcome.category)
            })}
          </StyledText>
          <StyledText>
            {t('movedLimit', {
              category: name(outcome.category),
              limit: money(outcome.category.limit + (outcome.alert.amount ?? 0))
            })}
            {outcome.alert.overrun !== null &&
            outcome.alert.amount !== null &&
            !masked
              ? ' ' +
                t('movedOverrun', {
                  amount: approximate(
                    Math.max(0, outcome.alert.overrun - outcome.alert.amount)
                  )
                })
              : ''}
          </StyledText>
          <StyledText
            variant="caption"
            style={{ color: theme.colors.content.secondary }}
          >
            {t('movedTotals')}
          </StyledText>
        </SurfaceCard>
      ) : null}
      {outcome?.kind === 'dismissed' ? (
        <StyledText
          accessibilityRole="alert"
          style={{ color: theme.colors.content.secondary }}
        >
          {t('dismissed')}
        </StyledText>
      ) : null}
      {expired ? (
        <SurfaceCard
          style={[styles.card, { backgroundColor: theme.colors.surfaces.inset }]}
        >
          <StyledText variant="subtitle">{t('expired')}</StyledText>
          <StyledText style={{ color: theme.colors.content.secondary }}>
            {t('expiredDetail')}
          </StyledText>
        </SurfaceCard>
      ) : null}

      {alert && category && collapsed && !open ? (
        <Pressable
          testID="budget-category-alert-summary"
          accessibilityRole="button"
          accessibilityLabel={`${summaryLabel}، ${t('show')}`}
          accessibilityState={{ expanded: false }}
          onPress={() => setOpen(true)}
          style={({ pressed }) => [
            styles.summaryRow,
            row,
            {
              backgroundColor: pressed
                ? theme.colors.interactions.quietPressed
                : theme.colors.surfaces.attention,
              borderColor: theme.colors.status.warning
            }
          ]}
        >
          <DesignIcon
            name="warning"
            label=""
            color={theme.colors.status.warning}
            size="sm"
            decorative
          />
          <View style={styles.flex}>
            <StyledText style={[styles.bold, start, { color: theme.colors.content.primary }]}>
              {t(alert.threshold >= 100 ? 'titleOver' : 'titleNear', {
                category: name(category)
              })}
            </StyledText>
            <StyledText variant="caption" style={[start, { color: theme.colors.content.secondary }]}>
              {alerts.length > 1
                ? t('summaryMore', { budget: budgetName, count: alerts.length })
                : budgetName}
            </StyledText>
          </View>
          <StyledText style={[styles.bold, { color: theme.colors.content.link }]}>
            {t('show')}
          </StyledText>
        </Pressable>
      ) : null}

      {alert && category && (!collapsed || open) ? (
        <View
          testID="budget-category-alert"
          style={[
            styles.alertCard,
            {
              backgroundColor: theme.colors.surfaces.card,
              borderColor:
                alert.threshold >= 100
                  ? theme.colors.status.danger
                  : theme.colors.status.warning
            }
          ]}
        >
          <View style={[styles.heading, row]}>
            <DesignIcon
              name="warning"
              label=""
              color={alertColor}
              size="sm"
              decorative
            />
            <View style={styles.flex}>
              <StyledText
                accessibilityRole="header"
                variant="subtitle"
                style={[start, { color: alertColor }]}
              >
                {t(alert.threshold >= 100 ? 'titleOver' : 'titleNear', {
                  category: name(category)
                })}
              </StyledText>
              {budget.name ? (
                <StyledText
                  variant="caption"
                  style={[start, { color: theme.colors.content.secondary }]}
                >
                  {budget.name}
                </StyledText>
              ) : null}
            </View>
          </View>

          <View
            style={[styles.figures, row]}
            accessible
            accessibilityLabel={`${t('categoryRow', {
              category: name(category),
              spent: money(category.spent),
              limit: money(category.limit)
            })}، ${t('percentLabel', { percent: percentOf(category) ?? 0 })}`}
          >
            <StyledText style={[styles.flex, styles.spentLine, start]}>
              {t('spentOf', {
                spent: `\u2066${bare(category.spent)}\u2069`,
                limit: `\u2066${money(category.limit)}\u2069`
              })}
            </StyledText>
            <View
              style={[
                styles.percentPill,
                { backgroundColor: theme.colors.iconBadges[alert.threshold >= 100 ? 'danger' : 'warning'].background }
              ]}
            >
              <StyledText style={[styles.bold, styles.percentText, { color: alertColor }]}>
                {`${percentOf(category) ?? 0}%`}
              </StyledText>
            </View>
          </View>
          {bar(percentOf(category), 8)}

          <StyledText style={{ color: theme.colors.content.secondary }}>
            {[
              salaryDays == null
                ? t('daysPeriod', { days: alert.daysLeft })
                : t('daysSalary', { days: salaryDays }),
              category.partial
                ? t('partial')
                : alert.overrun === null
                  ? t('shortHistory')
                  : alert.overrun > 0
                    ? t('overrun', { amount: approximate(alert.overrun) })
                    : ''
            ]
              .filter(Boolean)
              .join(' ')}
          </StyledText>

          {outcome?.kind === 'changed' || outcome?.kind === 'failed' ? (
            <StyledText
              accessibilityRole="alert"
              style={[styles.bold, { color: theme.colors.status.conflict }]}
            >
              {t(outcome.kind)}
            </StyledText>
          ) : null}

          {canMove && donor && alert.amount !== null ? (
            <View
              style={[
                styles.suggestion,
                { backgroundColor: theme.colors.surfaces.inset }
              ]}
            >
              <StyledText
                variant="caption"
                style={[styles.bold, { color: theme.colors.content.secondary }]}
              >
                {t('suggestion')}
              </StyledText>
              <StyledText style={styles.bold}>
                {masked
                  ? t('moveHeadlineHidden', { donor: name(donor), category: name(category) })
                  : t('moveHeadline', {
                      amount: money(alert.amount),
                      donor: name(donor),
                      category: name(category)
                    })}
              </StyledText>
              {masked ? (
                <StyledText variant="caption" style={{ color: theme.colors.content.secondary }}>
                  {t('donorUsed', { percent: percentOf(donor) ?? 0 })}
                </StyledText>
              ) : (
                <View
                  accessible
                  accessibilityLabel={t('after', {
                    category: name(category),
                    categoryLimit: money(category.limit + alert.amount),
                    donor: name(donor),
                    donorLimit: money(donor.limit - alert.amount)
                  })}
                  style={styles.table}
                >
                  <View style={[styles.tableRow, row]}>
                    <StyledText variant="caption" style={[styles.flex, { color: theme.colors.content.muted }]}>
                      {t('tableCategory')}
                    </StyledText>
                    <StyledText variant="caption" style={{ color: theme.colors.content.muted }}>
                      {t('tableChange')}
                    </StyledText>
                  </View>
                  {limitRow(category, alert.amount)}
                  {limitRow(donor, -alert.amount, t('donorUsed', { percent: percentOf(donor) ?? 0 }))}
                </View>
              )}
              {!masked && alert.overrun !== null && alert.amount < alert.overrun ? (
                <StyledText variant="caption" style={{ color: theme.colors.content.secondary }}>
                  {t('partialCover')}
                </StyledText>
              ) : null}
            </View>
          ) : alert.overrun !== null && !category.partial ? (
            <View
              style={[
                styles.suggestion,
                { backgroundColor: theme.colors.surfaces.inset }
              ]}
            >
              <StyledText style={styles.bold}>{t('noDonor')}</StyledText>
              {hasAllocationChoices ? (
                <StyledText variant="caption" style={{ color: theme.colors.content.secondary }}>
                  {t('noDonorHint')}
                </StyledText>
              ) : null}
            </View>
          ) : null}

          <View style={styles.actions}>
            {canMove && alert.amount !== null ? (
              <ActionButton
                label={
                  change.isPending
                    ? t('moving')
                    : masked
                      ? t('revealMove')
                      : t('move', { amount: money(alert.amount) })
                }
                loading={change.isPending}
                disabled={busy}
                onPress={() => (masked ? reveal() : act('apply'))}
              />
            ) : hasAllocationChoices ? (
              <ActionButton
                variant="secondary"
                label={t('manual')}
                disabled={busy}
                onPress={() => router.push(`/budgets/allocation/${budget.id}`)}
              />
            ) : null}
            {canMove && donor && alert.amount !== null ? (
              <ActionButton
                variant="secondary"
                disabled={busy || masked}
                label={t('change')}
                onPress={() =>
                  router.push({
                    pathname: '/budgets/allocation/[budgetId]',
                    params: {
                      budgetId: budget.id,
                      from: donor.categoryId,
                      to: category.categoryId,
                      amount: minorToMajorAmountText(
                        alert.amount!,
                        budget.currencyCode
                      )
                    }
                  })
                }
              />
            ) : null}
            {collapsed ? (
              <ActionButton
                variant="secondary"
                label={t('collapse')}
                disabled={change.isPending}
                onPress={() => setOpen(false)}
              />
            ) : null}
            <ActionButton
              variant="quiet"
              label={t('dismiss')}
              disabled={busy}
              onPress={() => act('dismiss')}
            />
          </View>
        </View>
      ) : null}

      {(collapsed && !open ? [] : alerts)
        .filter((a) => a.id !== alert?.id)
        .map((a) => {
          const target = items.find((i) => i.categoryId === a.categoryId);
          if (!target) return null;
          const label = t('otherReached', {
            category: name(target),
            percent: percentOf(target) ?? a.threshold
          });
          return (
            <Pressable
              key={a.id}
              accessibilityRole="button"
              accessibilityLabel={`${label}، ${t('show')}`}
              onPress={() => {
                setOutcome(undefined);
                select(a.id);
              }}
              style={({ pressed }) => [
                styles.otherRow,
                row,
                {
                  backgroundColor: pressed
                    ? theme.colors.interactions.quietPressed
                    : theme.colors.surfaces.attention
                }
              ]}
            >
              <View
                style={[styles.dot, { backgroundColor: theme.colors.status.warning }]}
              />
              <StyledText style={styles.flex}>{label}</StyledText>
              <StyledText style={[styles.bold, { color: theme.colors.content.link }]}>
                {t('show')}
              </StyledText>
            </Pressable>
          );
        })}

      {items.length && (!collapsed || open) ? (
        <SurfaceCard style={styles.card}>
          <StyledText
            variant="caption"
            style={[styles.bold, { color: theme.colors.content.secondary }]}
          >
            {budget.name ? `${t('categories')} · ${budget.name}` : t('categories')}
          </StyledText>
          {items.map((item) => (
            <View
              key={item.categoryId}
              style={styles.item}
              accessible
              accessibilityLabel={t('categoryRow', {
                category: name(item),
                spent: money(item.spent),
                limit: money(item.limit)
              })}
            >
              <View style={[styles.itemHeader, row]}>
                <StyledText style={[styles.flex, styles.bold]}>{name(item)}</StyledText>
                <StyledText
                  variant="caption"
                  style={{ color: theme.colors.content.secondary }}
                >
                  {`${bare(item.spent)} / ${bare(item.limit)}`}
                </StyledText>
              </View>
              {bar(percentOf(item))}
            </View>
          ))}
        </SurfaceCard>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  card: { gap: spacing.sm },
  alertCard: {
    borderRadius: 16,
    borderWidth: 1.5,
    gap: spacing.sm,
    padding: spacing.md
  },
  heading: { alignItems: 'center', gap: spacing.sm },
  figures: {
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: spacing.sm,
    justifyContent: 'space-between'
  },
  track: { borderRadius: 4, overflow: 'hidden', width: '100%' },
  suggestion: { borderRadius: 12, gap: spacing.xs, padding: spacing.md },
  actions: { gap: spacing.sm },
  spentLine: { fontSize: 17, fontWeight: '700', lineHeight: 26 },
  percentPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  percentText: { fontSize: 13, lineHeight: 20 },
  table: { gap: 6, marginTop: 4 },
  tableRow: { alignItems: 'center', gap: 8 },
  delta: { fontSize: 13, fontWeight: '700', minWidth: 48, textAlign: 'center' },
  summaryRow: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    gap: spacing.sm,
    minHeight: 60,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  otherRow: {
    alignItems: 'center',
    borderRadius: 12,
    gap: spacing.sm,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md
  },
  dot: { borderRadius: 3, height: 6, width: 6 },
  item: { gap: spacing.xs, paddingVertical: spacing.xs },
  itemHeader: { alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  bold: { fontWeight: '700' }
});
