import React from 'react';
import { Stack } from 'expo-router';

import { ProtectedRouteGate } from '@/features/shell/ProtectedRouteGate';
import { isFixtureModeEnabled } from '@/config/demo-mode';
import DeferredSubscriptionRoute from '@/services/production/deferred-subscription-route';

export default function SubscriptionsLayout() {
  if (!isFixtureModeEnabled()) return <DeferredSubscriptionRoute />;
  return (
    <ProtectedRouteGate>
      <Stack screenOptions={{ headerShown: false }} />
    </ProtectedRouteGate>
  );
}
