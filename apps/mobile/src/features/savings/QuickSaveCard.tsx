import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { FormField } from '@/design-system/components/forms/FormField';
import { getCurrencyMinorUnitScale } from '@/domain/currencies';
import type { Account } from '@/domain/core-finance';
import type { SavingsGoal } from '@/domain/financial-planning';
import { normalizeLocalizedNumber } from '@/domain/localized-number';
import { parseUserAmountToMinor } from '@/domain/user-amount';
import { translate, translateDynamic } from '@/localization/i18n';

import {
  QUICK_SAVE_AMOUNTS,
  quickSaveRoute,
  quickSaveSources
} from './quick-save';
import { SavingsSegments, savingsStyles as styles } from './SavingsVisuals';

/**
 * T30: quick amounts on the goal page. Each opens the ordinary transfer form,
 * already filled in; the goal records the transfer once it is saved there.
 */
export function QuickSaveCard({
  goal,
  accounts
}: {
  goal: SavingsGoal;
  accounts: readonly Account[];
  /** Kept for the goal page; the card shows no balances. */
  hidden?: boolean;
}) {
  const sources = useMemo(
    () => quickSaveSources(goal, accounts),
    [goal, accounts]
  );
  const [sourceId, setSourceId] = useState<string>();
  const source = sources.find((item) => item.id === sourceId) ?? sources[0];
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherAmount, setOtherAmount] = useState('');

  const open = (amountMinor: number) => {
    if (!source) return;
    router.push(
      quickSaveRoute({
        goal,
        sourceAccountId: source.id,
        amountMinor,
        title: translateDynamic('planning.savings.quick.transferTitle', {
          goal: goal.title
        })
      })
    );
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
                style={styles.grow}
                onPress={() => open(major * scale)}
              />
            ))}
            <ActionButton
              testID="quick-save-other"
              label={translate('planning.savings.quick.other')}
              variant="secondary"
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
              />
              <ActionButton
                testID="quick-save-other-confirm"
                label={translate('planning.savings.quick.save')}
                disabled={!otherMinor}
                onPress={() => otherMinor && open(otherMinor)}
              />
            </View>
          ) : null}
          <StyledText variant="caption">
            {translate('planning.savings.quick.hint')}
          </StyledText>
        </>
      )}
    </SurfaceCard>
  );
}
