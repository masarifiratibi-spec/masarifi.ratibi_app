import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { router } from 'expo-router';

import { isDemoModeEnabled } from '@/config/demo-mode';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import type { AutomaticFeedback as AutomaticFeedbackValue } from '@/domain/automatic-tracking';
import { automaticTrackingScenarios } from '@/services/mocks/automatic-tracking-fixtures';
import { AutomaticFeedback } from './AutomaticFeedback';
import { useProcessMockEvent } from './useAutomaticTracking';
import { translate } from '@/localization/i18n';

import { TrackingPage } from './TrackingPage';

export function TrackingDemoScreen() {
  return (
    <TrackingPage title={translate('tracking.demo.title')}>
      {isDemoModeEnabled() ? (
        <TrackingDemoScreenContent />
      ) : (
        <ScrollView contentContainerStyle={styles.stack}>
          <SurfaceCard>
            <View style={styles.example}>
              <StyledText variant="subtitle">{translate('tracking.guide.example')}</StyledText>
              <StyledText>{translate('tracking.guide.outcome')}</StyledText>
            </View>
          </SurfaceCard>
          <StyledText>{translate('tracking.demo.unavailable')}</StyledText>
          <ActionButton
            label={translate('tracking.guide.openSettings')}
            onPress={() => router.replace('/tracking')}
          />
        </ScrollView>
      )}
    </TrackingPage>
  );
}

function TrackingDemoScreenContent() {
  const mutation = useProcessMockEvent();
  const [feedback, setFeedback] = useState<AutomaticFeedbackValue | null>(null);
  return (
    <ScrollView contentContainerStyle={styles.stack}>
      {mutation.isError ? (
        <StyledText accessibilityRole="alert">{translate('tracking.demo.failed')}</StyledText>
      ) : null}
      <AutomaticFeedback feedback={feedback} onDone={() => setFeedback(null)} />
      {automaticTrackingScenarios.map((scenario) => (
        <SurfaceCard key={scenario.sourceFingerprint}>
          <View style={styles.example}>
            <StyledText variant="subtitle">
              {scenario.merchant ?? scenario.eventType}
            </StyledText>
            <StyledText>
              {translate('tracking.demo.confidence').replace(
                '{{value}}',
                String(scenario.confidenceBasisPoints / 100)
              )}
            </StyledText>
            <ActionButton
              size="large"
              label={translate('tracking.action.process')}
              loading={mutation.isPending}
              onPress={() => {
                setFeedback(null);
                mutation.mutate(scenario, {
                  onSuccess: (result) => setFeedback(result.feedback)
                });
              }}
            />
          </View>
        </SurfaceCard>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  example: { gap: 12 },
  stack: { gap: 16, padding: 16, paddingBottom: 32 }
});
