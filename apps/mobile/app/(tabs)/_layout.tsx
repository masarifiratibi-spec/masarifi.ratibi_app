import { beginScreenNavigation } from '@/services/platform/screen-performance';
import React from 'react';
import { Tabs, router } from 'expo-router';

import { AppTabs } from '@/features/shell/AppTabs';
import { ProtectedRouteGate } from '@/features/shell/ProtectedRouteGate';
import { InitialHomeLoadingBoundary } from '@/features/shell/InitialHomeLoadingBoundary';

export default function TabsLayout() {
  return (
    <ProtectedRouteGate>
      <Tabs
        layout={({ children, state }) => (
          <InitialHomeLoadingBoundary
            isHome={state.routeNames[state.index] === 'home'}
          >
            {children}
          </InitialHomeLoadingBoundary>
        )}
        screenOptions={{ headerShown: false }}
        tabBar={({ state, navigation }) => {
          const currentName = state.routeNames[state.index];
          return currentName === 'reports' || currentName === 'more' ? null : (
            <AppTabs
              currentRoute={`/(tabs)/${currentName}`}
              onSelect={(route) => {
                beginScreenNavigation(route);
                if (route === '/assistant') {
                  router.navigate(route);
                  return;
                }
                navigation.jumpTo(route === '/(tabs)/home' ? 'home' : 'transactions');
              }}
            />
          );
        }}
      >
        <Tabs.Screen name="home" />
        <Tabs.Screen name="transactions" />
        <Tabs.Screen name="add" />
        <Tabs.Screen name="reports" />
        <Tabs.Screen name="more" />
      </Tabs>
    </ProtectedRouteGate>
  );
}
