import React, {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef
} from 'react';
import { Platform } from 'react-native';
import { Redirect, router, usePathname } from 'expo-router';
import { StartupLoadingStage } from '@/design-system/components/feedback/StartupLoadingBoundary';

import { resolveProtectedAccessGate } from './resolve-entry-route';
import { sanitizeReturnRoute } from './navigation-context';
import { useAppShellStore } from '@/state/app-shell';
import {
  usePreferenceStore,
  effectiveReturnRemindersEnabled
} from '@/state/preferences';
import { useLiveClerkSessionKey } from '@/services/live/clerk-provider';
import { createNotificationResponseController } from '@/features/notifications/notification-response-controller';
import { notificationService } from '@/services/engagement-service';
import { phoneNotificationService } from '@/services/platform/phone-notification-service';
import { isAppLockEnabled, isBenchmarkReadOnly } from '@/config/client-runtime';
import { isMobileAutomationEnabled } from '@/config/mobile-automation';
import { consumeGuestOnboardingReminder } from '@/services/platform/guest-onboarding-reminder';
import { DevReminderRuntime } from '@/features/notifications/DevReminderRuntime';
import { recordFirstProtectedRoute } from '@/services/platform/benchmark-observability';

function useRouteAccess() {
  const pathname = usePathname();
  const hydrated = useAppShellStore((state) => state.hydrated);
  const preferencesHydrated = usePreferenceStore((state) => state.hydrated);
  const session = useAppShellStore((state) => state.session);
  const onboarding = useAppShellStore((state) => state.onboarding);
  const pendingDestination = useAppShellStore(
    (state) => state.pendingDestination
  );
  const privacyLock = useAppShellStore((state) => state.privacyLock);
  const profileSetupStatus = useAppShellStore(
    (state) => state.profileSetupStatus
  );
  const firstLaunchOnboardingCompleted = usePreferenceStore(
    (state) => state.firstLaunchOnboardingCompleted
  );
  const setPendingDestination = useAppShellStore(
    (state) => state.setPendingDestination
  );
  const gate = resolveProtectedAccessGate({
    hydrated: hydrated && preferencesHydrated,
    firstLaunchOnboardingCompleted,
    profileSetupStatus,
    session,
    onboarding,
    pendingDestination,
    privacyLock
  });
  const destination = pathnameDestination(pathname);
  const returnDestination = sanitizeReturnRoute(destination);
  const publicReadOnlyRoute =
    pathname === '/legal' || pathname === '/app-update';

  useEffect(() => {
    if (publicReadOnlyRoute) return;
    if (
      gate &&
      returnDestination &&
      gate !== returnDestination &&
      pendingDestination !== returnDestination
    ) {
      void setPendingDestination(returnDestination);
      return;
    }
    if (!gate && returnDestination === pendingDestination) {
      void setPendingDestination(null);
    }
  }, [
    gate,
    pendingDestination,
    returnDestination,
    setPendingDestination,
    publicReadOnlyRoute
  ]);

  return React.useMemo(
    () => ({ publicReadOnlyRoute, gate, pathname, destination, hydrated, preferencesHydrated }),
    [publicReadOnlyRoute, gate, pathname, destination, hydrated, preferencesHydrated]
  );
}

type RouteAccess = ReturnType<typeof useRouteAccess>;
const SharedAccess = React.createContext<RouteAccess | null>(null);

// Expo's pathname is global, including for preloaded screens. Subscribe to
// the session and record pending destinations once, but keep redirects inside
// each screen so only its own focused navigation context can handle them.
export function RouteAccessProvider({ children }: { children: ReactNode }) {
  const access = useRouteAccess();
  return <SharedAccess.Provider value={access}>{children}</SharedAccess.Provider>;
}

export function ProtectedRouteGate({ children }: { children: ReactNode }) {
  const access = React.useContext(SharedAccess);
  return access
    ? <RouteAccessGate access={access}>{children}</RouteAccessGate>
    : <LocalRouteAccessGate>{children}</LocalRouteAccessGate>;
}

function LocalRouteAccessGate({ children }: { children: ReactNode }) {
  const access = useRouteAccess();
  return <RouteAccessGate access={access}>{children}</RouteAccessGate>;
}

function RouteAccessGate({ access, children }: { access: RouteAccess; children: ReactNode }) {
  const { publicReadOnlyRoute, gate, pathname, destination, hydrated, preferencesHydrated } = access;
  // Keep the nested navigator in the same React child slot across /legal.
  // Remounting it loses the selected document and the sign-in back stack.
  const content = (measurement: ReactNode) => (
    <>
      {measurement}
      {children}
    </>
  );
  if (publicReadOnlyRoute) return content(null);
  if (!gate && (pathname === '/auth-pending' || pathname === '/welcome')) {
    return <Redirect href="/" />;
  }

  const isLockRecovery =
    gate === '/security/unlock' && pathname === '/security/unlock';
  const isProfileSetupCurrencyPicker =
    gate === '/(onboarding)/profile-setup' && pathname === '/settings/currency';
  if (
    gate &&
    gate !== destination &&
    !isLockRecovery &&
    !isProfileSetupCurrencyPicker
  ) {
    return <Redirect href={gate} />;
  }
  if (!gate && !isAppLockEnabled() && pathname === '/security/unlock') {
    return <Redirect href="/security/settings" />;
  }
  if (!gate && pathname === '/security/unlock') {
    return Platform.OS === 'ios'
      ? <UnlockNavigationLoading />
      : <Redirect href="/(tabs)/home" />;
  }
  const canMeasureProtectedRoute =
    hydrated &&
    preferencesHydrated &&
    gate !== '/' &&
    !['/', '/index', '/auth-pending', '/welcome'].includes(pathname);
  return content(
    canMeasureProtectedRoute ? (
      <ProtectedRouteMeasurement
        category={
          pathname === '/security/unlock'
            ? 'unlock'
            : pathname === '/home'
              ? 'home'
              : 'other'
        }
      />
    ) : null
  );
}

