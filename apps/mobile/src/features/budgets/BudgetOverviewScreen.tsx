import { useOverviewBack } from '@/features/shell/useOverviewBack';
import { formatMonthPeriod } from '@/utils/format-month-period';
import { activeBudgetKey } from '@/domain/financial-period';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial
} from '@/services/read-snapshot';
import { usePlanningDrafts } from '@/features/financial-planning/usePlanningDraft';
import React from 'react';
import { router } from 'expo-router';
import { useQueries } from '@tanstack/react-query';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { ConfirmationDialog } from '@/design-system/components/overlays/ConfirmationDialog';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { DesignIcon, type AppIconName } from '@/design-system/icons';
import { colorTokens, controlHeight, minTouchTarget, radius, spacing } from '@/design-system/tokens';
import { fontFamilyForLocale } from '@/design-system/typography';
import type { BudgetDetail } from '@/services/contracts/financial-planning-service';
import {
  PlanningScreen,
  PlanningState
} from '@/features/financial-planning/PlanningScaffold';
import {
  currentLocale,
  translate,
  translateDynamic,
  type MessageKey
} from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { usePreferenceStore } from '@/state/preferences';
import { useAppShellStore } from '@/state/app-shell';
import { formatMinorAmount } from '@/utils/format-financial-value';
import {
  PreferenceLinkRow,
  SectionHeading,
  SoftPill
} from '@/features/notifications/PreferenceRows';
import { BudgetCategoryAlerts } from './BudgetCategoryAlerts';
import { BudgetForm } from './BudgetForm';
import { BudgetProgressSummary, budgetProgressView } from './BudgetProgressSummary';
import { pickAlertingBudgets } from './budget-alert-list';
import { useBudgets, usePlanningMutation } from './budget-queries';

export function BudgetOverviewScreen({ periodKey, budgetId, alertId }: { periodKey?: string; budgetId?: string; alertId?: string }) {
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const monthStartDay = usePreferenceStore(state => state.monthStartDay);
  periodKey ??= activeBudgetKey(Date.now(), { timeZone, monthStartDay });
  const back = useOverviewBack(() => router.navigate('/more'));
  return <BudgetOverviewContent back={back} periodKey={periodKey} budgetId={budgetId} alertId={alertId} />;
}

const BudgetOverviewContent = React.memo(function BudgetOverviewContent({ back, periodKey, budgetId, alertId }: { back: () => void; periodKey: string; budgetId?: string; alertId?: string }) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const isRtl = direction === 'rtl';
  const query = useBudgets(periodKey);
  const { refetch } = query;
  React.useEffect(() => {
    if (budgetId && alertId) void refetch({ cancelRefetch: false });
  }, [budgetId, alertId, refetch]);
  const budgets = query.data ?? [];
  const active = budgets.filter((detail) => detail.budget.status === 'active');
  // Never add overlapping budgets or amounts in different currencies.
  const featured = active.find(({ budget }) => alertId && budget.id === budgetId) ?? active[0];
  return (
    <PlanningScreen
      readOnlyOverview={budgets.length > 0}
      rows={!query.isLoading && hasReadableSnapshot(query)
        ? budgets.filter((detail) => detail !== featured).map((detail) => (
            <BudgetCard key={detail.budget.id} detail={detail} />
          ))
        : undefined}
      footer={budgets.length && hasReadableSnapshot(query) ? (
        <ActionButton
          size="large"
          label={translate('planning.budgets.new')}
          style={styles.newButton}
          icon={<DesignIcon name="add" decorative size="sm" color={theme.colors.textInverse} />}
          onPress={() => router.push('/budgets/new')}
        />
      ) : undefined}
      backgroundColor={theme.colors.surfaces.page}
      titleKey="planning.budgets.title"
      onBack={back}
    >
      <FinancialRefreshStatus query={query} />
      {query.isSuccess && !query.isFetching && budgetId && alertId && !budgets.some(d => d.budget.id === budgetId && d.budget.status === 'active') ?
        <SurfaceCard style={{ gap: 4, backgroundColor: theme.colors.surfaces.inset }}>
          <StyledText variant="subtitle">{translate('planning.budgetAlert.expired')}</StyledText>
          <StyledText style={{ color: theme.colors.content.secondary }}>
            {translate('planning.budgetAlert.expiredDetail')}
          </StyledText>
        </SurfaceCard> : null}
      {query.isLoading ? (
        <PlanningState state="loading" />
      ) : query.isError && !hasReadableSnapshot(query) ? (
        <>
          <PlanningState state="error" onRetry={() => void query.refetch()} />
          {!isAuthoritativeReadDenial(query.error) && <SavedBudgetDrafts />}
        </>
      ) : budgets.length === 0 ? (
        <BudgetForm
          embedded
          initialPeriodKey={periodKey}
          onSaved={() => void query.refetch()}
        />
      ) : (
        <>
          <View
            style={[
              styles.monthRow,
              { direction: 'ltr', flexDirection: isRtl ? 'row-reverse' : 'row' }
            ]}
          >
            <StyledText
              variant="caption"
              style={[styles.month, { color: theme.colors.content.secondary }]}
            >
              {formatMonthPeriod(periodKey, currentLocale())}
            </StyledText>
          </View>
          {budgets.length > 0 ? <SectionHeading title={translate('planning.budgets.yours')} /> : null}
          {featured ? <BudgetCard key={featured.budget.id} detail={featured} featured /> : null}
          <BudgetAlerts active={active} budgetId={budgetId} alertId={alertId} />
        </>
      )}
    </PlanningScreen>
  );
});

