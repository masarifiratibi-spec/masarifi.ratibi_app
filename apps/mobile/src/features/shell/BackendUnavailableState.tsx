import React from 'react';
import { router } from 'expo-router';
import { UnavailablePage } from '@/design-system/components/feedback/UnavailablePage';

export function BackendUnavailableState({
  title,
  detail,
  icon
}: {
  title: string;
  detail?: string;
  icon?: 'card';
}) {
  return (
    <UnavailablePage
      title={title}
      detail={detail}
      icon={icon}
      onBack={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/home')}
    />
  );
}
