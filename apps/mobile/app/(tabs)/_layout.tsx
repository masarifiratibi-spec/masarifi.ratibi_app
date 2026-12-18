import { beginScreenNavigation } from '@/services/platform/screen-performance';
import React from 'react';
import { Platform } from 'react-native';
import { TabActions } from '@react-navigation/native';
import { Tabs, router } from 'expo-router';

import { HomePeriodHost } from '@/features/home/HomePeriodHost';
import { WarmTransactionTab } from '@/features/shell/WarmTransactionTab';
import { AppTabs } from '@/features/shell/AppTabs';
import { ProtectedRouteGate } from '@/features/shell/ProtectedRouteGate';
import { InitialHomeLoadingBoundary } from '@/features/shell/InitialHomeLoadingBoundary';

export default function TabsLayout() {
  return (
    <ProtectedRouteGate>
      <Tabs
        detachInactiveScreens={Platform.OS === 'android' ? false : undefined}
        layout={({ children, state, navigation }) => (
          <InitialHomeLoadingBoundary
            isHome={state.routeNames[state.index] === 'home'}
          >
            <WarmTransactionTab
              initialHome={
                state.routeNames[state.index] === 'home' &&
                !state.routes.find((route) => route.name === 'transactions')?.params
              }
              navigation={navigation}
            />
            <HomePeriodHost isHome={state.routeNames[state.index] === 'home'}>
              {children}
            </HomePeriodHost>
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
                navigation.dispatch(
                  TabActions.jumpTo(route === '/(tabs)/home' ? 'home' : 'transactions')
                );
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
