import React, { useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import {
  getCurrencyMinorUnitScale,
  minorToMajorAmountText
} from '@/domain/currencies';
import { currentLocale, translate } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import type { BudgetCategoryAlert } from '@/services/contracts/budget-alerts';
import type { BudgetDetail } from '@/services/contracts/financial-planning-service';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { HttpError } from '@/services/live/http-client';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { usePlanningMutation } from './budget-queries';

export function BudgetCategoryAlerts({
  budget,
  focus
}: {
  budget: BudgetDetail['budget'];
  focus?: string;
}) {
  const owner = useAppShellStore((s) => s.session?.userId);
  const query = useQuery({
    queryKey: ['planning', 'category-alerts', owner, budget.id],
    queryFn: () => financialPlanningService.getBudgetAlerts!(budget.id)
  });
  const [selected, select] = useState(focus);
  const [notice, setNotice] = useState('');
  const [applied, setApplied] = useState<BudgetCategoryAlert>();
  const ar = currentLocale() === 'ar';
  const copy = (arabic: string, english: string) => (ar ? arabic : english);
  const theme = useTheme();
  const { revealed, reveal } = useSensitiveVisibility();
  const masked = usePreferenceStore((s) => s.hideBalances) && !revealed;
  const money = (value: number) =>
    masked
      ? translate('planning.state.hidden')
      : formatMinorAmount(value, budget.currencyCode, currentLocale());
  const roundingUnit =
    10 * 10 ** getCurrencyMinorUnitScale(budget.currencyCode);
  const approximate = (value: number) =>
    money(Math.round(value / roundingUnit) * roundingUnit);
  const change = usePlanningMutation(
    ({
      alert,
      action
    }: {
      alert: BudgetCategoryAlert;
      action: 'apply' | 'dismiss';
    }) => {
      if (useAppShellStore.getState().session?.userId !== owner) {
        throw new Error('Budget owner changed');
      }
      return financialPlanningService.actOnBudgetAlert!(
        budget.id,
        alert,
        action
      );
    },
    {
      networkMode: 'online',
      retry: (attempt, error) =>
        attempt < 2 &&
        error instanceof HttpError &&
        Boolean(error.failureSource)
    }
  );
  if (!query.data || !hasReadableSnapshot(query)) {
    if (query.isError)
      return (
        <ActionButton
          variant="secondary"
          label={copy(
            'تعذّر تحميل التصنيفات. حاول مرة ثانية',
            'Retry category details'
          )}
          onPress={() => void query.refetch()}
        />
      );
    return null;
  }
  const { items, alerts } = query.data;
  const alert = alerts.find((a) => a.id === selected) ?? alerts[0];
  const category = items.find((i) => i.categoryId === alert?.categoryId);
  const donor = items.find((i) => i.categoryId === alert?.donorId);
  const name = (item: (typeof items)[number]) => (ar ? item.ar : item.en);
  const busy = change.isPending || query.isFetching || query.isError;
  function act(action: 'apply' | 'dismiss') {
    if (!alert || busy) return;
    setNotice('');
    setApplied(undefined);
    change.mutate(
      { alert, action },
      {
        onSuccess: () => {
          if (action === 'apply') setApplied(alert);
          setNotice(
            action === 'apply'
              ? copy(
                  'تم نقل المخصّص وتحديث الحدود',
                  'Allocation moved and limits updated'
                )
              : copy('تم تجاهل التنبيه', 'Alert dismissed')
          );
        },
        onError: (error) =>
          setNotice(
            (error as { status?: number }).status === 409
              ? copy(
                  'تغيّرت الأرقام. راجع الاقتراح المحدّث.',
                  'The figures changed. Review the refreshed suggestion.'
                )
              : copy(
                  'تعذّر تأكيد العملية. حدّث الأرقام قبل المحاولة.',
                  'Could not confirm the change. Refresh before retrying.'
                )
          )
      }
    );
  }
  return (
    <View style={{ gap: 8 }}>
      {budget.name ? (
        <StyledText variant="subtitle">{budget.name}</StyledText>
      ) : null}
      {notice ? (
        <StyledText accessibilityRole="alert">{notice}</StyledText>
      ) : null}
      {applied &&
      applied.amount != null &&
      applied.overrun != null &&
      !masked ? (
        <StyledText>
          {copy(
            'التجاوز المتوقع بعد النقل حوالي ',
            'Estimated overspend after the move: '
          ) + approximate(Math.max(0, applied.overrun - applied.amount))}
        </StyledText>
      ) : null}
      {change.isPending ? (
        <StyledText accessibilityRole="alert">
          {copy('جاري تأكيد العملية…', 'Confirming your change…')}
        </StyledText>
      ) : null}
      {focus && !notice && !alerts.some((a) => a.id === focus) ? (
        <StyledText>
          {copy('التنبيه هذا انتهى', 'This alert is no longer active')}
        </StyledText>
      ) : null}
      {alert && category ? (
        <SurfaceCard style={{ gap: 8 }}>
          <StyledText variant="subtitle">
            {copy('تنبيه ميزانية ', 'Budget alert · ') + name(category)}
          </StyledText>
          <StyledText>
            {money(category.spent)} / {money(category.limit)}
            {' · ' + Math.round((category.spent * 100) / category.limit) + '%'}
          </StyledText>
          <StyledText>
            {query.data.salaryDays == null
              ? copy(
                  'الأيام الباقية على نهاية الفترة: ',
                  'Days left in the budget period: '
                ) + alert.daysLeft
              : copy('الأيام الباقية على الراتب: ', 'Days until payday: ') +
                query.data.salaryDays}
          </StyledText>
          {alert.overrun !== null && alert.overrun > 0 ? (
            <StyledText>
              {copy(
                'بنفس معدل الصرف، التجاوز المتوقع حوالي ',
                'At this pace, estimated overspend is '
              ) + approximate(alert.overrun)}
            </StyledText>
          ) : null}
          {category.partial ? (
            <StyledText>
              {copy('بيانات الصرف غير مكتملة', 'Spending data is incomplete')}
            </StyledText>
          ) : null}
          {donor && alert.amount !== null ? (
            <>
              <StyledText>
                {copy('انقل من ', 'Move from ') +
                  name(donor) +
                  (' · ' + Math.round((donor.spent * 100) / donor.limit) + '%')}
              </StyledText>
              <StyledText>
                {copy('بعد النقل: ', 'After moving: ') +
                  name(category) +
                  ' ' +
                  money(category.limit + alert.amount) +
                  ' · ' +
                  name(donor) +
                  ' ' +
                  money(donor.limit - alert.amount)}
              </StyledText>
              <ActionButton
                label={
                  masked
                    ? copy(
                        'اكشف المبالغ لمراجعة النقل',
                        'Reveal amounts to review the move'
                      )
                    : copy('انقل ', 'Move ') + money(alert.amount)
                }
                disabled={busy}
                onPress={() => (masked ? reveal() : act('apply'))}
              />
              <ActionButton
                variant="quiet"
                disabled={busy || masked}
                label={copy('غيّر المبلغ أو المصدر', 'Change amount or source')}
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
            </>
          ) : (
            <>
              <StyledText>
                {category.partial
                  ? copy('تعذّر تقدير النقل', 'No reliable transfer estimate')
                  : alert.overrun === null
                    ? copy(
                        'نحتاج ثلاثة أيام مكتملة لتقدير الصرف',
                        'Three completed days are needed to estimate spending'
                      )
                    : copy(
                        'ما فيه اقتراح نقل مناسب حاليًا',
                        'No suitable transfer is available right now'
                      )}
              </StyledText>
              <ActionButton
                variant="quiet"
                label={copy('تعديل الميزانية', 'Edit budget')}
                onPress={() => router.push(`/budgets/edit/${budget.id}`)}
              />
            </>
          )}
          <ActionButton
            variant="secondary"
            disabled={busy}
            label={copy('تجاهل', 'Dismiss')}
            onPress={() => act('dismiss')}
          />
        </SurfaceCard>
      ) : null}
      {alerts
        .filter((a) => a.id !== alert?.id)
        .map((a) => {
          const target = items.find((i) => i.categoryId === a.categoryId);
          return target ? (
            <ActionButton
              key={a.id}
              variant="quiet"
              label={copy('تنبيه ', 'Alert · ') + name(target)}
              onPress={() => select(a.id)}
            />
          ) : null;
        })}
      {items.map((item) => (
        <View key={item.categoryId} style={{ gap: 4 }}>
          <StyledText>
            {name(item)} · {money(item.spent)} / {money(item.limit)}
          </StyledText>
          {item.limit > 0 ? (
            <View
              style={{
                height: 5,
                backgroundColor: theme.colors.borders.subtle
              }}
            >
              <View
                style={{
                  height: 5,
                  width: `${Math.min(100, Math.max(0, (item.spent * 100) / item.limit))}%`,
                  backgroundColor: theme.colors.primary
                }}
              />
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}
