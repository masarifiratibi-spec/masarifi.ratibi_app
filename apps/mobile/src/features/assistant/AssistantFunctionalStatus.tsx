import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppIcon } from '@/design-system/icons';
import { ActionButton } from '@/design-system/components/ActionButton';
import { useTheme } from '@/state/theme-context';
import { radius, spacing } from '@/design-system/tokens';
import type { AssistantService } from '@/services/contracts/assistant-notifications-service';

export type AssistantAvailability = Awaited<
  ReturnType<AssistantService['getAvailability']>
>;
export type QuestionOperation = NonNullable<
  Awaited<ReturnType<NonNullable<AssistantService['readQuestionOperation']>>>
>;

/** Capability diagnostics remain internal; they never create a screen/card. */
export function assistantCapabilityState(availability?: AssistantAvailability) {
  return (
    availability?.capabilities ?? {
      directRead: 'unknown',
      provider: 'unknown',
      actions: 'unknown'
    }
  );
}

/** Compact recovery in the existing chat footer. The question itself uses the normal chat bubble. */
export function AssistantQuestionRecovery({
  operation,
  loading,
  error,
  onCheck,
  onRetry
}: {
  operation?: QuestionOperation | null;
  loading?: boolean;
  error?: boolean;
  onCheck: () => void;
  onRetry?: () => void;
}) {
  const { colors } = useTheme();
  // A failed check alone says nothing about whether a question was saved.
  if (!operation || operation.phase === 'completed' || operation.phase === 'failed')
    return null;
  if (operation.phase === 'accepted' && !error) return null;
  return (
    <View
      testID="assistant-inline-recovery"
      style={[
        styles.recovery,
        { backgroundColor: colors.surfaces.card, borderColor: colors.borders.default }
      ]}
    >
      <ActionButton
        emphasized
        size="large"
        icon={<AppIcon name="search" color={colors.textInverse} decorative />}
        label="assistant.operation.check"
        variant="primary"
        disabled={loading}
        onPress={onCheck}
      />
      {operation &&
      ['prepared', 'created'].includes(operation.phase) &&
      onRetry ? (
        <ActionButton
          size="large"
          icon={<AppIcon name="refreshPhoto" color={colors.content.primary} decorative />}
          style={{ borderColor: colors.primary }}
          labelStyle={{ color: colors.content.primary }}
          label="assistant.operation.retrySame"
          variant="secondary"
          disabled={loading}
          onPress={onRetry}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  recovery: {
    marginHorizontal: spacing.md,
    marginVertical: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.card,
    borderWidth: 1,
    gap: spacing.md
  }
});
