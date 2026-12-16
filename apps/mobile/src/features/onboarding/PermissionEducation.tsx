import React, { type ReactNode } from 'react';
import { router } from 'expo-router';

import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { translate } from '@/localization/i18n';
import { OnboardingScaffold } from './OnboardingScaffold';

export function PermissionEducation({
  onEnable,
  onSkip,
  primaryLabel,
  primaryLoading,
  status,
  children
}: {
  onEnable: () => void;
  onSkip: () => void;
  primaryLabel?: string;
  primaryLoading?: boolean;
  status?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <OnboardingScaffold
      plainBody
      onPrimary={onEnable}
      onSkip={onSkip}
      primaryLoading={primaryLoading}
      primaryLabel={primaryLabel ?? translate('appShell.permission.enable')}
      title={translate('appShell.onboarding.permission.title')}
    >
      <SurfaceCard style={{ gap: 12 }}>
        <StyledText style={{ lineHeight: 26 }}>
          {translate('appShell.onboarding.permission.purpose')}
        </StyledText>
        <StyledText style={{ lineHeight: 26 }}>
          {translate('appShell.onboarding.permission.dataUse')}
        </StyledText>
        <ActionButton
          label="privacy.details"
          variant="quiet"
          onPress={() =>
            router.push({
              pathname: '/(public)/legal',
              params: { document: 'privacy' }
            })
          }
        />
      </SurfaceCard>
      {status || React.Children.toArray(children).length > 0 ? (
        <SurfaceCard style={{ gap: 12 }}>
          {status}
          {children}
        </SurfaceCard>
      ) : null}
    </OnboardingScaffold>
  );
}
