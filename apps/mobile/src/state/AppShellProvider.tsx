import { recordMobileForeground } from '@/services/live/mobile-activity';
import { recordBenchmarkEvent } from '@/services/platform/benchmark-observability';
import React, { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { router } from 'expo-router';
import { Alert, AppState, Linking, type AppStateStatus } from 'react-native';
import {
  configureDatabaseRecoveryListener,
  quarantineUnrecoverableDatabase
} from '@/storage/database';
import { translate } from '@/localization/i18n';

import { classifyShellLink } from '@/features/shell/deep-link-controller';
import { resolveEntryRoute } from '@/features/shell/resolve-entry-route';
import { useAppShellStore } from '@/state/app-shell';
import { useTrackingAdmission } from '@/state/tracking-admission';
import { usePreferenceStore } from '@/state/preferences';
import {
  isAccountDeletionCompletionEnabled,
  isBenchmarkReadOnly,
  resolveClientMode
} from '@/config/client-runtime';
import { prepareAccountDeletionBootstrap } from '@/services/dev-account-deletion';
import { authService } from '@/features/auth/auth-flow';
import { restoreAppShellSession } from '@/features/auth/session-controller';
import { HttpError } from '@/services/live/http-client';
import { useLiveClerkSessionKey } from '@/services/live/clerk-provider';
import { synchronizeLiveCoreFinance } from '@/services/live/core-finance-service';
import { refreshPlatformOperations } from '@/services/platform-operations-service';
import { syncAutomaticTracking } from '@/services/automatic-tracking-coordinator';
import { ensureLivePushDeviceRegistration } from '@/services/live/engagement-service';
import { getLiveClerkToken } from '@/services/live/auth-service';
import { measurePerformance } from '@/services/platform/performance-timing';

interface AppShellProviderProps {
  children: ReactNode;
  onAppStateChange?: (state: AppStateStatus) => void;
}

const LocalShellHydration = React.createContext<{
  current: Promise<void> | null;
} | null>(null);

type LiveRestoreCompletion = {
  sessionKey: string | null;
  revision: number;
  generation: object;
};
const LiveShellRestoration = React.createContext<
  LiveRestoreCompletion | null | undefined
>(undefined);

function useLocalShellDatabaseRecovery() {
  const inherited = React.useContext(LocalShellHydration);
  const recoveryOwner = useRef<string | null>(null);
  useEffect(() => {
    if (inherited) return;
    configureDatabaseRecoveryListener((ownerId) => {
      if (recoveryOwner.current === ownerId) return;
      recoveryOwner.current = ownerId;
      Alert.alert(
        translate('storageRecovery.title'),
        translate('storageRecovery.body'),
        [
          {
            text: translate('storageRecovery.cancel'),
            style: 'cancel',
            onPress: () => {
              recoveryOwner.current = null;
            }
          },
          {
            text: translate('storageRecovery.confirm'),
            onPress: () => {
              void quarantineUnrecoverableDatabase(
                ownerId,
                'PRESERVE_ENCRYPTED_ORIGINAL'
              )
                .then(() => {
                  recoveryOwner.current = null;
                  useAppShellStore.getState().retryBootstrap();
                })
                .catch(() => {
                  recoveryOwner.current = null;
                  Alert.alert(translate('storageRecovery.failed'));
                });
            }
          }
        ]
      );
    });
    return () => configureDatabaseRecoveryListener();
  }, [inherited]);
}

function useLocalShellHydrationFlight() {
  const inherited = React.useContext(LocalShellHydration);
  const own = useRef<Promise<void> | null>(null);
  const flight = inherited ?? own;
  const hydrated = useAppShellStore((state) => state.hydrated);
  const hydrate = useAppShellStore((state) => state.hydrate);
  useLocalShellDatabaseRecovery();
  useEffect(() => {
    if (!hydrated && !flight.current) {
      flight.current = hydrate();
    }
  }, [flight, hydrated, hydrate]);
  return flight;
}

function useLiveShellRestoration(localHydration: {
  current: Promise<void> | null;
}) {
  const inherited = React.useContext(LiveShellRestoration);
  const sessionKey = useLiveClerkSessionKey();
  const revision = useAppShellStore((state) => state.bootstrapRevision);
  const mode = resolveClientMode();
  const generation = React.useMemo(
    () => ({ sessionKey, revision, mode }),
    [sessionKey, revision, mode]
  );
  const queue = useRef(Promise.resolve());
  const [completed, setCompleted] =
    React.useState<LiveRestoreCompletion | null>(null);
  useEffect(() => {
    if (inherited !== undefined || mode !== 'live' || sessionKey === undefined)
      return;
    let current = true;
    queue.current = queue.current
      .catch(() => undefined)
      .then(async () => {
        await localHydration.current;
        if (!current) return;
        if (
          isAccountDeletionCompletionEnabled() &&
          !(await prepareAccountDeletionBootstrap())
        )
          return;
        if (!current) return;
        await measurePerformance('startup.restore', () =>
          restoreAppShellSession(authService, () => current)
        );
        if (current) setCompleted({ sessionKey, revision, generation });
      })
      .catch((error: unknown) => {
        if (current)
          useAppShellStore.setState({
            hydrated: true,
            profileSetupStatus:
              error instanceof HttpError && error.failureSource
                ? 'unavailable'
                : 'error'
          });
      });
    return () => {
      current = false;
    };
  }, [inherited, mode, sessionKey, revision, localHydration, generation]);
  if (inherited !== undefined) return inherited;
  // Returning to the same SDK key must not reuse completion from its older visit.
  return completed?.generation === generation ? completed : null;
}

function useTrackingAdmissionRecovery(completed: LiveRestoreCompletion | null) {
  const sessionKey = useLiveClerkSessionKey();
  const ready = useTrackingAdmission((state) => state.ready);
  const isolatedOwner = useTrackingAdmission(
    (state) => state.isolatedForOwnerId
  );
  const session = useAppShellStore((state) => state.session);
  const profileStatus = useAppShellStore((state) => state.profileSetupStatus);
  const recoveredSession = useRef<string | null>(null);
  useEffect(() => {
    if (ready) {
      recoveredSession.current = null;
      return;
    }
    if (
      !completed ||
      !sessionKey ||
      completed.sessionKey !== sessionKey ||
      isolatedOwner ||
      session?.status !== 'authenticated' ||
      profileStatus !== 'complete' ||
      recoveredSession.current === sessionKey
    )
      return;
    // Reuse authenticated bootstrap once, after its current flight has settled.
    recoveredSession.current = sessionKey;
    useAppShellStore.getState().retryBootstrap();
  }, [completed, sessionKey, ready, isolatedOwner, session, profileStatus]);
}

/** Restore identity alongside fonts; navigation and foreground writers stay below. */
export function AppShellHydrationProvider({
  children
}: {
  children: ReactNode;
}) {
  const flight = useLocalShellHydrationFlight();
  const restored = useLiveShellRestoration(flight);
  useTrackingAdmissionRecovery(restored);
  return (
    <LocalShellHydration.Provider value={flight}>
      <LiveShellRestoration.Provider value={restored}>
        {children}
      </LiveShellRestoration.Provider>
    </LocalShellHydration.Provider>
  );
}

/**
 * AppShellProvider always renders its children so the Expo Router navigator
 * mounts on the first render. The hydration/loading gate is owned by the
 * entry route (`app/index.tsx`), which stays on a loading StateView until the
 * shell is hydrated — blocking navigation to protected destinations without
 * unmounting the Stack. Returning a plain View instead of children before
 * hydration caused "Attempted to navigate before mounting the Root Layout"
 * at runtime.
 */
export function AppShellProvider({
  children,
  onAppStateChange
}: AppShellProviderProps) {
  React.useLayoutEffect(() => {
    recordBenchmarkEvent({ kind: 'startup_boundary', stage: 'shell' });
  }, []);
  const hydrated = useAppShellStore((state) => state.hydrated);
  const setPendingDestination = useAppShellStore(
    (state) => state.setPendingDestination
  );
  const liveClerkSessionKey = useLiveClerkSessionKey();
  const bootstrapRevision = useAppShellStore(
    (state) => state.bootstrapRevision
  );
  const mode = resolveClientMode();
  const localHydration = useLocalShellHydrationFlight();
  const restoredCompletion = useLiveShellRestoration(localHydration);
  const registeredPushSession = useRef<string | null>(null);
  const pushRegistrationFlight = useRef<{ sessionKey: string } | null>(null);
  const retainedDestination = useRef<string | null>(null);
  const linkRevision = useRef(0);
  const linksMounted = useRef(false);
  const session = useAppShellStore((state) => state.session);
  const onboarding = useAppShellStore((state) => state.onboarding);
  const privacyLock = useAppShellStore((state) => state.privacyLock);
  const profileSetupStatus = useAppShellStore(
    (state) => state.profileSetupStatus
  );
  const preferencesHydrated = usePreferenceStore((state) => state.hydrated);
  const firstLaunchCompleted = usePreferenceStore(
    (state) => state.firstLaunchOnboardingCompleted
  );

  const registerPushDevice = useCallback(
    (refresh = false) => {
      if (isBenchmarkReadOnly()) return;
      if (!liveClerkSessionKey || mode !== 'live') return;
      if (pushRegistrationFlight.current?.sessionKey === liveClerkSessionKey)
        return;
      if (!refresh && registeredPushSession.current === liveClerkSessionKey)
        return;
      const flight = { sessionKey: liveClerkSessionKey };
      pushRegistrationFlight.current = flight;
      void ensureLivePushDeviceRegistration({ token: getLiveClerkToken })
        .then((permission) => {
          if (
            pushRegistrationFlight.current === flight &&
            permission === 'granted'
          )
            registeredPushSession.current = flight.sessionKey;
        })
        .catch(() => undefined)
        .finally(() => {
          if (pushRegistrationFlight.current === flight)
            pushRegistrationFlight.current = null;
        });
    },
    [liveClerkSessionKey, mode]
  );

  useEffect(() => {
    if (
      mode === 'live' &&
      liveClerkSessionKey &&
      restoredCompletion?.sessionKey === liveClerkSessionKey &&
      restoredCompletion.revision === bootstrapRevision &&
      (!isAccountDeletionCompletionEnabled() ||
        useAppShellStore.getState().session?.status === 'authenticated')
    ) {
      const restored = useAppShellStore.getState();
      // A successful live profile bootstrap has just read /me as well.
      if (
        !restored.profileSetupSnapshot ||
        !['complete', 'incomplete'].includes(restored.profileSetupStatus)
      )
        void authService.touchActivity().catch(() => undefined);
      registerPushDevice();
      if (isBenchmarkReadOnly()) {
        void refreshPlatformOperations().catch(() => undefined);
        return;
      }
      void recordMobileForeground().catch(() => undefined);
      void synchronizeLiveCoreFinance().catch(() => undefined);
      void refreshPlatformOperations().catch(() => undefined);
      void syncAutomaticTracking().catch(() => undefined);
    }
  }, [
    liveClerkSessionKey,
    mode,
    bootstrapRevision,
    registerPushDevice,
    restoredCompletion
  ]);

  const retainSafeDestination = useCallback(
    async (destination: string, expectedRevision: number) => {
      const owner = useAppShellStore.getState().session?.userId;
      const isCurrent = () =>
        linksMounted.current &&
        expectedRevision === linkRevision.current &&
        owner === useAppShellStore.getState().session?.userId;
      await setPendingDestination(destination, isCurrent);
      if (!isCurrent()) return;
      const { hydrated, session, onboarding, privacyLock, profileSetupStatus } =
        useAppShellStore.getState();
      const { firstLaunchOnboardingCompleted } = usePreferenceStore.getState();
      const route = resolveEntryRoute({
        hydrated: hydrated && usePreferenceStore.getState().hydrated,
        firstLaunchOnboardingCompleted,
        profileSetupStatus,
        session,
        onboarding,
        pendingDestination: destination,
        privacyLock
      });
      // Hydration owns the entry route. Do not race its mounted loading gate.
      if (route !== '/index') router.replace(route);
      if (route === destination) retainedDestination.current = null;
    },
    [setPendingDestination]
  );

  useEffect(() => {
    linksMounted.current = true;
    const revision = linkRevision;
    const expected = revision.current;
    const receive = (url: string) => {
      const link = classifyShellLink(url);
      if (!link) return;
      const previous = retainedDestination.current;
      const current = ++revision.current;
      retainedDestination.current = link.destination;
      if (link.destination) {
        void retainSafeDestination(link.destination, current).catch(() => undefined);
      } else if (previous) {
        const owner = useAppShellStore.getState().session?.userId;
        // Expo owns this child route. Discard only the superseded root, even if its write is pending.
        void setPendingDestination(null, () => {
          const state = useAppShellStore.getState();
          return (
            linksMounted.current &&
            current === revision.current &&
            owner === state.session?.userId &&
            (!state.pendingDestination || state.pendingDestination === previous)
          );
        }).catch(() => undefined);
      }
    };
    void Linking.getInitialURL()
      .then((url) => {
        if (!linksMounted.current || expected !== revision.current) return;
        if (url) receive(url);
      })
      .catch(() => undefined);
    const linkSubscription = Linking.addEventListener('url', ({ url }) => {
      receive(url);
    });
    return () => {
      linksMounted.current = false;
      revision.current++;
      linkSubscription?.remove?.();
    };
  }, [retainSafeDestination, setPendingDestination]);

  useEffect(() => {
    if (hydrated && retainedDestination.current)
      void retainSafeDestination(
        retainedDestination.current,
        linkRevision.current
      ).catch(() => undefined);
  }, [
    hydrated,
    session?.userId,
    session?.status,
    onboarding,
    privacyLock,
    profileSetupStatus,
    preferencesHydrated,
    firstLaunchCompleted,
    retainSafeDestination
  ]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      onAppStateChange?.(state);
      if (
        state === 'active' &&
        resolveClientMode() === 'live' &&
        liveClerkSessionKey &&
        (!isAccountDeletionCompletionEnabled() ||
          useAppShellStore.getState().session?.status === 'authenticated')
      ) {
        void authService.touchActivity().catch(() => undefined);
        registerPushDevice(true);
        if (isBenchmarkReadOnly()) {
          void refreshPlatformOperations().catch(() => undefined);
          return;
        }
        void recordMobileForeground().catch(() => undefined);
        void synchronizeLiveCoreFinance().catch(() => undefined);
        void refreshPlatformOperations().catch(() => undefined);
        void syncAutomaticTracking().catch(() => undefined);
      }
    });
    return () => subscription.remove();
  }, [liveClerkSessionKey, onAppStateChange, registerPushDevice]);

  return <>{children}</>;
}