// Local drafts are only a recovery option when the list cannot be read.
function SavedBudgetDrafts() {
  const drafts = usePlanningDrafts('budget');
  if (isAuthoritativeReadDenial(drafts.error)) return null;
  return drafts.data?.map((draft) => (
    <ActionButton
      key={draft.id}
      label={savedDraftLabel(draft.payload)}
      variant="secondary"
      onPress={() => router.push(
        draft.entityId ? `/budgets/edit/${draft.entityId}` : '/budgets/new'
      )}
    />
  ));
}

// Alert results settle independently. Keep their updates out of the list and footer.
function BudgetAlerts({ active, budgetId, alertId }: {
  active: BudgetDetail[];
  budgetId?: string;
  alertId?: string;
}) {
  const owner = useAppShellStore((state) => state.session?.userId);
  const [allAlerts, setAllAlerts] = React.useState(false);
  // Same cache entries the alert cards read, so this adds no requests.
  const alertReads = useQueries({
    queries: financialPlanningService.getBudgetAlerts
      ? active.map((detail) => ({
          staleTime: 30_000,
          queryKey: ['planning', 'category-alerts', owner, detail.budget.id],
          queryFn: () => financialPlanningService.getBudgetAlerts!(detail.budget.id)
        }))
      : []
  });
  const shownBudgets = React.useRef(new Set<string>());
  const { alerting } = pickAlertingBudgets(
    active.map((detail, index) => ({
      detail,
      count: alertReads[index]?.data?.alerts.length ?? 0,
      failed: Boolean(alertReads[index]?.isError)
    })),
    { focusId: budgetId, showAll: allAlerts, limit: 0, seen: shownBudgets.current }
  );

  const alertCount = alerting.reduce((total, entry) => total + entry.count, 0);
  const alertsIncomplete = alertReads.some(read => read.isError || read.isPending);

  return (
    <>
      {alertCount > 0 ? (
        <ActionButton
          label={
            allAlerts
              ? translate('planning.budgets.showFewerAlerts')
              : alertsIncomplete
                ? translate('notifications.groups.budget.label')
                : translateDynamic('planning.budgets.alertSummary', { count: String(alertCount) })
          }
          variant="secondary"
          accessibilityState={{ expanded: allAlerts }}
          onPress={() => setAllAlerts((open) => !open)}
        />
      ) : null}
      {alerting.filter(({ detail, failed }) => allAlerts || failed || (alertId && detail.budget.id === budgetId)).map(({ detail }) => (
        <BudgetCategoryAlerts
          key={detail.budget.id + (alertId ?? '')}
          budget={detail.budget}
          focus={detail.budget.id === budgetId ? alertId : undefined}
          // With several budgets each one starts as a single line; the
          // budget a notification points at opens straight away.
          collapsed={
            alerting.length > 1 && !(alertId && detail.budget.id === budgetId)
          }
        />
      ))}
    </>
  );
}

