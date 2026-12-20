import React from 'react';
import { Platform, Text } from 'react-native';
import {
  act,
  fireEvent,
  renderRouter,
  screen,
  waitFor
} from 'expo-router/testing-library';
import { router, Stack } from 'expo-router';

import RootLayout from '@app/_layout';
import AppEntry from '@app/index';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { authenticatedSession } from '@/test-utils/app-shell-fixtures';
import { completeAuthenticatedSession } from '@/features/auth/session-controller';
import { useStartupReady } from '@/design-system/components/feedback/StartupLoadingBoundary';
import {
  InitialHomeLoadingBoundary,
  useInitialHomeReadiness
} from './InitialHomeLoadingBoundary';

jest.unmock('expo-router');
// The pre-hydrated authenticated sessions below already own their storage.
jest.mock('@/storage/database', () => ({
  ...jest.requireActual('@/storage/database'),
  isDatabaseOwnerUnbound: () => false
}));
jest.unmock('@react-navigation/native');
let mockInitialFontsReady = true;
let mockReleaseFonts = () => {};
jest.mock('@/design-system/typography', () => ({
  FontGate: ({ children }: { children: React.ReactNode }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const { Text } = jest.requireActual('react-native');
    const [ready, setReady] = React.useState(mockInitialFontsReady);
    mockReleaseFonts = () => setReady(true);
    return ready ? children : <Text>Pending local fonts</Text>;
  }
}));
jest.mock('@/state/FoundationProviders', () => {
  const { QueryClient, QueryClientProvider } = jest.requireActual(
    '@tanstack/react-query'
  );
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, retry: false } }
  });
  return {
    FoundationProviders: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  };
});
jest.mock('@/services/live/clerk-provider', () => ({
  MobileIdentityProvider: ({ children }: { children: React.ReactNode }) =>
    children,
  useLiveClerkSessionKey: () => 'session-bootstrap'
}));
jest.mock('@/services/live/clerk-context', () => ({
  useLiveIdentityStatus: () => ({ status: 'ready' })
}));
jest.mock('@/features/security/AppPrivacyGate', () => ({
  AppPrivacyGate: ({ children }: { children: React.ReactNode }) => children
}));
const mockConsumeLaunchNotification = jest.fn();
jest.mock('./ProtectedRouteGate', () => ({
  ...jest.requireActual('./ProtectedRouteGate'),
  NotificationResponseRuntime: () => {
    const React = jest.requireActual<typeof import('react')>('react');
    React.useEffect(() => { mockConsumeLaunchNotification(); }, []);
    return null;
  }
}));
const mockRestoreSession = jest.fn();
const mockGetProfileSetup = jest.fn();

function ReadyHomeDestination() {
  useStartupReady(true);
  return <Text>Home destination</Text>;
}
jest.mock('@/features/auth/auth-flow', () => ({
  authService: {
    restoreSession: () => mockRestoreSession(),
    touchActivity: jest.fn(async () => undefined)
  }
}));
jest.mock('@/services/mocks/subscription-settings-service', () => ({
  settingsService: { getProfileSetup: () => mockGetProfileSetup() }
}));
jest.mock('@/services/live/core-finance-service', () => ({
  synchronizeLiveCoreFinance: jest.fn(async () => undefined)
}));
jest.mock('@/services/platform-operations-service', () => ({
  refreshPlatformOperations: jest.fn(async () => undefined)
}));
jest.mock('@/services/automatic-tracking-coordinator', () => ({
  syncAutomaticTracking: jest.fn(async () => undefined)
}));
jest.mock('@/services/live/engagement-service', () => ({
  ensureLivePushDeviceRegistration: jest.fn(async () => undefined)
}));
jest.mock('@/services/engagement-service', () => ({ notificationService: {} }));
jest.mock('@/services/platform/phone-notification-service', () => ({
  phoneNotificationService: {}
}));

afterEach(() => {
  mockInitialFontsReady = true;
  jest.useRealTimers();
  jest.restoreAllMocks();
  delete process.env.EXPO_PUBLIC_CLIENT_MODE;
});

