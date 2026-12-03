import { formatMonthPeriod } from '@/utils/format-month-period';
import { localDateInTimeZone } from '@/domain/financial-period';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial
} from '@/services/read-snapshot';
import { usePlanningDrafts } from '@/features/financial-planning/usePlanningDraft';
import React from 'react';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { ConfirmationDialog } from '@/design-system/components/overlays/ConfirmationDialog';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { NavigationRow } from '@/design-system/components/navigation/GroupedList';
import { radius, spacing } from '@/design-system/tokens';
import { safeMinorSum } from '@/domain/core-finance';
import type { BudgetDetail } from '@/services/contracts/financial-planning-service';
import {
  PlanningScreen,
  PlanningState,
  planningReason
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
import { formatMinorAmount } from '@/utils/format-financial-value';
import { BudgetCategoryAlerts } from './BudgetCategoryAlerts';
import { BudgetForm } from './BudgetForm';
import { useBudgets, usePlanningMutation } from './budget-queries';

export function BudgetOverviewScreen({ periodKey, budgetId, alertId }: { periodKey?: string; budgetId?: string; alertId?: string }) {
  const theme = useTheme();
  const timeZone = usePreferenceStore((state) => state.timeZone);
  periodKey ??= localDateInTimeZone(Date.now(), timeZone).slice(0, 7);
  const query = useBudgets(periodKey);
  const { refetch } = query;
  React.useEffect(() => {
    if (budgetId && alertId) void refetch({ cancelRefetch: false });
  }, [budgetId, alertId, refetch]);
  const budgets = query.data ?? [];
  const drafts = usePlanningDrafts('budget');

  return (
    <PlanningScreen
      backgroundColor={theme.colors.surfaces.page}
      titleKey="planning.budgets.title"
      action={
        budgets.length
          ? {
              labelKey: 'planning.budgets.new',
              onPress: () => router.push('/budgets/new')
            }
          : undefined
      }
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
          {!isAuthoritativeReadDenial(query.error) &&
          !isAuthoritativeReadDenial(drafts.error)
            ? drafts.data?.map((draft) => (
                <ActionButton
                  key={draft.id}
                  label={savedDraftLabel(draft.payload)}
                  variant="secondary"
                  onPress={() =>
                    router.push(
                      draft.entityId
                        ? `/budgets/edit/${draft.entityId}`
                        : '/budgets/new'
                    )
                  }
                />
              ))
            : null}
        </>
      ) : budgets.length === 0 ? (
        <BudgetForm
          embedded
          initialPeriodKey={periodKey}
          onSaved={() => void query.refetch()}
        />
      ) : (
        <>
          <StyledText variant="caption">
            {formatMonthPeriod(periodKey, currentLocale())}
          </StyledText>
          {financialPlanningService.getBudgetAlerts && budgets.filter(d => d.budget.status === 'active')
            .sort((a,b) => Number(b.budget.id === budgetId) - Number(a.budget.id === budgetId)).map(detail =>
            <BudgetCategoryAlerts key={detail.budget.id + (alertId ?? '')} budget={detail.budget}
              focus={detail.budget.id === budgetId ? alertId : undefined} />)}
          {budgets.map((detail) => (
            <BudgetCard key={detail.budget.id} detail={detail} />
          ))}
        </>
      )}
    </PlanningScreen>
  );
}