const BudgetCard = React.memo(function BudgetCard({ detail, featured = false }: { detail: BudgetDetail; featured?: boolean }) {
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const isRtl = direction === 'rtl';
  const { revealed } = useSensitiveVisibility();
  const theme = useTheme();
  const item = detail.budget;
  const lifecycle = usePlanningMutation(
    (status: 'active' | 'paused' | 'deleted') =>
      status === 'deleted'
        ? financialPlanningService.deleteBudget(
            item.id,
            item.version,
            `budget-delete:${item.id}:${Date.now()}`
          )
        : financialPlanningService.setBudgetStatus(
            item.id,
            item.version,
            status,
            `budget-status:${item.id}:${status}:${Date.now()}`
          )
  );
  // Amounts are isolated so "SAR" never jumps sides inside Arabic text.
  const amount = (minor: number) =>
    hideBalances && !revealed
      ? translate('planning.state.hidden')
      : `⁦${formatMinorAmount(minor, item.currencyCode, currentLocale())}⁩`;
  const view = budgetProgressView(detail, amount, hideBalances && !revealed);
  const { tone, spentLine, limitLine, balanceLine } = view;
  const name = item.name ?? translate('planning.budget.defaultName');
  const paused = item.status !== 'active';
  const status = translate(`planning.budget.status.${item.status}` as MessageKey);
  const text = {
    direction: 'ltr' as const,
    textAlign: isRtl ? ('right' as const) : ('left' as const),
    writingDirection: direction
  };
  const row = {
    direction: 'ltr' as const,
    flexDirection: isRtl ? ('row-reverse' as const) : ('row' as const)
  };
  const menu: { key: string; icon: AppIconName; label: string; danger?: boolean; run: () => void }[] = !menuOpen && Platform.OS === 'android' ? [] : [
    ...(detail.categories.length > 1
      ? [{
          key: 'allocation',
          icon: 'transfer' as const,
          label: translate('planning.budgets.allocation'),
          run: () => router.push(`/budgets/allocation/${item.id}`)
        }]
      : []),
    {
      key: 'edit',
      icon: 'edit',
      label: translate('planning.budgets.edit'),
      run: () => router.push(`/budgets/edit/${item.id}`)
    },
    ...(item.status === 'active'
      ? [{ key: 'pause', icon: 'pending' as const, label: translate('planning.budget.pause'), run: () => lifecycle.mutate('paused') }]
      : item.status === 'paused'
        ? [{ key: 'resume', icon: 'pending' as const, label: translate('planning.budget.resume'), run: () => lifecycle.mutate('active') }]
        : []),
    {
      key: 'delete',
      icon: 'trash',
      label: translate('planning.budget.delete'),
      danger: true,
      run: () => setConfirmDelete(true)
    }
  ];

  return (
    <View
      accessibilityLabel={[name, spentLine, limitLine, balanceLine, paused ? status : null]
        .filter(Boolean)
        .join(', ')}
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surfaces.card,
          borderColor: tone === 'danger' ? theme.colors.iconBadges.danger.border : theme.colors.borders.default
        }
      ]}
    >
      <View style={[styles.cardHeader, row]}>
        <View style={[styles.titleLine, row]}>
          <StyledText
            numberOfLines={2}
            style={[
              styles.name,
              text,
              { color: theme.colors.content.primary, fontFamily: fontFamilyForLocale(locale, 600) }
            ]}
          >
            {name}
          </StyledText>
          {paused ? <SoftPill label={status} tone="neutral" size="small" /> : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={translateDynamic('planning.budget.actions', { name })}
          hitSlop={6}
          onPress={() => setMenuOpen(true)}
          style={({ pressed }) => [
            styles.moreButton,
            { backgroundColor: pressed ? theme.colors.surfaces.inset : 'transparent' }
          ]}
        >
          <DesignIcon name="more" decorative color={theme.colors.content.secondary} />
        </Pressable>
      </View>

      {featured && !view.masked ? (
        <View testID="budget-featured-summary" style={styles.hero}>
          <StyledText style={[styles.heroAmount, text]}>{balanceLine}</StyledText>
          <StyledText style={[styles.heroLabel, text]}>
            {spentLine}{limitLine ? ` ${limitLine}` : ''}
          </StyledText>
          {view.percentage !== null ? (
            <>
              <View style={[styles.track, { direction: 'ltr', alignItems: isRtl ? 'flex-end' : 'flex-start' }]}>
                <View style={[styles.fill, {
                  width: `${Math.min(100, Math.max(0, view.percentage))}%`,
                  backgroundColor: tone === 'danger'
                    ? colorTokens.financial.expenseOnHero
                    : tone === 'warning' ? colorTokens.bronze[300] : colorTokens.financial.incomeOnHero
                }]} />
              </View>
              <View style={[row, { justifyContent: 'flex-end' }]}>
                <StyledText style={styles.heroLabel}>{view.percentLabel}</StyledText>
              </View>
            </>
          ) : null}
        </View>
      ) : <BudgetProgressSummary view={view} muted={paused} />}

      <View style={[styles.divider, { borderTopColor: theme.colors.borders.default }]}>
        <PreferenceLinkRow
          label={translate('planning.budgets.transactions')}
          description={translateDynamic('planning.budget.categoriesAssigned', {
            count: String(detail.categories.length)
          })}
          onPress={() => router.push(`/budgets/transactions/${item.id}`)}
        />
      </View>

      {(menuOpen || Platform.OS !== 'android') && <AppSheet
        appearance="menu"
        title={name}
        visible={menuOpen}
        onDismiss={() => setMenuOpen(false)}
      >
        <View style={styles.menu}>
          {menu.map((entry) => (
            <Pressable
              key={entry.key}
              accessibilityRole="button"
              accessibilityLabel={entry.label}
              disabled={lifecycle.isPending}
              onPress={() => {
                setMenuOpen(false);
                entry.run();
              }}
              style={({ pressed }) => [
                styles.menuItem,
                row,
                { backgroundColor: pressed ? theme.colors.surfaces.inset : 'transparent' }
              ]}
            >
              <DesignIcon
                name={entry.icon}
                decorative
                color={entry.danger ? theme.colors.status.danger : theme.colors.content.secondary}
              />
              <StyledText
                accessible={false}
                style={[
                  styles.menuLabel,
                  text,
                  {
                    color: entry.danger ? theme.colors.status.danger : theme.colors.content.primary,
                    fontFamily: fontFamilyForLocale(locale, 600)
                  }
                ]}
              >
                {entry.label}
              </StyledText>
            </Pressable>
          ))}
        </View>
      </AppSheet>}
      {(confirmDelete || Platform.OS !== 'android') && <ConfirmationDialog
        visible={confirmDelete}
        title={translate('planning.budget.delete')}
        message={translate('planning.budget.deleteConfirm')}
        messageStyle={[text, styles.deleteExplanation, { color: theme.colors.content.primary }]}
        confirmLabel={translate('planning.budget.delete')}
        destructive
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          lifecycle.mutate('deleted');
        }}
      />}
    </View>
  );
});

