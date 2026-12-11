import React from 'react';
import { router } from 'expo-router';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';

export function CategoryAppBar({ detail = false }: { detail?: boolean }) {
  const direction = usePreferenceStore((state) => state.direction);
  return (
    <AppBar
      variant="page"
      direction={direction}
      title={translate(detail ? 'coreFinance.categories.details' : 'coreFinance.action.categories')}
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace(detail ? '/categories' : '/(tabs)/more');
      }}
    />
  );
}
