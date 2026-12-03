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
  focus
}: {
  budget: BudgetDetail['budget'];
  focus?: string;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((s) => s.direction);
  const owner = useAppShellStore((s) => s.session?.userId);
  const query = useQuery({
    queryKey: ['planning', 'category-alerts', owner, budget.id],
    refetchOnMount: focus ? 'always' : true,
    queryFn: () => financialPlanningService.getBudgetAlerts!(budget.id)
  });
  const [selected, select] = useState(focus);
  const [outcome, setOutcome] = useState<Outcome>();
  const { revealed, reveal } = useSensitiveVisibility();
  const masked = usePreferenceStore((s) => s.hideBalances) && !revealed;
  const locale = currentLocale();
  const row: ViewStyle = {
    direction: 'ltr',
    flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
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
  const alert = alerts.find((a) => a.id === selected) ?? alerts[0];
  const category = items.find((i) => i.categoryId === alert?.categoryId);
  const donor = items.find((i) => i.categoryId === alert?.donorId);
  const name = (item: Item) => (locale === 'ar' ? item.ar : item.en);
  const busy = change.isPending || query.isFetching || query.isError;
  const canMove = Boolean(donor && alert?.amount != null && alert.amount > 0);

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

      {alert && category ? (
        <View
          testID="budget-category-alert"
          style={[
            styles.alertCard,
            {
              backgroundColor: theme.colors.surfaces.attention,
              borderColor: theme.colors.status.warning
            }
          ]}
        >
          <View style={[styles.heading, row]}>
            <DesignIcon
              name="warning"
              label=""
              color={theme.colors.status.warning}
              size="sm"
              decorative
            />
            <StyledText
              accessibilityRole="header"
              variant="subtitle"
              style={[styles.flex, { color: theme.colors.status.warning }]}
            >
              {t(alert.threshold >= 100 ? 'titleOver' : 'titleNear', {
                category: name(category)
              })}
            </StyledText>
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
            <StyledText variant="amount" style={styles.ratio}>
              {`${bare(category.spent)} / ${bare(category.limit)}`}
            </StyledText>
            <StyledText
              style={[styles.bold, { color: barColor(percentOf(category)) }]}
            >
              {`${percentOf(category) ?? 0}%`}
            </StyledText>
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
                { backgroundColor: theme.colors.surfaces.card }
              ]}
            >
              <StyledText variant="caption" style={styles.bold}>
                {t('suggestion')}
              </StyledText>
              <StyledText>
                {masked
                  ? t('moveFromHidden', {
                      donor: name(donor),
                      percent: percentOf(donor) ?? 0
                    })
                  : t('moveFrom', {
                      amount: money(alert.amount),
                      donor: name(donor),
                      percent: percentOf(donor) ?? 0
                    })}
              </StyledText>
              {masked ? null : (
                <StyledText
                  variant="caption"
                  style={{ color: theme.colors.content.secondary }}
                >
                  {t('after', {
                    category: name(category),
                    categoryLimit: money(category.limit + alert.amount),
                    donor: name(donor),
                    donorLimit: money(donor.limit - alert.amount)
                  })}
                  {alert.overrun !== null && alert.amount < alert.overrun
                    ? ' ' + t('partialCover')
                    : ''}
                </StyledText>
              )}
            </View>
          ) : alert.overrun !== null && !category.partial ? (
            <View
              style={[
                styles.suggestion,
                { backgroundColor: theme.colors.surfaces.card }
              ]}
            >
              <StyledText>{t('noDonor')}</StyledText>
            </View>
          ) : null}

          <View style={[styles.actions, row]}>
            {canMove && alert.amount !== null ? (
              <ActionButton
                style={styles.action}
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
            ) : (
              <ActionButton
                style={styles.action}
                variant="secondary"
                label={t('manual')}
                disabled={busy}
                onPress={() => router.push(`/budgets/allocation/${budget.id}`)}
              />
            )}
            <ActionButton
              style={styles.action}
              variant="secondary"
              label={t('dismiss')}
              disabled={busy}
              onPress={() => act('dismiss')}
            />
          </View>
          {canMove && donor && alert.amount !== null ? (
            <ActionButton
              variant="quiet"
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
        </View>
      ) : null}

      {alerts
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

      {items.length ? (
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
  ratio: { fontSize: 22 },
  track: { borderRadius: 4, overflow: 'hidden', width: '100%' },
  suggestion: { borderRadius: 12, gap: spacing.xs, padding: spacing.md },
  actions: { flexWrap: 'wrap', gap: spacing.sm },
  action: { flexGrow: 1, flexBasis: 140 },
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
