import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { minTouchTarget, spacing, typography } from '@/design-system/tokens';
import { FormField } from '@/design-system/components/forms/FormField';
import { getCurrencyMinorUnitScale } from '@/domain/currencies';
import type { Account } from '@/domain/core-finance';
import type { SavingsGoal } from '@/domain/financial-planning';
import { normalizeLocalizedNumber } from '@/domain/localized-number';
import { parseUserAmountToMinor } from '@/domain/user-amount';
import { translate, translateDynamic } from '@/localization/i18n';
import { useTheme } from '@/state/theme-context';

import {
  QUICK_SAVE_AMOUNTS,
  quickSaveRoute,
  quickSaveSources
} from './quick-save';
import { savingsStyles as styles } from './SavingsVisuals';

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
  const { fontScale } = useWindowDimensions();
  const sources = useMemo(
    () => quickSaveSources(goal, accounts),
    [goal, accounts]
  );
  const [sourceId, setSourceId] = useState<string>();
  const source = sources.find((item) => item.id === sourceId) ?? sources[0];
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherAmount, setOtherAmount] = useState('');
  const theme = useTheme();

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

  const goalAccount = accounts.find((item) => item.id === goal.linkedAccountId);
  const plain = { color: theme.colors.content.primary };
  const quiet = { color: theme.colors.content.secondary, fontSize: 15, lineHeight: 23 };

  return (
    <SurfaceCard style={[styles.card, local.card]} testID="quick-save-card">
      <View style={local.heading}>
        <StyledText variant="subtitle">
          {translate('planning.savings.quick.title')}
        </StyledText>
        {goalAccount ? (
          <StyledText variant="caption" style={quiet} testID="quick-save-to">
            {translateDynamic('planning.savings.quick.to', {
              account: goalAccount.name
            })}
          </StyledText>
        ) : null}
      </View>
      {!source ? (
        <StyledText>{translate('planning.savings.quick.noSource')}</StyledText>
      ) : (
        <>
          <View style={local.group}>
            <StyledText variant="caption" style={quiet}>
              {translate('planning.savings.quick.from')}
            </StyledText>
            <View style={local.wrap}>
              {sources.map((item) => {
                const selected = item.id === source.id;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={item.name}
                    accessibilityState={{ selected }}
                    onPress={() => setSourceId(item.id)}
                    style={({ pressed }) => [
                      local.chip,
                      // Let each name claim its natural width before wrapping the next choice.
                      { minWidth: fontScale > 1.2 ? '100%' : '46%' },
                      {
                        borderColor: selected
                          ? theme.colors.borders.selected
                          : theme.colors.borders.strong,
                        backgroundColor: selected
                          ? theme.colors.surfaces.brandSubtle
                          : theme.colors.surfaces.card
                      },
                      pressed && local.pressed
                    ]}
                  >
                    <StyledText
                      accessible={false}
                      variant={selected ? 'subtitle' : 'body'}
                      style={[local.chipText, plain]}
                    >
                      {item.name}
                    </StyledText>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={local.group}>
            <StyledText variant="caption" style={quiet}>
              {translateDynamic('planning.savings.quick.amount', {
                currency: goal.currencyCode
              })}
            </StyledText>
            <View style={styles.row}>
              {QUICK_SAVE_AMOUNTS.map((major) => (
                <AmountChip
                  key={major}
                  testID={`quick-save-${major}`}
                  label={`+${major}`}
                  currency={goal.currencyCode}
                  onPress={() => open(major * scale)}
                />
              ))}
              <AmountChip
                testID="quick-save-other"
                label={translate('planning.savings.quick.other')}
                expanded={otherOpen}
                onPress={() => setOtherOpen(!otherOpen)}
              />
            </View>
          </View>
          {otherOpen ? (
            <View style={local.group}>
              <FormField
                label={translateDynamic('planning.savings.quick.otherAmount', {
                  currency: goal.currencyCode
                })}
                onChangeText={setOtherAmount}
                value={otherAmount}
                variant="amount"
                suffix={goal.currencyCode}
                // "Amount (currency)" is already the visible heading above.
                labelPlacement="accessibility-only"
              />
              <ActionButton
                size="large"
                testID="quick-save-other-confirm"
                label={translate('planning.savings.quick.save')}
                disabled={!otherMinor}
                onPress={() => otherMinor && open(otherMinor)}
              />
            </View>
          ) : null}
          <StyledText style={[local.hint, plain]}>
            {translate('planning.savings.quick.hint')}
          </StyledText>
        </>
      )}
    </SurfaceCard>
  );
}

/** Let long labels wrap without losing their accessible names. */
function AmountChip({
  label,
  currency,
  onPress,
  testID,
  expanded
}: {
  label: string;
  currency?: string;
  onPress: () => void;
  testID: string;
  /** Only for the button that opens the other-amount field. */
  expanded?: boolean;
}) {
  const selected = expanded === true;
  const theme = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={currency ? `${label} ${currency}` : label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={({ pressed }) => [
        local.amount,
        {
          backgroundColor: selected
            ? theme.colors.surfaces.card
            : theme.colors.surfaces.brandSubtle,
          borderColor: selected
            ? theme.colors.borders.selected
            : theme.colors.surfaces.brandSubtle
        },
        pressed && local.pressed
      ]}
    >
      <StyledText
        accessible={false}
        variant="subtitle"
        style={[local.chipText, { color: theme.colors.content.primary }]}
      >
        {label}
      </StyledText>
    </Pressable>
  );
}

const local = StyleSheet.create({
  card: { gap: spacing.md },
  heading: { gap: spacing.xs },
  hint: { fontSize: 15, lineHeight: 24 },
  group: { gap: spacing.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: minTouchTarget,
    maxWidth: '100%',
    flexGrow: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center'
  },
  // Match the body size while preserving the selected label weight.
  chipText: {
    fontSize: typography.body.fontSize,
    lineHeight: typography.body.lineHeight,
    textAlign: 'center'
  },
  amount: {
    flex: 1,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.sm,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  pressed: { opacity: 0.7 }
});
