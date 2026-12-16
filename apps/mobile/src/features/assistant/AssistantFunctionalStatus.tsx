import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppIcon } from '@/design-system/icons';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { leadingTextStyle } from '@/design-system/direction';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { radius, spacing } from '@/design-system/tokens';
import { translateDynamic as t } from '@/localization/i18n';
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
  const direction = usePreferenceStore((state) => state.direction);
  if (
    !error &&
    (!operation ||
      ['accepted', 'completed', 'failed'].includes(operation.phase))
  )
    return null;
  const state =
    operation?.phase === 'accepted'
      ? 'pending'
      : operation?.phase === 'failed'
        ? 'failed'
        : 'unknown';
  return (
    <View
      testID="assistant-inline-recovery"
      style={[
        styles.recovery,
        { backgroundColor: colors.surfaces.card, borderColor: colors.borders.default }
      ]}
    >
      <StyledText
        style={[styles.explanation, leadingTextStyle(direction)]}
        accessibilityLiveRegion="polite"
      >
        {t(
          error
            ? 'assistant.operation.checkFailed'
            : `assistant.operation.state.${state}`
        )}
      </StyledText>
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
  },
  explanation: { fontSize: 16, lineHeight: 28, marginBottom: spacing.sm }
});
