import React, { type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View
} from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { translate } from '@/localization/i18n';

interface OnboardingScaffoldProps {
  title: string;
  plainBody?: boolean;
  groupActions?: boolean;
  centerContent?: boolean;
  children?: ReactNode;
  currentStep?: number;
  totalSteps?: number;
  primaryLabel?: string;
  onPrimary?: () => void;
  primaryDisabled?: boolean;
  primaryLoading?: boolean;
  onSkip?: () => void;
}

export function OnboardingScaffold({
  title,
  plainBody = false,
  groupActions = false,
  centerContent = false,
  children,
  currentStep,
  totalSteps,
  primaryLabel = translate('appShell.onboarding.continue'),
  onPrimary,
  primaryDisabled = false,
  primaryLoading = false,
  onSkip
}: OnboardingScaffoldProps) {
  const actions = onPrimary || onSkip ? (
    <View style={groupActions ? styles.inlineActions : styles.actions}>
      {onPrimary ? (
        <ActionButton
          size="large"
          emphasized={groupActions}
          label={primaryLabel}
          onPress={onPrimary}
          disabled={primaryDisabled}
          loading={primaryLoading}
        />
      ) : null}
      {onSkip ? (
        <ActionButton
          label={translate('appShell.onboarding.skip')}
          onPress={onSkip}
          variant="secondary"
        />
      ) : null}
    </View>
  ) : null;

  return (
    <View style={styles.root}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.root}
      >
        <ScrollView
          contentContainerStyle={[styles.content, centerContent && styles.intro, groupActions && styles.grouped]}
          keyboardShouldPersistTaps="handled"
        >
          {currentStep && totalSteps ? (
            <StyledText variant="caption">
              {translate('appShell.onboarding.progress')
                .replace('{{current}}', String(currentStep))
                .replace('{{total}}', String(totalSteps))}
            </StyledText>
          ) : null}
          <StyledText accessibilityRole="header" variant="title">{title}</StyledText>
          {plainBody ? children : children ? (
            <SurfaceCard style={styles.body}>{children}</SurfaceCard>
          ) : null}
          {groupActions ? actions : null}
        </ScrollView>
        {!groupActions ? actions : null}
      </KeyboardAvoidingView>
    </View>
  );
}
const styles = StyleSheet.create({
  root: {
    flex: 1
  },
  content: {
    gap: 24,
    flexGrow: 1,
    padding: 16
  },
  grouped: { justifyContent: 'center', gap: 16 },
  inlineActions: { gap: 10, marginTop: 8 },
  intro: { paddingTop: 40, gap: 16 },
  actions: { paddingHorizontal: 16, paddingBottom: 16, paddingTop: 8, gap: 8 },
  body: {
    gap: 16,
    paddingVertical: 20
  }
});
