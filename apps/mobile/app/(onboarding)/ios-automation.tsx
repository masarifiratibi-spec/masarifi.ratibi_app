import React from 'react';
import { router } from 'expo-router';

import { AppIcon } from '@/design-system/icons';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { OnboardingScaffold } from '@/features/onboarding/OnboardingScaffold';
import { routeForOnboardingProgress } from '@/features/onboarding/onboarding-progress';
import { translate } from '@/localization/i18n';
import { useAppShellStore } from '@/state/app-shell';

export default function IosAutomationRoute() {
  const advanceOnboarding = useAppShellStore(
    (state) => state.advanceOnboarding
  );

  const [opened, setOpened] = React.useState(false);
  function openSetup() {
    setOpened(true);
    router.push('/capture/ios');
  }

  async function next(result: 'completed' | 'skipped') {
    const progress = await advanceOnboarding(['optional_automation'], result);
    if (progress) router.replace(routeForOnboardingProgress(progress));
  }

  return (
    <OnboardingScaffold
      groupActions
      primaryLabel={
        opened
          ? translate('appShell.onboarding.continue')
          : translate('tracking.shortcut.title')
      }
      onPrimary={opened ? () => next('completed') : openSetup}
      onSkip={() => next('skipped')}
      title={translate('tracking.bankSms.title')}
    >
      <StyledText style={{ fontSize: 17, lineHeight: 27 }}>
        {translate('tracking.ios.intro')}
      </StyledText>
      {opened && (
        <ActionButton
          variant="quiet"
          label={translate('tracking.shortcut.title')}
          onPress={openSetup}
        />
      )}
      <ActionButton
        size="large"
        icon={<AppIcon name="edit" size="sm" decorative />}
        label={translate('capture.manual')}
        onPress={() => router.push('/(tabs)/add')}
        variant="secondary"
      />
      <StyledText style={{ lineHeight: 24 }}>
        {translate('tracking.ios.later')}
      </StyledText>
    </OnboardingScaffold>
  );
}
