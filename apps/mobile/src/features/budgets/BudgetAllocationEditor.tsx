import { parseUserAmountToMinor as parseAmountToMinor } from '@/domain/user-amount';
import React, { useState } from 'react';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { FormField } from '@/design-system/components/forms/FormField';
import { RadioCard } from '@/design-system/components/forms/SelectionControls';
import { type Category } from '@/domain/core-finance';
import { FinancialPlanningError, type CategoryBudget } from '@/domain/financial-planning';
import { useCategories } from '@/features/core-finance/core-finance-queries';
import {
  PlanningScreen,
  PlanningState
} from '@/features/financial-planning/PlanningScaffold';
import { usePlanningFormDraft } from '@/features/financial-planning/usePlanningDraft';
import { currentLocale, translate, translateDynamic } from '@/localization/i18n';
import type { BudgetMovePreview } from '@/services/contracts/financial-planning-service';
import { financialPlanningService } from '@/services/financial-planning-service';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { usePreferenceStore } from '@/state/preferences';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { useBudgetById, usePlanningMutation } from './budget-queries';
import { leaveBudgetScreen } from './budget-navigation';
import { BudgetMoveChanges } from './BudgetMoveChanges';

export function BudgetAllocationEditor({
  from, to, initialAmount, budgetId = ''
}: {
  budgetId?: string; from?: string; to?: string; initialAmount?: string;
}) {
  const theme = useTheme();
  const budget = useBudgetById(budgetId);
  const categories = useCategories();
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const allocations = budget.data?.categories ?? [];
  const [fromId, setFromId] = useState(from ?? '');
  const [toId, setToId] = useState(to ?? '');
  const [amount, setAmount] = useState(initialAmount ?? '');
  const [reviewed, setReviewed] = useState<{
    preview: BudgetMovePreview; amountMinor: number; fromId: string; toId: string;
  }>();
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const confirm = usePlanningMutation((value: BudgetMovePreview) =>
    financialPlanningService.confirmBudgetMove(
      value.previewId,
      `budget-move:${budgetId}:${value.previewId}`
    )
  );
  const draftEnabled = Boolean(budget.data);
  const { draftReady, discardDraft } = usePlanningFormDraft({
    id: `planning-form-budget-move:${budgetId}`,
    kind: 'budget',
    entityId: budgetId || null,
    payload: { fromId, toId, amount },
    meaningful: Boolean(fromId || toId || amount),
    enabled: draftEnabled && !from,
    restore: (payload) => {
      const draft = payload as Partial<{
        fromId: string;
        toId: string;
        amount: string;
      }>;
      if (typeof draft.fromId === 'string') setFromId(draft.fromId);
      if (typeof draft.toId === 'string') setToId(draft.toId);
      if (typeof draft.amount === 'string') setAmount(draft.amount);
    },
    onError: () => setError(translate('planning.state.error'))
  });
  const selectedFrom = fromId || allocations[0]?.categoryId || '';
  const selectedTo =
    toId ||
    allocations.find((item: CategoryBudget) => item.categoryId !== selectedFrom)
      ?.categoryId ||
    '';
  const label = (id: string) => {
    const category = categories.data?.find((item: Category) => item.id === id);
    return currentLocale() === 'ar'
      ? (category?.labelAr ?? id)
      : (category?.labelEn ?? id);
  };
  const hidden = hideBalances && !revealed;
  const money = (minor: number) =>
    hidden
      ? translate('planning.state.hidden')
      : formatMinorAmount(
          minor,
          budget.data?.budget.currencyCode ?? 'SAR',
          currentLocale()
        );

  const currency = budget.data?.budget.currencyCode ?? 'SAR';
  const limitOf = (id: string) =>
    allocations.find((item: CategoryBudget) => item.categoryId === id)
      ?.limitMinor ?? 0;
  const typedMinor = parseAmountToMinor(amount, currency) ?? 0;
  const liveTooMuch = typedMinor > limitOf(selectedFrom);
  const changeRows = (after: (id: string) => number) =>
    [selectedFrom, selectedTo].map((id) => ({
      id,
      name: label(id),
      beforeMinor: limitOf(id),
      afterMinor: after(id)
    }));

  const buildPreview = async () => {
    const amountMinor = parseAmountToMinor(
      amount,
      budget.data?.budget.currencyCode ?? 'SAR'
    );
    if (
      !amountMinor ||
      !selectedFrom ||
      !selectedTo ||
      selectedFrom === selectedTo
    ) {
      setError(translate('planning.validation.required'));
      return;
    }
    setPreviewing(true);
    setError(undefined);
    try {
      const next = await financialPlanningService.previewBudgetMove({
        budgetId,
        fromCategoryId: selectedFrom,
        toCategoryId: selectedTo,
        amountMinor
      });
      setReviewed({ preview: next, amountMinor, fromId: selectedFrom, toId: selectedTo });
    } catch (cause) {
      setError(translate(cause instanceof FinancialPlanningError && cause.details?.reason === 'source_missing_rate'
        ? 'planning.budget.moveMissingRate'
        : cause instanceof FinancialPlanningError && cause.code === 'validation'
          ? 'planning.budget.moveInvalid' : 'planning.state.error'));
    } finally {
      setPreviewing(false);
    }
  };

  if (!budgetId)
    return (
      <PlanningScreen backgroundColor={theme.colors.surfaces.page} titleKey="planning.budgets.allocation" onBack={leaveBudgetScreen}>
        <PlanningState state="empty" />
      </PlanningScreen>
    );
  if (budget.isLoading || categories.isLoading || (draftEnabled && !from && !draftReady))
    return (
      <PlanningScreen backgroundColor={theme.colors.surfaces.page} titleKey="planning.budgets.allocation" onBack={leaveBudgetScreen}>
        <PlanningState state="loading" />
      </PlanningScreen>
    );
  if (
    (budget.isError && !hasReadableSnapshot(budget)) ||
    (categories.isError && !hasReadableSnapshot(categories)) ||
    !budget.data
  )
    return (
      <PlanningScreen backgroundColor={theme.colors.surfaces.page} titleKey="planning.budgets.allocation" onBack={leaveBudgetScreen}>
        <PlanningState
          state="error"
          onRetry={() => {
            void budget.refetch();
            void categories.refetch();
          }}
        />
      </PlanningScreen>
    );
  if (allocations.length < 2)
    return (
      <PlanningScreen backgroundColor={theme.colors.surfaces.page} titleKey="planning.budgets.allocation" onBack={leaveBudgetScreen}>
        <PlanningState state="empty" />
      </PlanningScreen>
    );

  return (
    <PlanningScreen backgroundColor={theme.colors.surfaces.page} titleKey="planning.budgets.allocation" onBack={leaveBudgetScreen}>
      {reviewed ? (
        <>
          <StyledText variant="subtitle">
            {translateDynamic('planning.budget.moveSummary', {
              amount: money(reviewed.amountMinor),
              from: label(reviewed.fromId),
              to: label(reviewed.toId)
            })}
          </StyledText>
          <BudgetMoveChanges
            hidden={hidden}
            money={money}
            rows={[reviewed.fromId, reviewed.toId].map(id => {
              const afterMinor = reviewed.preview.categories.find(item => item.categoryId === id)!.limitMinor;
              const delta = id === reviewed.fromId ? -reviewed.amountMinor : reviewed.amountMinor;
              return { id, name: label(id), beforeMinor: afterMinor - delta, afterMinor };
            })}
          />
          <StyledText
            variant="body"
            style={{ color: theme.colors.content.secondary }}
          >
            {translateDynamic('planning.budget.totalUnchanged', {
              amount: money(budget.data.budget.configuredExpenseLimitMinor)
            })}
          </StyledText>
          <ActionButton
            label={translate('planning.budget.confirmMove')}
            loading={confirm.isPending}
            disabled={saved || confirm.isPending}
            onPress={() =>
              confirm.mutate(reviewed.preview, {
                onSuccess: () => {
                  setSaved(true);
                  if (!from) void discardDraft();
                },
                onError: () => setError(translate('planning.state.error'))
              })
            }
          />
          <ActionButton
            label={translate('planning.action.edit')}
            onPress={() => {
              setReviewed(undefined);
              setSaved(false);
            }}
            variant="secondary"
          />
          {saved ? (
            <StyledText accessibilityRole="alert">
              {translate('planning.state.saved')}
            </StyledText>
          ) : null}
          {error ? (
            <StyledText accessibilityRole="alert">{error}</StyledText>
          ) : null}
        </>
      ) : (
        <>
          <StyledText variant="subtitle">
            {translate('planning.budget.moveFrom')}
          </StyledText>
          {allocations.map((item: CategoryBudget) => (
            <RadioCard
              indicator
              key={`from-${item.id}`}
              label={`${label(item.categoryId)} · \u2066${money(item.limitMinor)}\u2069`}
              selected={selectedFrom === item.categoryId}
              onPress={() => setFromId(item.categoryId)}
            />
          ))}
          <StyledText variant="subtitle" style={{ marginTop: 16 }}>
            {translate('planning.budget.moveTo')}
          </StyledText>
          {allocations
            .filter((item: CategoryBudget) => item.categoryId !== selectedFrom)
            .map((item: CategoryBudget) => (
              <RadioCard
                indicator
                key={`to-${item.id}`}
                label={`${label(item.categoryId)} · \u2066${money(item.limitMinor)}\u2069`}
                selected={selectedTo === item.categoryId}
                onPress={() => setToId(item.categoryId)}
              />
            ))}
          <FormField
            label={translate('planning.budget.moveAmount')}
            placeholder={translate('common.amountPlaceholder')}
            suffix={currency}
            onChangeText={setAmount}
            value={amount}
            variant="amount"
            errorText={error}
          />
          {typedMinor > 0 && selectedFrom && selectedTo && selectedFrom !== selectedTo ? (
            liveTooMuch ? (
              <StyledText
                variant="body"
                style={{ color: theme.colors.status.danger }}
              >
                {translateDynamic('planning.budget.moveOverLimit', {
                  amount: money(limitOf(selectedFrom)),
                  from: label(selectedFrom)
                })}
              </StyledText>
            ) : (
              <BudgetMoveChanges
                hidden={hidden}
                money={money}
                rows={changeRows((id) =>
                  id === selectedFrom
                    ? limitOf(id) - typedMinor
                    : limitOf(id) + typedMinor
                )}
              />
            )
          ) : null}
          <ActionButton
            size="large"
            label={translate('planning.budget.previewMove')}
            loading={previewing}
            onPress={() => void buildPreview()}
          />
        </>
      )}
    </PlanningScreen>
  );
}
