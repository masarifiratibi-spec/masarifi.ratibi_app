import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';

import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { usePreferenceStore } from '@/state/preferences';

export function TrackingPage({ title, children }: React.PropsWithChildren<{ title: string }>) {
  const direction = usePreferenceStore((state) => state.direction);
  return (
    <View style={{ flex: 1 }}>
      <AppBar
        title={title}
        direction={direction}
        variant="page"
        onBack={() => router.canGoBack() ? router.back() : router.replace('/home')}
      />
      {children}
    </View>
  );
}
