import React from 'react';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FirstLaunchOnboardingScreen } from '@/features/onboarding/FirstLaunchOnboardingScreen';
import { useTheme } from '@/state/theme-context';

export default function IntroductionRoute() {
  const theme = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.surfaces.page }}>
      <FirstLaunchOnboardingScreen
        replay
        onStart={() => router.dismissTo('/settings/application')}
      />
    </SafeAreaView>
  );
}