function UnlockNavigationLoading() {
  const locale = usePreferenceStore((state) => state.locale);
  const themePreference = usePreferenceStore((state) => state.theme);
  const reducedMotion = usePreferenceStore((state) => state.reducedMotion);
  return (
    <>
      <Redirect href="/(tabs)/home" />
      <StartupLoadingStage
        locale={locale}
        themePreference={themePreference}
        reducedMotion={reducedMotion}
      />
    </>
  );
}

function ProtectedRouteMeasurement({
  category
}: {
  category: 'unlock' | 'home' | 'other';
}) {
  useLayoutEffect(() => recordFirstProtectedRoute(category), [category]);
  return null;
}

export function NotificationResponseRuntime() {
  const hydrated = useAppShellStore((state) => state.hydrated);
  const session = useAppShellStore((state) => state.session);
  const privacyLock = useAppShellStore((state) => state.privacyLock);
  const pendingUnlocks = useRef(new Set<(unlocked: boolean) => void>());
  const clerkSessionKey = useLiveClerkSessionKey();
  const remoteReady = useRef(false);
  remoteReady.current =
    isCurrentAuthenticatedSession({ hydrated, session }) &&
    Boolean(clerkSessionKey);
  const pendingRemote = useRef(new Set<(ready: boolean) => void>());
  useEffect(() => {
    if (remoteReady.current) resolvePendingUnlocks(pendingRemote.current, true);
  }, [hydrated, session, clerkSessionKey]);

  useEffect(() => {
    if (!isCurrentAuthenticatedSession({ hydrated, session })) {
      resolvePendingUnlocks(pendingUnlocks.current, false);
    } else if (
      !isAppLockEnabled() ||
      (privacyLock?.enabled && privacyLock.appLockStatus === 'unlocked')
    ) {
      resolvePendingUnlocks(pendingUnlocks.current, true);
    } else if (!privacyLock?.enabled) {
      resolvePendingUnlocks(pendingUnlocks.current, false);
    }
  }, [hydrated, privacyLock, session]);

  useEffect(() => {
    if (isBenchmarkReadOnly()) return;
    const unlocks = pendingUnlocks.current;
    const remoteWaiters = pendingRemote.current;
    void phoneNotificationService.registerCategories().catch(() => undefined);
    const controller = createNotificationResponseController({
      notificationService,
      phoneService: phoneNotificationService,
      navigate: (destination) => router.push(destination),
      waitForRemoteReady: async () =>
        remoteReady.current ||
        new Promise<boolean>((resolve) => {
          remoteWaiters.add(resolve);
        }),
      resumeOnboarding: async (cycleId) => {
        if (!isMobileAutomationEnabled()) return;
        await usePreferenceStore.getState().hydrate();
        const state = usePreferenceStore.getState();
        if (!effectiveReturnRemindersEnabled(null, state)) return;
        if (await consumeGuestOnboardingReminder(cycleId)) router.replace('/');
      },
      unlock: async () => {
        const state = useAppShellStore.getState();
        if (!isCurrentAuthenticatedSession(state)) return false;
        if (!isAppLockEnabled()) return true;
        if (!state.privacyLock?.enabled) return true;
        if (state.privacyLock.appLockStatus === 'unlocked') return true;
        const waitForVerifiedUnlock = new Promise<boolean>((resolve) => {
          unlocks.add(resolve);
        });
        void state
          .setPendingDestination('/notifications')
          .catch(() => undefined);
        router.push('/security/unlock');
        return waitForVerifiedUnlock;
      }
    });
    void controller.start();
    return () => {
      resolvePendingUnlocks(unlocks, false);
      resolvePendingUnlocks(remoteWaiters, false);
      controller.stop();
    };
  }, []);

  return <DevReminderRuntime />;
}

function isCurrentAuthenticatedSession({
  hydrated,
  session
}: Pick<ReturnType<typeof useAppShellStore.getState>, 'hydrated' | 'session'>) {
  return (
    hydrated &&
    session?.status === 'authenticated' &&
    session.expiresAt !== null &&
    session.expiresAt > Date.now()
  );
}

function resolvePendingUnlocks(
  pending: Set<(unlocked: boolean) => void>,
  unlocked: boolean
) {
  for (const resolve of pending) resolve(unlocked);
  pending.clear();
}

function pathnameDestination(pathname: string): string | null {
  const routes: Record<string, string> = {
    '/home': '/(tabs)/home',
    '/auth-pending': '/(public)/auth-pending',
    '/transactions': '/(tabs)/transactions',
    '/add': '/(tabs)/add',
    '/reports': '/(tabs)/reports',
    '/more': '/(tabs)/more',
    '/accounts': '/accounts',
    '/assistant': '/assistant',
    '/tracking': '/tracking',
    '/profile': '/profile',
    '/security/settings': '/security/settings',
    '/tracking-intro': '/(onboarding)/tracking-intro',
    '/android-sms-permission': '/(onboarding)/android-sms-permission',
    '/tracking-keywords': '/(onboarding)/tracking-keywords',
    '/tracking-preferences': '/(onboarding)/tracking-preferences',
    '/tracking-demo': '/(onboarding)/tracking-demo',
    '/ios-capture-options': '/(onboarding)/ios-capture-options',
    '/ios-automation': '/(onboarding)/ios-automation',
    '/complete': '/(onboarding)/complete',
    '/profile-setup': '/(onboarding)/profile-setup'
  };
  return routes[pathname] ?? pathname;
}
