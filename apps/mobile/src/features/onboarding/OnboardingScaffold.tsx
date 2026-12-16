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
  return (
    <View style={styles.root}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.root}
      >
        <ScrollView
          contentContainerStyle={[styles.content, centerContent && styles.intro]}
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
        </ScrollView>
        {onPrimary || onSkip ? (
          <View style={styles.actions}>
            {onPrimary ? (
              <ActionButton
                size="large"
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
        ) : null}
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
  intro: { paddingTop: 40, gap: 16 },
  actions: { paddingHorizontal: 16, paddingBottom: 16, paddingTop: 8, gap: 8 },
  body: {
    gap: 16,
    paddingVertical: 20
  }
});
