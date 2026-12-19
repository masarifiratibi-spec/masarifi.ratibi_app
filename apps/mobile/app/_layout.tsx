/**
 * Root layout. Wraps every route in the foundation providers.
 */

import React, { useCallback } from 'react';
import { recordBenchmarkEvent } from '@/services/platform/benchmark-observability';
import { Stack, usePathname } from 'expo-router';
import { Platform, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

import { FontGate } from '@/design-system/typography';
import { AppPrivacyGate } from '@/features/security/AppPrivacyGate';
import {
  AppShellHydrationProvider,
  AppShellProvider
} from '@/state/AppShellProvider';
import { FoundationProviders } from '@/state/FoundationProviders';
import { useAppShellStore } from '@/state/app-shell';
import {
  NotificationResponseRuntime,
  RouteAccessProvider,
  ProtectedRouteGate
} from '@/features/shell/ProtectedRouteGate';
import { useTheme } from '@/state/theme-context';
import { MobileIdentityProvider } from '@/services/live/clerk-provider';
import { isAppLockEnabled } from '@/config/client-runtime';
import { VoiceCaptureProvider } from '@/features/voice/VoiceCaptureRuntime';
import { DevAccountDeletionRecovery } from '@/features/settings/DevAccountDeletionRecovery';
import {
  StartupLoadingBoundary,
  useStartupContentVisible,
  useStartupReady
} from '@/design-system/components/feedback/StartupLoadingBoundary';
import { usePreferenceStore } from '@/state/preferences';
import { NetworkConnectionNotice } from '@/features/shell/NetworkConnectionNotice';
import { AppUpdateNotice } from '@/features/app-update/AppUpdateNotice';
import { BankSmsNoticeRuntime } from '@/features/tracking/BankSmsNoticeRuntime';
import { StartupLoading } from '@/design-system/components/feedback/StartupLoading';
import { useOrphanBackToHome } from '@/features/shell/orphan-back';

recordBenchmarkEvent({ kind: 'startup_boundary', stage: 'module' });

export default function RootLayout() {
  const locale = usePreferenceStore((state) => state.locale);
  const themePreference = usePreferenceStore((state) => state.theme);
  const reducedMotion = usePreferenceStore((state) => state.reducedMotion);
  return (
    <MobileIdentityProvider
      recoveryFallback={
        <StartupLoading
          locale={locale}
          themePreference={themePreference}
          reducedMotion={reducedMotion}
        />
      }
    >
      <FoundationProviders>
        <StartupLoadingBoundary
          locale={locale}
          themePreference={themePreference}
          reducedMotion={reducedMotion}
        >
          <AppShellHydrationProvider>
            <FontGate>
              <AppShellProvider>
                <DevAccountDeletionRecovery />
                <VoiceCaptureProvider>
                  <RoutePrivacyGate>
                    <StartupNotificationRuntime />
                    <BankSmsNoticeRuntime />
                    <AppUpdateNotice />
                    <RootStack />
                  </RoutePrivacyGate>
                </VoiceCaptureProvider>
              </AppShellProvider>
            </FontGate>
          </AppShellHydrationProvider>
        </StartupLoadingBoundary>
        <NetworkConnectionNotice />
      </FoundationProviders>
    </MobileIdentityProvider>
  );
}

// Expo retains the launch tap until the response runtime subscribes. On Android
// the entry redirect must finish first, or it can replace the tapped budget with Home.
function StartupNotificationRuntime() {
  const visible = useStartupContentVisible();
  return Platform.OS !== 'android' || visible ? <NotificationResponseRuntime /> : null;
}

function StartupDestinationReady() {
  const pathname = usePathname();
  // Home releases after its first reads and layout; other destinations are ready on mount.
  useStartupReady(!['/', '/index', '/home'].includes(pathname));
  return null;
}

function RoutePrivacyGate({ children }: { children: React.ReactNode }) {
  const preferenceEnabled = useAppShellStore(
    (state) => state.privacyLock?.enabled === true
  );
  const appLockEnabled = isAppLockEnabled() && preferenceEnabled;
  const pathname = usePathname();
  const hidesPrivateContent =
    pathname !== '/security/unlock' && pathname !== '/app-update';
  const autoLockDuration = useAppShellStore(
    (state) => state.privacyLock?.autoLockDuration
  );
  const lockNow = useAppShellStore((state) => state.lockNow);
  const appLockStatus = useAppShellStore(
    (state) => state.privacyLock?.appLockStatus
  );
  const lockAfterMs =
    autoLockDuration === 'one_minute'
      ? 60_000
      : autoLockDuration === 'five_minutes'
        ? 300_000
        : autoLockDuration === 'fifteen_minutes'
          ? 900_000
          : null;
  const handleLock = useCallback(() => {
    void lockNow();
  }, [lockNow]);

  return (
    <AppPrivacyGate
      immediate={
        appLockEnabled &&
        autoLockDuration === 'immediate' &&
        hidesPrivateContent
      }
      lockAfterMs={appLockEnabled ? lockAfterMs : null}
      locked={
        appLockEnabled &&
        appLockStatus !== undefined &&
        appLockStatus !== 'unlocked' &&
        hidesPrivateContent
      }
      onLock={appLockEnabled ? handleLock : undefined}
    >
      {children}
    </AppPrivacyGate>
  );
}

function RootStack() {
  useOrphanBackToHome(usePathname());
  return Platform.OS === 'android' ? (
    <RouteAccessProvider>
      <RootNavigator />
    </RouteAccessProvider>
  ) : <RootNavigator />;
}

// On Android keep the previous native screen attached under these overviews.
// Keep the background opaque and explicitly hide inactive screens from touch
// and accessibility, including while the stack contains preloaded screens.
const financeOverviews = new Set([
  'accounts', 'categories', 'budgets/index', 'salary/index', 'obligations/index'
]);

function AndroidStackScreen({ children }: React.PropsWithChildren) {
  const focused = useIsFocused();
  return (
    <View
      style={{ flex: 1, opacity: focused ? 1 : 0 }}
      collapsable={false}
      pointerEvents={focused ? 'auto' : 'none'}
      importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </View>
  );
}

// The back handler follows every path, but the navigator configuration only
// depends on the theme. Subscribe to startup readiness only until the launch overlay clears.
const RootNavigator = React.memo(function RootNavigator() {
  const theme = useTheme();
  const visible = useStartupContentVisible();

  return (
    <Stack
      screenLayout={({ children, route }) => (
        <ProtectedRouteGate>
          {!visible && <StartupDestinationReady />}
          {Platform.OS === 'android' && route ? (
            <AndroidStackScreen>{children}</AndroidStackScreen>
          ) : children}
        </ProtectedRouteGate>
      )}
      screenOptions={({ route }) => ({
        contentStyle: { backgroundColor: theme.colors.surfaces.page },
        headerShown: false,
        ...(Platform.OS === 'android' ? {
          animation: 'none' as const,
          ...(financeOverviews.has(route.name) ? { presentation: 'transparentModal' as const } : {})
        } : {})
      })}
    />
  );
});
