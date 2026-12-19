import { Platform, View } from 'react-native';
import { beginScreenNavigation } from '@/services/platform/screen-performance';
import React from 'react';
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
        screenOptions={{ headerShown: false, freezeOnBlur: Platform.OS === 'android' }}
        tabBar={({ state, navigation }) => {
          const currentName = state.routeNames[state.index];
          if (currentName === 'reports') return null;
          const hidden = currentName === 'more';
          if (hidden && Platform.OS !== 'android') return null;
          const bar = (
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
          if (Platform.OS !== 'android') return bar;
          return (
            <View style={hidden ? { display: 'none' } : undefined}
              importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
              pointerEvents={hidden ? 'none' : 'auto'}>
              {bar}
            </View>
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