test.each(['fonts', 'local'] as const)(
  'overlaps local hydration with fonts and admits Home once after both complete (%s first)',
  async (first) => {
    process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
    useAppShellStore.getState().reset();
    usePreferenceStore.setState({
      hydrated: true,
      firstLaunchOnboardingCompleted: true
    });
    mockInitialFontsReady = false;
    const originalHydrate = useAppShellStore.getState().hydrate;
    let finishLocal!: () => void;
    const hydrate = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finishLocal = () => {
            useAppShellStore.setState({
              hydrated: true,
              session: {
                ...authenticatedSession,
                expiresAt: Date.now() + 60_000
              },
              profileSetupStatus: 'complete'
            });
            resolve();
          };
        })
    );
    useAppShellStore.setState({ hydrate });
    mockRestoreSession.mockResolvedValue({
      ...authenticatedSession,
      expiresAt: Date.now() + 60_000
    });
    mockGetProfileSetup.mockResolvedValue({
      complete: true,
      profile: { currency: 'SAR' }
    });
    const result = renderRouter({
      _layout: RootLayout,
      index: AppEntry,
      '(tabs)/home': ReadyHomeDestination
    });
    try {
      await act(async () => {});
      expect(hydrate).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Home destination')).toBeNull();
      await act(async () => {
        if (first === 'fonts') mockReleaseFonts();
        else finishLocal();
      });
      await act(async () => {});
      expect(hydrate).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Home destination')).toBeNull();
      await act(async () => {
        if (first === 'fonts') finishLocal();
        else mockReleaseFonts();
      });
      await waitFor(() =>
        expect(screen.getByText('Home destination')).toBeOnTheScreen()
      );
      expect(result.getPathname()).toBe('/home');
      expect(hydrate).toHaveBeenCalledTimes(1);
    } finally {
      result.unmount();
      useAppShellStore.setState({ hydrate: originalHydrate });
    }
  }
);

test('Android opens the retained budget notification after the cold entry redirect', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
  useAppShellStore.getState().reset();
  const session = { ...authenticatedSession, expiresAt: Date.now() + 60_000 };
  let releaseProfile!: (value: { complete: boolean; profile: { currency: string } }) => void;
  mockRestoreSession.mockResolvedValue(session);
  mockGetProfileSetup.mockImplementation(() => new Promise(resolve => { releaseProfile = resolve; }));
  useAppShellStore.setState({ hydrated: true, session, profileSetupStatus: 'loading' });
  usePreferenceStore.setState({ hydrated: true, firstLaunchOnboardingCompleted: true });
  mockConsumeLaunchNotification.mockClear().mockImplementationOnce(() =>
    router.push('/budgets?budgetId=selected&alertId=latest')
  );
  const result = renderRouter({
    _layout: RootLayout,
    index: AppEntry,
    '(tabs)/home': ReadyHomeDestination,
    budgets: () => <Text>Selected budget alert</Text>
  });
  try {
    await act(async () => {});
    expect(mockConsumeLaunchNotification).not.toHaveBeenCalled();
    await waitFor(() => expect(releaseProfile).toBeDefined());
    await act(async () => releaseProfile({ complete: true, profile: { currency: 'SAR' } }));
    await waitFor(() => expect(screen.getByText('Selected budget alert')).toBeOnTheScreen());
    expect(result.getPathname()).toBe('/budgets');
    expect(result.getSearchParams()).toMatchObject({ budgetId: 'selected', alertId: 'latest' });
    expect(mockConsumeLaunchNotification).toHaveBeenCalledTimes(1);
  } finally {
    result.unmount();
    mockConsumeLaunchNotification.mockReset();
  }
});

