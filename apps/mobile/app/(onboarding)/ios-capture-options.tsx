import React from 'react';
import { StyleSheet, View } from 'react-native';
import { usePreferenceStore } from '@/state/preferences';
import { router } from 'expo-router';

import { IconBadge } from '@/design-system/icons';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { OnboardingScaffold } from '@/features/onboarding/OnboardingScaffold';
import { routeForOnboardingProgress } from '@/features/onboarding/onboarding-progress';
import { translate } from '@/localization/i18n';
import { useAppShellStore } from '@/state/app-shell';

export default function IosCaptureOptionsRoute() {
  const direction = usePreferenceStore(state => state.direction);
  const advanceOnboarding = useAppShellStore(
    (state) => state.advanceOnboarding
  );

  async function next(result: 'completed' | 'skipped') {
    const progress = await advanceOnboarding(
      result === 'skipped'
        ? ['platform_explanation', 'capture_options', 'optional_automation']
        : ['platform_explanation', 'capture_options'],
      result
    );
    if (progress) router.replace(routeForOnboardingProgress(progress));
  }

  return (
    <OnboardingScaffold
      groupActions
      primaryLabel={translate('tracking.ios.explore')}
      onPrimary={() => next('completed')}
      onSkip={() => next('skipped')}
      title={translate('tracking.ios.title')}
    >
      <StyledText style={{ fontSize: 17, lineHeight: 27 }}>
        {translate('tracking.ios.limitation')}
      </StyledText>
      <View style={[styles.choices, { direction }]}>
        <ActionButton
          size="large"
          style={styles.option}
          icon={
            <IconBadge
              icon="edit"
              label={translate('capture.manual')}
              decorative
              shape="circle"
              size="md"
              tone="primary"
            />
          }
          label={translate('capture.manual')}
          onPress={() => router.push('/(tabs)/add')}
          variant="secondary"
        />
        <ActionButton
          size="large"
          style={styles.option}
          icon={
            <IconBadge
              icon="voice"
              label={translate('capture.voice')}
              decorative
              shape="circle"
              size="md"
              tone="accent"
            />
          }
          label={translate('capture.voice')}
          onPress={() => router.push('/assistant')}
          variant="secondary"
        />
      </View>
    </OnboardingScaffold>
  );
}

const styles = StyleSheet.create({
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  option: { flexDirection: 'column', flexBasis: 138, flexGrow: 1, paddingVertical: 16 }
});
