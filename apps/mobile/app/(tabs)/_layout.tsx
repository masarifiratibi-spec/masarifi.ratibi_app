import { Platform, StyleSheet, View } from 'react-native';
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
              canPrepareMore={!state.routes.find((route) => route.name === 'more')?.params}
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
          if (currentName === 'reports') return null;
          const hidden = currentName === 'more';
          if (hidden && Platform.OS !== 'android') return null;
          const origin = state.routes?.[state.index]?.params as { returnTo?: string } | undefined;
          const selected = hidden
            ? origin?.returnTo ?? '/(tabs)/home'
            : `/(tabs)/${currentName}`;
          const bar = <PrimaryBar currentRoute={selected} dispatch={navigation.dispatch} />;
          if (Platform.OS !== 'android') return bar;
          return (
            <View
              style={hidden ? styles.inactiveBar : undefined}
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

const PrimaryBar = React.memo(function PrimaryBar({ currentRoute, dispatch }: {
  currentRoute: string;
  dispatch: (action: ReturnType<typeof TabActions.jumpTo>) => void;
}) {
  return (
    <AppTabs
      currentRoute={currentRoute}
      onSelect={(route) => {
        beginScreenNavigation(route);
        if (route === '/assistant') {
          router.navigate(route);
          return;
        }
        dispatch(TabActions.jumpTo(route === '/(tabs)/home' ? 'home' : 'transactions'));
      }}
    />
  );
});

// Keep the Android bar measured while More uses the full height. Switching
// tabs can then reuse the same button layout without showing a second bar.
const styles = StyleSheet.create({
  inactiveBar: { position: 'absolute', left: 0, right: 0, bottom: 0, opacity: 0 }
});