function BudgetCard({ detail }: { detail: BudgetDetail }) {
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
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
  const amount = (minor: number) =>
    hideBalances && !revealed
      ? translate('planning.state.hidden')
      : formatMinorAmount(minor, item.currencyCode, currentLocale());
  const spend = calculationAmount(detail.progress.eligibleSpendMinor, amount);
  const remaining = calculationAmount(detail.progress.remainingMinor, amount);
  const percentage =
    detail.progress.percentage.status === 'available'
      ? detail.progress.percentage.value
      : 0;
  const total = safeMinorSum(
    item.configuredExpenseLimitMinor,
    item.rolloverCreditMinor
  );
  const status = translate(
    `planning.budget.status.${item.status}` as MessageKey
  );

  return (
    <SurfaceCard
      accessibilityLabel={`${item.name ?? translate('planning.budget.defaultName')}, ${remaining}, ${status}`}
      style={styles.card}
    >
      <View style={styles.cardHeader}>
        <StyledText variant="subtitle">
          {item.name ?? translate('planning.budget.defaultName')}
        </StyledText>
        {item.status === 'active' ? null : (
          <StyledText variant="caption">{status}</StyledText>
        )}
      </View>
      <StyledText variant="title">
        {total === null
          ? translate('reports.state.unavailable')
          : amount(total)}
      </StyledText>
      <View style={[styles.progressTrack, { backgroundColor: theme.colors.borders.subtle }]}>
        <View
          style={[
            styles.progressFill,
            { backgroundColor: theme.colors.primary, width: `${Math.min(100, Math.max(0, percentage))}%` }
          ]}
        />
      </View>
      <View style={styles.metrics}>
        <StyledText variant="caption">
          {translate('planning.budget.spent')}: {spend}
        </StyledText>
        <StyledText variant="caption">
          {translate('planning.budget.remaining')}: {remaining}
        </StyledText>
      </View>
      <StyledText variant="caption">
        {translateDynamic('planning.budget.categoriesAssigned', {
          count: String(detail.categories.length)
        })}
      </StyledText>
      <NavigationRow
        label={translate('planning.budgets.transactions')}
        onPress={() => router.push(`/budgets/transactions/${item.id}`)}
      />
      {detail.categories.length > 1 ? (
        <NavigationRow
          label={translate('planning.budgets.allocation')}
          onPress={() => router.push(`/budgets/allocation/${item.id}`)}
        />
      ) : null}
      <NavigationRow
        label={translate('planning.action.edit')}
        onPress={() => router.push(`/budgets/edit/${item.id}`)}
      />
      {item.status === 'active' ? (
        <ActionButton
          label={translate('planning.budget.pause')}
          loading={lifecycle.isPending}
          onPress={() => lifecycle.mutate('paused')}
          variant="secondary"
        />
      ) : null}
      {item.status === 'paused' ? (
        <ActionButton
          label={translate('planning.budget.resume')}
          loading={lifecycle.isPending}
          onPress={() => lifecycle.mutate('active')}
          variant="secondary"
        />
      ) : null}
      <ActionButton
        label={translate('planning.budget.delete')}
        loading={lifecycle.isPending}
        onPress={() => setConfirmDelete(true)}
        variant="destructive"
      />
      <ConfirmationDialog
        visible={confirmDelete}
        title={translate('planning.budget.delete')}
        message={translate('planning.budget.deleteConfirm')}
        confirmLabel={translate('planning.budget.delete')}
        destructive
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          lifecycle.mutate('deleted');
        }}
      />
    </SurfaceCard>
  );
}

function calculationAmount(
  calculation:
    | { status: 'available'; value: number }
    | { status: 'unavailable'; reason: Parameters<typeof planningReason>[0] },
  amount: (minor: number) => string
): string {
  return calculation.status === 'available'
    ? amount(calculation.value)
    : planningReason(calculation.reason);
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.card,
    gap: spacing.sm
  },
  cardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between'
  },
  progressTrack: {
    borderRadius: radius.pill,
    height: 8,
    overflow: 'hidden'
  },
  progressFill: {
    height: '100%'
  },
  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    justifyContent: 'space-between'
  }
});

function savedDraftLabel(payload: unknown) {
  const name = (payload as { name?: unknown } | null)?.name;
  const label = translate('planning.action.resumeDraft');
  return typeof name === 'string' && name.trim()
    ? `${label}: ${name.trim()}`
    : label;
}
