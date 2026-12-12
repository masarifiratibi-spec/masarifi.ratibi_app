import React from 'react';
import { View } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { spacing } from '@/design-system/tokens';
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
      style={{ marginHorizontal: spacing.md, gap: spacing.sm }}
    >
      <StyledText variant="caption" accessibilityLiveRegion="polite">
        {t(
          error
            ? 'assistant.operation.checkFailed'
            : `assistant.operation.state.${state}`
        )}
      </StyledText>
      <ActionButton
        label="assistant.operation.check"
        variant="secondary"
        disabled={loading}
        onPress={onCheck}
      />
      {operation &&
      ['prepared', 'created'].includes(operation.phase) &&
      onRetry ? (
        <ActionButton
          label="assistant.operation.retrySame"
          variant="quiet"
          disabled={loading}
          onPress={onRetry}
        />
      ) : null}
    </View>
  );
}