const styles = StyleSheet.create({
  monthRow: { alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  month: { fontSize: 14, lineHeight: 22 },
  newButton: { minHeight: controlHeight.lg },
  hero: { backgroundColor: colorTokens.teal[900], padding: spacing.md, gap: spacing.sm, borderRadius: radius.card },
  heroAmount: { fontSize: 23, lineHeight: 32, fontWeight: '700', color: colorTokens.surface.white, fontVariant: ['tabular-nums'] },
  heroLabel: { color: colorTokens.teal[50] },
  track: { backgroundColor: colorTokens.teal[600], borderRadius: radius.pill, height: 8, overflow: 'hidden' },
  fill: { borderRadius: radius.pill, height: '100%' },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs
  },
  cardHeader: { alignItems: 'center', gap: 8, marginBottom: 0 },
  titleLine: { alignItems: 'center', flex: 1, flexWrap: 'wrap', gap: 8 },
  name: { flexShrink: 1, fontSize: 16, lineHeight: 24 },
  moreButton: {
    alignItems: 'center',
    borderRadius: minTouchTarget / 2,
    height: minTouchTarget,
    justifyContent: 'center',
    marginEnd: -10,
    width: minTouchTarget
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth * 2, marginTop: 2 },
  deleteExplanation: { fontSize: 16, lineHeight: 25, marginBottom: spacing.sm },
  menu: { gap: 2, paddingBottom: spacing.sm },
  menuItem: {
    alignItems: 'center',
    borderRadius: 14,
    gap: 14,
    minHeight: 54,
    paddingHorizontal: 12
  },
  menuLabel: { flex: 1, fontSize: 16, lineHeight: 24 }
});

function savedDraftLabel(payload: unknown) {
  const name = (payload as { name?: unknown } | null)?.name;
  const label = translate('planning.action.resumeDraft');
  return typeof name === 'string' && name.trim()
    ? `${label}: ${name.trim()}`
    : label;
}