test.each([false, true])(
  'the installed navigator settles authenticated bootstrap (complete=%s) without repeating it',
  async (complete) => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, 'OS', 'android');
    process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
    useAppShellStore.getState().reset();
    const session = { ...authenticatedSession, userId: 'user_live_bootstrap' };
    mockRestoreSession.mockResolvedValue(session);
    mockGetProfileSetup.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(
            () => resolve({ complete, profile: { currency: 'SAR' } }),
            100
          );
        })
    );
    useAppShellStore.setState({
      hydrated: true,
      session,
      profileSetupStatus: 'loading',
      setPendingDestination: jest.fn(async () => undefined)
    });
    usePreferenceStore.setState({
      hydrated: true,
      firstLaunchOnboardingCompleted: true
    });
    const result = renderRouter({
      _layout: RootLayout,
      index: AppEntry,
      '(onboarding)/profile-setup': () => (
        <Text>Profile Setup destination</Text>
      ),
      '(tabs)/home': ReadyHomeDestination,
      '(tabs)/reports': () => <Text>Reports destination</Text>
    });
    const label = complete ? 'Home destination' : 'Profile Setup destination';
    const path = complete ? '/home' : '/profile-setup';
    await waitFor(() => expect(screen.getByText(label)).toBeOnTheScreen());
    expect(result.getPathname()).toBe(path);
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    expect(screen.getByText(label)).toBeOnTheScreen();
    expect(result.getPathname()).toBe(path);
    expect(mockGetProfileSetup).toHaveBeenCalledTimes(1);
    if (complete) {
      await act(async () => router.navigate('/(tabs)/reports'));
      expect(screen.getByText('Reports destination')).toBeOnTheScreen();
      expect(screen.queryByTestId('startup-loading')).toBeNull();
      await act(async () => router.navigate('/(tabs)/home'));
      expect(screen.getByText('Home destination')).toBeOnTheScreen();
      expect(screen.queryByTestId('startup-loading')).toBeNull();
      expect(mockGetProfileSetup).toHaveBeenCalledTimes(1);
    }
  }
);

test('Google completion returns to the installed root route rather than an unmatched index URL', async () => {
  process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
  const session = { ...authenticatedSession, userId: 'user_live_bootstrap' };
  useAppShellStore.setState({ session, profileSetupStatus: 'loading' });
  const result = renderRouter(
    {
      _layout: () => <Stack />,
      index: () => <Text>Bootstrap destination</Text>,
      welcome: () => <Text>Google destination</Text>
    },
    { initialUrl: '/welcome' }
  );
  await act(async () => {
    router.replace(await completeAuthenticatedSession(session));
  });
  await waitFor(() =>
    expect(screen.getByText('Bootstrap destination')).toBeOnTheScreen()
  );
  expect(result.getPathname()).toBe('/');
});

test('keeps one uninterrupted startup cover from session restoration through the first Home layout', async () => {
  process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
  useAppShellStore.getState().reset();
  mockRestoreSession.mockReturnValue(new Promise(() => undefined));
  usePreferenceStore.setState({
    hydrated: true,
    firstLaunchOnboardingCompleted: true
  });
  let finishHome!: () => void;
  function HomeContent() {
    const [ready, setReady] = React.useState(false);
    finishHome = () => setReady(true);
    useInitialHomeReadiness('home', ready ? 'ready' : 'pending');
    useInitialHomeReadiness('header', 'ready');
    useInitialHomeReadiness('notice', 'ready');
    return <Text>Complete first Home</Text>;
  }
  const result = renderRouter({
    _layout: RootLayout,
    index: AppEntry,
    '(tabs)/home': () => (
      <InitialHomeLoadingBoundary isHome>
        <HomeContent />
      </InitialHomeLoadingBoundary>
    )
  });
  const cover = screen.getByTestId('startup-loading');
  await waitFor(() => expect(useAppShellStore.getState().hydrated).toBe(true));
  act(() =>
    useAppShellStore.setState({
      hydrated: true,
      session: authenticatedSession,
      profileSetupStatus: 'complete'
    })
  );
  await waitFor(() => expect(result.getPathname()).toBe('/home'));
  expect(screen.getAllByTestId('startup-loading')).toHaveLength(1);
  expect(screen.getByTestId('startup-loading') === cover).toBe(true);
  expect(screen.queryByText('Complete first Home')).toBeNull();
  fireEvent(
    await screen.findByTestId('initial-home-content', {
      includeHiddenElements: true
    }),
    'layout',
    {
      nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 720 } }
    }
  );
  act(() => finishHome());
  expect(screen.queryByTestId('startup-loading')).toBeNull();
  expect(screen.getByText('Complete first Home')).toBeOnTheScreen();
});
