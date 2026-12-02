import React from 'react';

export default function NotificationOtherPreferencesScreenRoute() {
  const { NotificationOtherPreferencesScreen } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    require('@/features/notifications/NotificationOtherPreferencesScreen') as typeof import('@/features/notifications/NotificationOtherPreferencesScreen');
  return <NotificationOtherPreferencesScreen />;
}
