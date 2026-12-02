import React from 'react';

export default function NotificationQuietHoursScreenRoute() {
  const { NotificationQuietHoursScreen } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    require('@/features/notifications/NotificationQuietHoursScreen') as typeof import('@/features/notifications/NotificationQuietHoursScreen');
  return <NotificationQuietHoursScreen />;
}
