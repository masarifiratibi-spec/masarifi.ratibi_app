import React from 'react';
import { StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { fontFamilyForLocale } from '@/design-system/typography';
import { safeMinorSum } from '@/domain/core-finance';
import { planningReason } from '@/features/financial-planning/PlanningScaffold';
import { translate, translateDynamic } from '@/localization/i18n';
import type { BudgetDetail } from '@/services/contracts/financial-planning-service';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

export type BudgetTone = 'calm' | 'warning' | 'danger';

/** The figures a budget shows everywhere: spent of limit, what is left, percent, tone. */
export function budgetProgressView(
  detail: BudgetDetail,
  amount: (minor: number) => string,
  masked = false
) {
  const item = detail.budget;
  const total = safeMinorSum(item.configuredExpenseLimitMinor, item.rolloverCreditMinor);
  const spend = detail.progress.eligibleSpendMinor;
  const remaining = detail.progress.remainingMinor;
  const percentage =
    detail.progress.percentage.status === 'available'
      ? detail.progress.percentage.value
      : null;
  const over = remaining.status === 'available' && remaining.value < 0;
  const tone: BudgetTone =
    over || (percentage ?? 0) > 100 ? 'danger' : (percentage ?? 0) >= 80 ? 'warning' : 'calm';
  return {
    tone,
    percentage,
    masked,
    spentLine: spend.status !== 'available'
      ? planningReason(spend.reason)
      : masked ? translate('planning.state.hidden') : amount(spend.value),
    limitLine:
      total === null
        ? translate('reports.state.unavailable')
        : masked ? '' : translateDynamic('planning.budget.ofLimit', { limit: amount(total) }),
    balanceLine:
      remaining.status !== 'available'
        ? planningReason(remaining.reason)
        : masked
          ? translate(over ? 'planning.budget.overHidden' : 'planning.budget.usedHidden')
          : over
          ? translateDynamic('planning.budget.over', { amount: amount(-remaining.value) })
          : translateDynamic('planning.budget.left', { amount: amount(remaining.value) }),
    percentLabel: percentage === null ? null : `${Math.round(percentage)}%`
  };
}

/** Big "spent of limit" line, progress bar, then "left" and percent. */
export function BudgetProgressSummary({
  view,
  muted = false
}: {
  view: ReturnType<typeof budgetProgressView>;
  muted?: boolean;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const isRtl = direction === 'rtl';
  const toneColor =
    view.tone === 'danger'
      ? theme.colors.status.danger
      : view.tone === 'warning'
        ? theme.colors.status.warning
        : theme.colors.primary;
  const text = {
    direction: 'ltr' as const,
    textAlign: isRtl ? ('right' as const) : ('left' as const),
    writingDirection: direction
  };
  const row = {
    direction: 'ltr' as const,
    flexDirection: isRtl ? ('row-reverse' as const) : ('row' as const)
  };

  return (
    <>
      <StyledText style={[styles.amountLine, text]}>
        <StyledText
          style={[
            view.masked ? styles.masked : styles.spent,
            { color: theme.colors.content.primary, fontFamily: fontFamilyForLocale(locale, 700) }
          ]}
        >
          {view.spentLine}
        </StyledText>
        <StyledText style={[styles.limit, { color: theme.colors.content.secondary }]}>
          {'  '}
          {view.limitLine}
        </StyledText>
      </StyledText>

      <View
        style={[
          styles.track,
          { direction: 'ltr', backgroundColor: theme.colors.surfaces.inset },
          isRtl ? styles.trackRtl : null
        ]}
      >
        <View
          style={[
            styles.fill,
            {
              backgroundColor: muted ? theme.colors.content.muted : toneColor,
              width: `${Math.min(100, Math.max(0, view.percentage ?? 0))}%`
            }
          ]}
        />
      </View>

      <View style={[styles.metaRow, row]}>
        <StyledText
          variant="caption"
          style={[
            styles.meta,
            text,
            {
              color:
                view.tone === 'danger' ? theme.colors.status.danger : theme.colors.content.secondary,
              fontFamily: fontFamilyForLocale(locale, view.tone === 'danger' ? 600 : 400)
            }
          ]}
        >
          {view.balanceLine}
        </StyledText>
        {view.percentLabel ? (
          <StyledText
            variant="caption"
            style={[
              styles.percent,
              {
                color: view.tone === 'calm' ? theme.colors.content.secondary : toneColor,
                fontFamily: fontFamilyForLocale(locale, 600)
              }
            ]}
          >
            {view.percentLabel}
          </StyledText>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  amountLine: { fontSize: 24, lineHeight: 34 },
  spent: { fontSize: 24, lineHeight: 34 },
  masked: { fontSize: 17, lineHeight: 24 },
  limit: { fontSize: 14, lineHeight: 22 },
  track: { borderRadius: 999, height: 8, overflow: 'hidden' },
  trackRtl: { alignItems: 'flex-end' },
  fill: { borderRadius: 999, height: '100%' },
  metaRow: { alignItems: 'center', gap: 12, justifyContent: 'space-between' },
  meta: { flex: 1, fontSize: 13, lineHeight: 20 },
  percent: { fontSize: 13, lineHeight: 20 }
});
