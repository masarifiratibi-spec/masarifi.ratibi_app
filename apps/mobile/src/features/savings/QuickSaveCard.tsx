import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { FormField } from '@/design-system/components/forms/FormField';
import { getCurrencyMinorUnitScale } from '@/domain/currencies';
import type { Account } from '@/domain/core-finance';
import { localDateInTimeZone } from '@/domain/financial-period';
import type { SavingsGoal } from '@/domain/financial-planning';
import { normalizeLocalizedNumber } from '@/domain/localized-number';
import { parseUserAmountToMinor } from '@/domain/user-amount';
import {
  currentLocale,
  translate,
  translateDynamic
} from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { usePreferenceStore } from '@/state/preferences';
import { formatMinorAmount } from '@/utils/format-financial-value';

import {
  QUICK_SAVE_AMOUNTS,
  quickSaveSources,
  quickSaveToGoal,
  undoQuickSave,
  type QuickSaveReceipt
} from './quick-save';
import { usePlanningMutation } from './savings-queries';
import { SavingsSegments, savingsStyles as styles } from './SavingsVisuals';

const services = {
  finance: coreFinanceService,
  planning: financialPlanningService
};

const affectedScopes = (goalId: string) => [
  'planning',
  `planning.goal.${goalId}`,
  'accounts.balances',
  'transactions.list',
  'home.summary',
  'reports.live'
];

/** T30: one-tap deposits on the goal page, each with an undo. */
export function QuickSaveCard({
  goal,
  accounts,
  hidden
}: {
  goal: SavingsGoal;
  accounts: readonly Account[];
  hidden: boolean;
}) {
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const sources = useMemo(
    () => quickSaveSources(goal, accounts),
    [goal, accounts]
  );
  const [sourceId, setSourceId] = useState<string>();
  const source = sources.find((item) => item.id === sourceId) ?? sources[0];
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherAmount, setOtherAmount] = useState('');
  const [receipt, setReceipt] = useState<QuickSaveReceipt | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const money = (minor: number) =>
    hidden
      ? translate('planning.state.hidden')
      : `⁦${formatMinorAmount(minor, goal.currencyCode, currentLocale())}⁩`;

  const save = usePlanningMutation(async (amountMinor: number) => {
    const value = await quickSaveToGoal(
      {
        goal,
        sourceAccountId: source!.id,
        amountMinor,
        title: translateDynamic('planning.savings.quick.transferTitle', {
          goal: goal.title
        }),
        today: localDateInTimeZone(Date.now(), timeZone)
      },
      services
    );
    return { value, affectedScopes: affectedScopes(goal.id) };
  });
  const undo = usePlanningMutation(async (value: QuickSaveReceipt) => {
    await undoQuickSave(value, services);
    return { value, affectedScopes: affectedScopes(goal.id) };
  });
  const busy = save.isPending || undo.isPending;

  const deposit = (amountMinor: number) => {
    if (busy || !source) return;
    setMessage(null);
    save.mutate(amountMinor, {
      onSuccess: (result) => {
        setReceipt(result.value);
        setOtherOpen(false);
        setOtherAmount('');
        setMessage(
          translateDynamic('planning.savings.quick.done', {
            amount: money(result.value.amountMinor)
          })
        );
      },
      onError: () => setMessage(translate('planning.savings.quick.failed'))
    });
  };

  if (goal.status !== 'active') return null;

  if (!goal.linkedAccountId)
    return (
      <SurfaceCard style={styles.card} testID="quick-save-card">
        <StyledText variant="subtitle">
          {translate('planning.savings.quick.title')}
        </StyledText>
        <StyledText>
          {translate('planning.savings.quick.needsAccount')}
        </StyledText>
        <ActionButton
          label={translate('planning.savings.quick.linkAccount')}
          variant="secondary"
          onPress={() => router.push(`/savings/${goal.id}/edit`)}
        />
      </SurfaceCard>
    );

  const scale = 10 ** getCurrencyMinorUnitScale(goal.currencyCode);
  const otherMinor = parseUserAmountToMinor(
    normalizeLocalizedNumber(otherAmount),
    goal.currencyCode
  );

  return (
    <SurfaceCard style={styles.card} testID="quick-save-card">
      <StyledText variant="subtitle">
        {translate('planning.savings.quick.title')}
      </StyledText>
      {!source ? (
        <StyledText>{translate('planning.savings.quick.noSource')}</StyledText>
      ) : (
        <>
          {sources.length > 1 ? (
            <View style={{ gap: 6 }}>
              <StyledText variant="caption">
                {translate('planning.savings.quick.from')}
              </StyledText>
              <SavingsSegments
                value={source.id}
                options={sources.slice(0, 3).map((item) => ({
                  value: item.id,
                  label: item.name
                }))}
                onChange={setSourceId}
              />
            </View>
          ) : (
            <StyledText variant="caption">
              {translateDynamic('planning.savings.quick.fromOne', {
                account: source.name
              })}
            </StyledText>
          )}
          <View style={styles.row}>
            {QUICK_SAVE_AMOUNTS.map((major) => (
              <ActionButton
                key={major}
                testID={`quick-save-${major}`}
                label={`+${major}`}
                disabled={busy}
                style={styles.grow}
                onPress={() => deposit(major * scale)}
              />
            ))}
            <ActionButton
              testID="quick-save-other"
              label={translate('planning.savings.quick.other')}
              variant="secondary"
              disabled={busy}
              style={styles.grow}
              onPress={() => setOtherOpen(!otherOpen)}
            />
          </View>
          {otherOpen ? (
            <View style={{ gap: 8 }}>
              <FormField
                label={translate('planning.savings.movementAmount')}
                onChangeText={setOtherAmount}
                value={otherAmount}
                variant="amount"
                helperText={goal.currencyCode}
                editable={!busy}
              />
              <ActionButton
                testID="quick-save-other-confirm"
                label={translate('planning.savings.quick.save')}
                disabled={busy || !otherMinor}
                loading={save.isPending}
                onPress={() => otherMinor && deposit(otherMinor)}
              />
            </View>
          ) : null}
        </>
      )}
      {message ? (
        <View style={styles.detailsRow} accessibilityLiveRegion="polite">
          <StyledText style={styles.grow} accessibilityRole="alert">
            {message}
          </StyledText>
          {receipt ? (
            <ActionButton
              testID="quick-save-undo"
              label={translate('planning.savings.quick.undo')}
              variant="quiet"
              loading={undo.isPending}
              disabled={busy}
              onPress={() =>
                undo.mutate(receipt, {
                  onSuccess: () => {
                    setReceipt(null);
                    setMessage(translate('planning.savings.quick.undone'));
                  },
                  onError: () =>
                    setMessage(translate('planning.savings.quick.undoFailed'))
                })
              }
            />
          ) : null}
        </View>
      ) : null}
    </SurfaceCard>
  );
}
