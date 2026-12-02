import { clearTrackingIsolation } from '@/test-utils/tracking-admission';
import React from 'react';
import {
  act,
  render,
  waitFor,
  screen,
  fireEvent
} from '@testing-library/react-native';
import { Platform, Text } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';

import {
  MobileIdentityProvider,
  getLiveClerkDisplayName,
  useLiveClerkSessionKey,
  useLiveIdentityStatus
} from './clerk-provider';
import { getClerkInstance } from '@clerk/expo';
import { rememberAppleDeletionGrant } from '../apple-deletion-authorization';
import type { LiveClerkBridge } from './auth-service';
import { assertTrackingAvailable } from '@/state/tracking-admission';

let authState = {
  getToken: jest.fn(),
  isLoaded: true,
  isSignedIn: true,
  sessionClaims: { exp: 2, iat: 1 },
  sessionId: 'session-1',
  signOut: jest.fn(),
  userId: 'user-1'
};
const mockUseAuth = jest.fn(() => authState);
const mockRegisterLiveClerkBridge = jest.fn();
const mockStartSSOFlow = jest.fn();
const mockStartAppleAuthenticationFlow = jest.fn();
const mockProviderInitialize = jest.fn();
const mockProviderMounted = { current: false };
const mockIsBenchmarkReadOnly = jest.fn(() => false);

jest.mock('expo-web-browser', () => ({
  ...jest.requireActual('expo-web-browser'), openAuthSessionAsync: jest.fn()
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { scheme: 'masarifi' } }
}));

it.each(['user-1', 'user-other', null])(
  'only returns the current authenticated owner name for %s',
  (ownerId) => {
    jest
      .mocked(getClerkInstance)
      .mockReturnValue({
        user: { id: 'user-1', fullName: 'Provider Person' }
      } as never);
    expect(getLiveClerkDisplayName(ownerId)).toBe(
      ownerId === 'user-1' ? 'Provider Person' : null
    );
  }
);

jest.mock('@clerk/expo', () => ({
  ClerkProvider: ({ children }: { children: React.ReactNode }) => {
    const React = jest.requireActual('react');
    React.useState(() => { mockProviderInitialize(mockProviderMounted.current); return true; });
    React.useEffect(() => {
      mockProviderMounted.current = true;
      return () => { mockProviderMounted.current = false; };
    }, []);
    return children;
  },
  getClerkInstance: jest.fn(),
  useAuth: () => mockUseAuth(),
  useSignIn: () => ({ signIn: {} }),
  useSignUp: () => ({ signUp: {} })
}));
jest.mock('@clerk/expo/experimental', () => ({
  useSSO: () => ({ startSSOFlow: mockStartSSOFlow })
}));
jest.mock('./apple-sign-in', () => ({
  useAppleSignIn: () => mockStartAppleAuthenticationFlow
}));
jest.mock('../apple-deletion-authorization', () => ({
  rememberAppleDeletionGrant: jest.fn().mockResolvedValue(0)
}));
jest.mock('@/config/client-runtime', () => ({
  isBenchmarkReadOnly: () => mockIsBenchmarkReadOnly?.() ?? false,
  resolveClientMode: () => 'live',
  resolveClientRuntime: () => ({
    clerkPublishableKey: 'pk_test_staging',
    mode: 'live'
  })
}));
jest.mock('./auth-service', () => ({
  registerLiveClerkBridge: (bridge: unknown) =>
    mockRegisterLiveClerkBridge(bridge)
}));

function SessionProbe() {
  useLiveClerkSessionKey();
  return null;
}

describe('native Apple sign-in', () => {
  const originalPlatform = Platform.OS;
  const storedMethods = new Map<string, string>();
  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    authState.isSignedIn = false;
    storedMethods.clear();
    jest.mocked(SecureStore.getItemAsync).mockImplementation(async (key) => storedMethods.get(key) ?? null);
    jest.mocked(SecureStore.setItemAsync).mockImplementation(async (key, value) => { storedMethods.set(key, value); });
  });
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
    jest.mocked(SecureStore.getItemAsync).mockImplementation(async () => null);
    jest.mocked(SecureStore.setItemAsync).mockImplementation(async () => undefined);
    jest.mocked(SecureStore.deleteItemAsync).mockReset().mockResolvedValue(undefined);
  });
  function appleBridge() {
    const view = render(<MobileIdentityProvider><StatusProbe /><AppleSessionKeyProbe /></MobileIdentityProvider>);
    return { view, bridge: mockRegisterLiveClerkBridge.mock.calls.at(-1)![0] as LiveClerkBridge & Required<Pick<LiveClerkBridge, 'signInWithApple'>> };
  }
  function AppleSessionKeyProbe() {
    return <Text testID="apple-session-key">{useLiveClerkSessionKey() ?? 'none'}</Text>;
  }
  function activeAppleSession(id = 'apple-session', ownerId = 'apple-owner') {
    return {
      status: 'ready', user: { id: ownerId },
      session: { id, status: 'active', lastActiveAt: new Date(1000), expireAt: new Date(4_000_000_000_000) }
    };
  }

  it('activates the Apple session before admission and restores its method after remount', async () => {
    mockStartAppleAuthenticationFlow.mockResolvedValue({
      authorizationCode: 'one-time-fixture',
      createdSessionId: 'apple-session',
      setActive: async ({ session }: { session: string }) => {
        if (session !== 'apple-session') throw new Error('wrong activated session');
        jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession() as never);
      }
    });
    const first = appleBridge();
    await act(async () => {
      await expect(first.bridge.signInWithApple()).resolves.toMatchObject({
        id: 'apple-session', userId: 'apple-owner', method: 'apple'
      });
    });
    expect(screen.getByText('ready')).toBeOnTheScreen();
    expect(rememberAppleDeletionGrant).toHaveBeenCalledWith('apple-session', 'apple-owner', 'one-time-fixture');
    first.view.unmount();
    const second = appleBridge();
    await act(async () => {
      await expect(second.bridge.getSession()).resolves.toMatchObject({ userId: 'apple-owner', method: 'apple' });
    });
    jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession('other-session', 'other-owner') as never);
    await expect(second.bridge.getSession()).resolves.toMatchObject({ userId: 'other-owner', method: 'google' });
  });

  it('returns cancellation without a session or error state', async () => {
    mockStartAppleAuthenticationFlow.mockResolvedValue({ createdSessionId: null });
    const { bridge } = appleBridge();
    await act(async () => { await expect(bridge.signInWithApple()).resolves.toBeNull(); });
    expect(screen.getByText('cancelled')).toBeOnTheScreen();
    await expect(bridge.getSession()).resolves.toBeNull();
  });

  it.each(['provider error', 'wrong active session'])(
    'rejects %s without admitting an Apple identity', async (scenario) => {
      if (scenario === 'provider error') mockStartAppleAuthenticationFlow.mockRejectedValue(new Error('provider unavailable'));
      else mockStartAppleAuthenticationFlow.mockResolvedValue({
        createdSessionId: 'apple-session',
        signUp: { status: 'missing_requirements' },
        setActive: async () => { jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession('unrelated-session') as never); }
      });
      const { bridge } = appleBridge();
      await act(async () => { await expect(bridge.signInWithApple()).rejects.toThrow(); });
      expect(screen.getByText(scenario === 'wrong active session' ? 'ready' : 'error')).toBeOnTheScreen();
      if (scenario === 'wrong active session') {
        expect(screen.getByTestId('apple-session-key')).toHaveTextContent('unrelated-session');
        await expect(bridge.getSession()).resolves.toMatchObject({ id: 'unrelated-session', method: 'google' });
      }
    }
  );

  it.each([
    { signUp: { id: 'previous-signup', status: 'missing_requirements' } },
    { signUp: { status: 'complete' }, signIn: { status: 'needs_first_factor' } },
    { signIn: undefined, signUp: undefined }
  ])('does not classify an ambiguous null SDK result using stale resources: %j', async resources => {
    mockStartAppleAuthenticationFlow.mockResolvedValue({ createdSessionId: null, ...resources });
    const { bridge } = appleBridge();
    await act(async () => { await expect(bridge.signInWithApple()).resolves.toBeNull(); });
    expect(screen.getByText('cancelled')).toBeOnTheScreen();
    expect(screen.getByTestId('apple-session-key')).toHaveTextContent('none');
  });

  it.each(['owner changed', 'installer replaced'] as const)('does not activate a native result after %s', async scenario => {
    let completeNative!: (value: unknown) => void;
    const setActive = jest.fn(async () => { jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession() as never); });
    mockStartAppleAuthenticationFlow.mockImplementation(() => new Promise(resolve => { completeNative = resolve; }));
    const first = appleBridge();
    let pending!: Promise<unknown>;
    act(() => { pending = first.bridge.signInWithApple(); });
    if (scenario === 'owner changed')
      jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession('new-session', 'new-owner') as never);
    else { first.view.unmount(); appleBridge(); }
    await act(async () => { completeNative({ createdSessionId: 'apple-session', setActive }); await expect(pending).resolves.toBeNull(); });
    expect(setActive).not.toHaveBeenCalled();
    if (scenario === 'owner changed') {
      expect(screen.getByTestId('apple-session-key')).toHaveTextContent('new-session');
      await expect(first.bridge.getSession()).resolves.toMatchObject({ id: 'new-session', userId: 'new-owner' });
    }
  });

  it('persists the session method before activation and rejects an owner change during that write', async () => {
    let finishWrite!: () => void;
    jest.mocked(SecureStore.setItemAsync).mockImplementationOnce(() => new Promise<void>(resolve => { finishWrite = resolve; }));
    const setActive = jest.fn(async () => { jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession() as never); });
    mockStartAppleAuthenticationFlow.mockResolvedValue({ createdSessionId: 'apple-session', setActive });
    const { bridge } = appleBridge();
    let pending!: Promise<unknown>;
    await act(async () => { pending = bridge.signInWithApple(); });
    expect(setActive).not.toHaveBeenCalled();
    jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession('new-session', 'new-owner') as never);
    await act(async () => { finishWrite(); await expect(pending).resolves.toBeNull(); });
    expect(setActive).not.toHaveBeenCalled();
    expect(screen.getByTestId('apple-session-key')).toHaveTextContent('new-session');
  });

  it('does not activate when method persistence fails', async () => {
    jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('metadata write unavailable'));
    const setActive = jest.fn(async () => { jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession() as never); });
    mockStartAppleAuthenticationFlow.mockResolvedValue({ createdSessionId: 'apple-session', setActive });
    const { bridge } = appleBridge();
    await act(async () => { await expect(bridge.signInWithApple()).rejects.toThrow(); });
    expect(setActive).not.toHaveBeenCalled();
    expect(screen.getByTestId('apple-session-key')).toHaveTextContent('none');
  });

  it('invalidates an outstanding Apple request as soon as sign-out starts', async () => {
    jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession() as never);
    authState.sessionId = 'apple-session';
    let completeNative!: (value: unknown) => void;
    let finishLogout!: () => void;
    mockStartAppleAuthenticationFlow.mockImplementation(() => new Promise(resolve => { completeNative = resolve; }));
    authState.signOut.mockImplementation(() => new Promise<void>(resolve => { finishLogout = resolve; }));
    const setActive = jest.fn();
    const { bridge } = appleBridge();
    let pending!: Promise<unknown>;
    let logout!: Promise<void>;
    act(() => { pending = bridge.signInWithApple(); logout = bridge.signOut({ scope: 'current', sessionId: 'apple-session' }); });
    await act(async () => { completeNative({ createdSessionId: 'replacement-session', setActive }); await expect(pending).resolves.toBeNull(); });
    expect(setActive).not.toHaveBeenCalled();
    await act(async () => { finishLogout(); await logout; });
  });

  it('does not restore a method after the SDK owner changes during its read', async () => {
    jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession() as never);
    let completeRead!: (value: string | null) => void;
    jest.mocked(SecureStore.getItemAsync).mockImplementationOnce(() => new Promise(resolve => { completeRead = resolve; }));
    const { bridge } = appleBridge();
    const pending = bridge.getSession();
    jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession('new-session', 'new-owner') as never);
    completeRead(JSON.stringify({ sessionId: 'apple-session', method: 'apple' }));
    await expect(pending).resolves.toBeNull();
    await expect(bridge.getSession()).resolves.toMatchObject({ userId: 'new-owner', method: 'google' });
  });

  it.each(['ios', 'android'] as const)('keeps valid %s SDK sessions usable when method storage cannot be read', async platform => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
    jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession() as never);
    jest.mocked(SecureStore.getItemAsync).mockRejectedValue(new Error('metadata read unavailable'));
    const { bridge } = appleBridge();
    await expect(bridge.getSession()).resolves.toMatchObject({ id: 'apple-session', userId: 'apple-owner', method: platform === 'ios' ? 'unknown' : 'google' });
    if (platform === 'android') expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
  });

  it.each(['ios', 'android'] as const)('does not turn completed %s sign-out into a metadata-cleanup failure', async platform => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
    jest.mocked(getClerkInstance).mockReturnValue(activeAppleSession() as never);
    jest.mocked(SecureStore.deleteItemAsync).mockRejectedValueOnce(new Error('metadata cleanup unavailable'));
    const { bridge } = appleBridge();
    await expect(bridge.signOut({ scope: 'current', sessionId: authState.sessionId })).resolves.toBeUndefined();
    expect(authState.signOut).toHaveBeenCalledTimes(1);
    if (platform === 'android') expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
  });

  it('does not launch a second Apple request while authentication is pending', async () => {
    let finish!: (value: { createdSessionId: null }) => void;
    mockStartAppleAuthenticationFlow.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const { bridge } = appleBridge();
    await act(async () => {
      const pending = bridge.signInWithApple();
      await expect(bridge.signInWithApple()).rejects.toThrow('appShell.auth.unavailable');
      finish({ createdSessionId: null });
      await expect(pending).resolves.toBeNull();
    });
  });

  it('refuses native Apple authentication on Android', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    const { bridge } = appleBridge();
    await expect(bridge.signInWithApple()).rejects.toThrow('appShell.auth.unavailable');
  });
});

beforeEach(() => {
  clearTrackingIsolation();
  jest.clearAllMocks();
  jest.mocked(getClerkInstance).mockReturnValue({
    status: 'ready', user: null, session: null
  } as never);
  mockProviderInitialize.mockReset();
  mockProviderMounted.current = false;
  mockIsBenchmarkReadOnly.mockReturnValue(false);
  authState = {
    getToken: jest.fn(),
    isLoaded: true,
    isSignedIn: true,
    sessionClaims: { exp: 2, iat: 1 },
    sessionId: 'session-1',
    signOut: jest.fn(),
    userId: 'user-1'
  };
});

it('blocks Tracking before child effects can use an unverified cold-start identity', () => {
  let blocked = false;
  function ColdStartProbe() {
    React.useEffect(() => {
      try { assertTrackingAvailable(); } catch { blocked = true; }
    }, []);
    return null;
  }
  render(<MobileIdentityProvider><ColdStartProbe /></MobileIdentityProvider>);
  expect(blocked).toBe(true);
});

it('starts live Tracking closed even without a mounted React provider', () => {
  jest.isolateModules(() => {
    const admission = jest.requireActual<typeof import('@/state/tracking-admission')>('@/state/tracking-admission');
    expect(() => admission.assertTrackingAvailable()).toThrow('tracking_owner_isolated');
  });
});

it('synchronizes a stable Clerk session without another state update pass', async () => {
  const rendered = render(
    <MobileIdentityProvider>
      <SessionProbe />
    </MobileIdentityProvider>
  );

  await waitFor(() => expect(mockUseAuth).toHaveBeenCalledTimes(2));
  rendered.rerender(
    <MobileIdentityProvider>
      <SessionProbe />
    </MobileIdentityProvider>
  );
  await act(async () => Promise.resolve());

  expect(mockUseAuth).toHaveBeenCalledTimes(3);
  expect(mockRegisterLiveClerkBridge).toHaveBeenCalledTimes(1);
});

it('reinstalls the bridge once when the Clerk session identity changes', async () => {
  const rendered = render(
    <MobileIdentityProvider>
      <SessionProbe />
    </MobileIdentityProvider>
  );
  await waitFor(() =>
    expect(mockRegisterLiveClerkBridge).toHaveBeenCalledTimes(1)
  );

  authState = { ...authState, sessionId: 'session-2' };
  rendered.rerender(
    <MobileIdentityProvider>
      <SessionProbe />
    </MobileIdentityProvider>
  );
  await waitFor(() =>
    expect(mockRegisterLiveClerkBridge).toHaveBeenCalledTimes(2)
  );

  rendered.rerender(
    <MobileIdentityProvider>
      <SessionProbe />
    </MobileIdentityProvider>
  );
  await act(async () => Promise.resolve());
  expect(mockRegisterLiveClerkBridge).toHaveBeenCalledTimes(2);
});

it('restores the active Clerk session expiry instead of the short-lived JWT expiry', async () => {
  jest.mocked(getClerkInstance).mockReturnValue({
    user: { id: 'user-1' },
    session: {
      id: 'session-1',
      status: 'active',
      lastActiveAt: new Date(1000),
      expireAt: new Date(4_000_000_000_000)
    }
  } as never);
  render(
    <MobileIdentityProvider>
      <SessionProbe />
    </MobileIdentityProvider>
  );
  const bridge = mockRegisterLiveClerkBridge.mock.calls.at(
    -1
  )![0] as LiveClerkBridge;
  expect(await bridge.getSession()).toMatchObject({
    expiresAt: 4_000_000_000_000
  });
});

it.each(['new', 'existing'] as const)(
  'accepts an SDK-activated %s Google session without activating it twice',
  async (kind) => {
    const setActive = jest.fn();
    const clerk = {
      user: { id: 'user-1' },
      setActive,
      session: {
        id: 'session-1',
        status: 'active',
        lastActiveAt: new Date(1000),
        expireAt: new Date(4_000_000_000_000)
      }
    };
    mockStartSSOFlow.mockImplementation(async () => {
      jest.mocked(getClerkInstance).mockReturnValue(clerk as never);
      return {
      createdSessionId: kind === 'new' ? 'session-1' : null,
      signIn: {
        status: 'complete',
        existingSession: kind === 'existing' ? { sessionId: 'session-1' } : null
      },
      authSessionResult: { type: 'success' }
      };
    });
    render(
      <MobileIdentityProvider>
        <SessionProbe />
      </MobileIdentityProvider>
    );
    const bridge = mockRegisterLiveClerkBridge.mock.calls.at(
      -1
    )![0] as LiveClerkBridge;
    let session: unknown;
    await act(async () => {
      session = await bridge.signInWithGoogle();
    });
    expect(session).toMatchObject({ id: 'session-1', userId: 'user-1' });
    expect(setActive).not.toHaveBeenCalled();
  }
);

it('resumes a verified active Google session instead of creating another sign-in', async () => {
  // 2026-11-04 primary client: another create fails with session_exists.
  jest.mocked(getClerkInstance).mockReturnValue({
    status: 'ready', user: { id: 'user-1' },
    session: {
      id: 'session-1', status: 'active',
      lastActiveAt: new Date(1000), expireAt: new Date(4_000_000_000_000)
    }
  } as never);
  mockStartSSOFlow.mockRejectedValue({ status: 400, errors: [{ code: 'session_exists' }] });
  render(<MobileIdentityProvider><StatusProbe /></MobileIdentityProvider>);
  const bridge = mockRegisterLiveClerkBridge.mock.calls.at(-1)![0] as LiveClerkBridge;
  await act(async () => {
    await expect(bridge.signInWithGoogle()).resolves.toMatchObject({
      id: 'session-1', userId: 'user-1', expiresAt: 4_000_000_000_000
    });
  });
  expect(screen.getByText('ready')).toBeOnTheScreen();
  expect(mockStartSSOFlow).not.toHaveBeenCalled();
});

it.each(['absent', 'pending', 'different session', 'different owner'])(
  'does not resume an %s identity from a session_exists error', async (scenario) => {
    const failure = { status: 400, errors: [{ code: 'session_exists' }] };
    jest.mocked(getClerkInstance).mockReturnValue({
      status: 'ready', user: scenario === 'absent' ? null : { id: scenario === 'different owner' ? 'user-other' : 'user-1' },
      session: scenario === 'absent' ? null : {
        id: scenario === 'different session' ? 'session-other' : 'session-1',
        status: scenario === 'pending' ? 'pending' : 'active',
        lastActiveAt: new Date(1000), expireAt: new Date(4_000_000_000_000)
      }
    } as never);
    mockStartSSOFlow.mockRejectedValue(failure);
    render(<MobileIdentityProvider><StatusProbe /></MobileIdentityProvider>);
    const bridge = mockRegisterLiveClerkBridge.mock.calls.at(-1)![0] as LiveClerkBridge;
    await act(async () => { await expect(bridge.signInWithGoogle()).rejects.toBe(failure); });
    expect(screen.getByText('error')).toBeOnTheScreen();
    expect(authState.signOut).not.toHaveBeenCalled();
  }
);

it.each([
  ['masarifi', 'masarifi://sso-callback'],
  ['masarifi-testing', 'masarifi-testing://sso-callback'],
  ['masarifi-dev', 'masarifi-dev://sso-callback'],
  ['masarifi-dev-privacy', 'masarifi-dev-privacy://sso-callback']
])('returns Google authentication to the installed %s app', async (scheme, redirectUrl) => {
  const config = Constants.expoConfig!;
  const previousScheme = config.scheme;
  config.scheme = scheme;
  try {
    mockStartSSOFlow.mockResolvedValue({ authSessionResult: { type: 'cancel' } });
    render(
      <MobileIdentityProvider>
        <SessionProbe />
      </MobileIdentityProvider>
    );
    const bridge = mockRegisterLiveClerkBridge.mock.calls.at(-1)![0] as LiveClerkBridge;
    await act(async () => { await bridge.signInWithGoogle(); });
    expect(mockStartSSOFlow).toHaveBeenCalledWith({ strategy: 'oauth_google', redirectUrl });
  } finally {
    config.scheme = previousScheme;
  }
});

describe('benchmark sign-in only boundary', () => {
  const owner = 'user_fixtureOwner';
  let previousOwner: string | undefined;
  let previousScheme: NonNullable<typeof Constants.expoConfig>['scheme'];
  beforeEach(() => {
    mockIsBenchmarkReadOnly.mockReturnValue(true);
    previousOwner = process.env.EXPO_PUBLIC_BENCHMARK_OWNER_ID;
    process.env.EXPO_PUBLIC_BENCHMARK_OWNER_ID = owner;
    previousScheme = Constants.expoConfig!.scheme;
    Constants.expoConfig!.scheme = 'masarifi-benchmark';
  });
  afterEach(() => {
    Constants.expoConfig!.scheme = previousScheme;
    if (previousOwner === undefined)
      delete process.env.EXPO_PUBLIC_BENCHMARK_OWNER_ID;
    else process.env.EXPO_PUBLIC_BENCHMARK_OWNER_ID = previousOwner;
  });

  function sdkFixture(verificationStatus = 'verified', sessionOwner = owner) {
    const signIn = {
      create: jest.fn(async () => ({
        firstFactorVerification: {
          externalVerificationRedirectURL: new URL(
            'https://clerk.fixture.test/oauth'
          )
        }
      })),
      reload: jest.fn(async () => ({
        status: 'complete',
        createdSessionId: 'session-existing',
        firstFactorVerification: { status: verificationStatus, error: null }
      }))
    };
    const session = {
      id: 'session-existing',
      status: 'active',
      user: { id: sessionOwner },
      lastActiveAt: new Date(1000),
      expireAt: new Date(4_000_000_000_000)
    };
    const clerk = {
      status: 'ready',
      client: { signIn, sessions: [session] },
      session: null as typeof session | null,
      user: null as { id: string } | null,
      setActive: jest.fn(async () => {
        clerk.session = session;
        clerk.user = session.user;
      })
    };
    const readSignUp = jest.fn(() => {
      throw new Error('Signup must never be read');
    });
    Object.defineProperty(clerk.client, 'signUp', { get: readSignUp });
    jest.mocked(getClerkInstance).mockReturnValue(clerk as never);
    jest.mocked(WebBrowser.openAuthSessionAsync).mockResolvedValue({
      type: 'success',
      url: 'masarifi-benchmark://sso-callback?rotating_token_nonce=fixture-nonce'
    });
    // A generic SDK flow is deliberately capable of reporting an activated session.
    mockStartSSOFlow.mockResolvedValue({
      createdSessionId: 'session-existing',
      authSessionResult: { type: 'success' }
    });
    render(
      <MobileIdentityProvider>
        <StatusProbe />
      </MobileIdentityProvider>
    );
    const bridge = mockRegisterLiveClerkBridge.mock.calls.at(
      -1
    )![0] as LiveClerkBridge;
    return { bridge, clerk, signIn, readSignUp };
  }

  it('uses only the public sign-in path before returning the actual SDK owner', async () => {
    const log = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const f = sdkFixture();
      await act(async () => {
        await expect(f.bridge.signInWithGoogle()).resolves.toMatchObject({
          id: 'session-existing',
          userId: owner
        });
      });
      expect(screen.getByText('ready')).toBeOnTheScreen();
      expect(mockStartSSOFlow).not.toHaveBeenCalled();
      expect(f.readSignUp).not.toHaveBeenCalled();
      expect(authState.getToken).not.toHaveBeenCalled();
      expect(f.signIn.reload).toHaveBeenCalledWith({
        rotatingTokenNonce: 'fixture-nonce'
      });
      expect(JSON.stringify(log.mock.calls)).not.toMatch(
        /fixture-nonce|user_fixtureOwner|sso-callback/
      );
    } finally {
      log.mockRestore();
    }
  });

  it.each(['transferable', 'wrong owner'])(
    '%s never activates or publishes an owner/token',
    async (scenario) => {
      const f = sdkFixture(
        scenario === 'transferable' ? 'transferable' : 'verified',
        scenario === 'wrong owner' ? 'user_otherOwner' : owner
      );
      await act(async () => {
        await expect(f.bridge.signInWithGoogle()).rejects.toThrow();
      });
      expect(f.clerk.setActive).not.toHaveBeenCalled();
      expect(await f.bridge.getSession()).toBeNull();
      expect(f.readSignUp).not.toHaveBeenCalled();
      expect(mockStartSSOFlow).not.toHaveBeenCalled();
      expect(authState.getToken).not.toHaveBeenCalled();
    }
  );

  it('preserves cancellation and incomplete identity statuses', async () => {
    const f = sdkFixture('transferable');
    jest
      .mocked(WebBrowser.openAuthSessionAsync)
      .mockResolvedValueOnce({ type: WebBrowser.WebBrowserResultType.CANCEL });
    await act(async () => {
      await expect(f.bridge.signInWithGoogle()).resolves.toBeNull();
    });
    expect(screen.getByText('cancelled')).toBeOnTheScreen();
    await act(async () => {
      await expect(f.bridge.signInWithGoogle()).rejects.toThrow(
        'googleAuth.incomplete'
      );
    });
    expect(screen.getByText('incomplete')).toBeOnTheScreen();
    expect(f.clerk.setActive).not.toHaveBeenCalled();
    expect(mockStartSSOFlow).not.toHaveBeenCalled();
  });
});

it('does not misclassify incomplete Google registration as cancellation', async () => {
  mockStartSSOFlow.mockResolvedValue({
    createdSessionId: null,
    signUp: { status: 'missing_requirements' },
    authSessionResult: { type: 'success' }
  });
  render(
    <MobileIdentityProvider>
      <SessionProbe />
    </MobileIdentityProvider>
  );
  const bridge = mockRegisterLiveClerkBridge.mock.calls.at(
    -1
  )![0] as LiveClerkBridge;
  await act(async () => {
    await expect(bridge.signInWithGoogle()).rejects.toThrow(
      'googleAuth.incomplete'
    );
  });
});

it('reports a development SSO rejection without exposing OAuth contents', async () => {
  const config = Constants.expoConfig!;
  const oldScheme = config.scheme;
  const oldUrl = process.env.EXPO_PUBLIC_API_URL;
  config.scheme = 'masarifi-dev';
  process.env.EXPO_PUBLIC_API_URL = 'https://api.staging.masarifiratibi.com';
  const log = jest.spyOn(console, 'info').mockImplementation(() => undefined);
  const failure = { status: 422, errors: [{ code: 'form_redirect_url_invalid', message: 'private nonce and email' }] };
  mockStartSSOFlow.mockRejectedValue(failure);
  try {
    render(<MobileIdentityProvider><StatusProbe /></MobileIdentityProvider>);
    const bridge = mockRegisterLiveClerkBridge.mock.calls.at(-1)![0] as LiveClerkBridge;
    await act(async () => { await expect(bridge.signInWithGoogle()).rejects.toBe(failure); });
    expect(screen.getByText('error')).toBeOnTheScreen();
    expect(log.mock.calls.filter(([label]) => label === 'DEV_AUTH_DIAG')).toEqual([
      ['DEV_AUTH_DIAG', expect.stringContaining('"stage":"sso_start"')],
      ['DEV_AUTH_DIAG', expect.stringContaining('"stage":"sso_failure"')]
    ]);
    const output = log.mock.calls.map((args) => args.join(' ')).join(' ');
    expect(output).toContain('form_redirect_url_invalid');
    expect(output).not.toMatch(/nonce|email|private/);
  } finally {
    log.mockRestore();
    config.scheme = oldScheme;
    process.env.EXPO_PUBLIC_API_URL = oldUrl;
  }
});

function StatusProbe() {
  const identity = useLiveIdentityStatus();
  return <Text onPress={identity.retry}>{identity.status}</Text>;
}

it('recovers an offline cold start when native Clerk is ready but React auth resources never hydrated', async () => {
  // DEF-027 physical DEV06: reconnect closed the popup but left startup loading indefinitely.
  jest.useFakeTimers();
  authState = { ...authState, isLoaded: false };
  const clerk = { status: 'ready', load: jest.fn(async () => undefined) };
  jest.mocked(getClerkInstance).mockReturnValue(clerk as never);
  mockProviderInitialize.mockImplementationOnce(() => {}).mockImplementationOnce((previousProviderMounted) => {
    // The real SDK releases its React singleton during the preceding unmount cleanup.
    if (!previousProviderMounted) authState = { ...authState, isLoaded: true };
  });
  function RecoveryProbe() {
    const identity = useLiveIdentityStatus();
    const session = useLiveClerkSessionKey();
    return <Text onPress={identity.retry}>{identity.status}:{session ?? 'unresolved'}</Text>;
  }
  try {
    render(<MobileIdentityProvider><RecoveryProbe /></MobileIdentityProvider>);
    expect(screen.getByText('loading:unresolved')).toBeOnTheScreen();
    await act(async () => { await jest.advanceTimersByTimeAsync(30_000); });
    fireEvent.press(screen.getByText('unavailable:unresolved'));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText('ready:session-1')).toBeOnTheScreen();
    expect(authState.signOut).not.toHaveBeenCalled();
  } finally { jest.useRealTimers(); }
});

it('keeps SSO progress in the identity provider across callback screen remounts and terminates cancellation', async () => {
  let finish!: (value: unknown) => void;
  mockStartSSOFlow.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const view = render(
    <MobileIdentityProvider>
      <StatusProbe />
    </MobileIdentityProvider>
  );
  const bridge = mockRegisterLiveClerkBridge.mock.calls.at(
    -1
  )![0] as LiveClerkBridge;
  let attempt!: Promise<unknown>;
  act(() => {
    attempt = bridge.signInWithGoogle();
  });
  expect(screen.getByText('sso')).toBeOnTheScreen();
  view.rerender(
    <MobileIdentityProvider>
      <StatusProbe key="callback-return" />
    </MobileIdentityProvider>
  );
  expect(screen.getByText('sso')).toBeOnTheScreen();
  await act(async () => {
    finish({ authSessionResult: { type: 'cancel' } });
    await attempt;
  });
  expect(screen.getByText('cancelled')).toBeOnTheScreen();
});

it('terminates stalled Clerk initialization with a recoverable connection state', async () => {
  jest.useFakeTimers();
  authState = { ...authState, isLoaded: false };
  jest.mocked(getClerkInstance).mockReturnValue({ status: 'loading' } as never);
  render(
    <MobileIdentityProvider>
      <StatusProbe />
    </MobileIdentityProvider>
  );
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30_000);
  });
  expect(screen.getByText('unavailable')).toBeOnTheScreen();
  jest.useRealTimers();
});

it('terminates a stalled Clerk startup Retry as well as the first attempt', async () => {
  jest.useFakeTimers();
  authState = { ...authState, isLoaded: false };
  jest.mocked(getClerkInstance).mockReturnValue({
    status: 'loading',
    load: () => new Promise(() => {})
  } as never);
  render(
    <MobileIdentityProvider>
      <StatusProbe />
    </MobileIdentityProvider>
  );
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30_000);
  });
  fireEvent.press(screen.getByText('unavailable'));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30_000);
  });
  try {
    expect(screen.getByText('unavailable')).toBeOnTheScreen();
  } finally {
    jest.useRealTimers();
  }
});

it.each(['ready', 'degraded'] as const)(
  'retries with Expo native initialization options and reports actual %s SDK status',
  async (status) => {
    authState = { ...authState, isLoaded: false };
    const clerk = {
      status: 'error',
      load: jest.fn(async () => {
        clerk.status = status;
        if (status === 'ready') authState = { ...authState, isLoaded: true };
      })
    };
    jest.mocked(getClerkInstance).mockReturnValue(clerk as never);
    render(
      <MobileIdentityProvider>
        <StatusProbe />
      </MobileIdentityProvider>
    );
    fireEvent.press(screen.getByText('error'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(clerk.load).toHaveBeenCalledWith(
      expect.objectContaining({
        standardBrowser: false,
        experimental: expect.objectContaining({
          runtimeEnvironment: 'headless'
        })
      })
    );
    expect(
      screen.getByText(status === 'ready' ? 'ready' : 'error')
    ).toBeOnTheScreen();
  }
);

it.each(['network_error', 'invalid_publishable_key'] as const)(
  'keeps %s retry failures in the appropriate recovery state',
  async (code) => {
    authState = { ...authState, isLoaded: false };
    jest.mocked(getClerkInstance).mockReturnValue({
      status: 'error',
      load: jest.fn(async () => { throw Object.assign(new Error('Clerk load failed'), { code }); })
    } as never);
    render(<MobileIdentityProvider><StatusProbe /></MobileIdentityProvider>);
    fireEvent.press(screen.getByText('error'));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText(code === 'network_error' ? 'unavailable' : 'error')).toBeOnTheScreen();
  }
);

it('keeps Google retry available when development diagnostic logging throws', async () => {
  const config = Constants.expoConfig!;
  const previousScheme = config.scheme;
  const previousUrl = process.env.EXPO_PUBLIC_API_URL;
  config.scheme = 'masarifi-dev';
  process.env.EXPO_PUBLIC_API_URL = 'https://api.staging.masarifiratibi.com';
  const log = jest.spyOn(console, 'info').mockImplementation(() => {
    throw new Error('Diagnostic sink unavailable');
  });
  mockStartSSOFlow.mockResolvedValue({ authSessionResult: { type: 'cancel' } });
  try {
    render(<MobileIdentityProvider><StatusProbe /></MobileIdentityProvider>);
    const bridge = mockRegisterLiveClerkBridge.mock.calls.at(-1)![0] as LiveClerkBridge;
    await act(async () => {
      await expect(bridge.signInWithGoogle()).resolves.toBeNull();
    });
    expect(screen.getByText('cancelled')).toBeOnTheScreen();
    await act(async () => {
      await expect(bridge.signInWithGoogle()).resolves.toBeNull();
    });
    expect(mockStartSSOFlow).toHaveBeenCalledTimes(2);
  } finally {
    log.mockRestore();
    config.scheme = previousScheme;
    process.env.EXPO_PUBLIC_API_URL = previousUrl;
  }
});

it('retains the provider failure and releases Google pending state when diagnostics fail', async () => {
  const config = Constants.expoConfig!;
  const previousScheme = config.scheme;
  const previousUrl = process.env.EXPO_PUBLIC_API_URL;
  config.scheme = 'masarifi-dev';
  process.env.EXPO_PUBLIC_API_URL = 'https://api.staging.masarifiratibi.com';
  const providerError = new Error('Provider unavailable');
  const log = jest.spyOn(console, 'info').mockImplementation(() => {
    throw new Error('Diagnostic sink unavailable');
  });
  mockStartSSOFlow.mockRejectedValueOnce(providerError)
    .mockResolvedValueOnce({ authSessionResult: { type: 'cancel' } });
  try {
    render(<MobileIdentityProvider><StatusProbe /></MobileIdentityProvider>);
    const bridge = mockRegisterLiveClerkBridge.mock.calls.at(-1)![0] as LiveClerkBridge;
    await act(async () => {
      await expect(bridge.signInWithGoogle()).rejects.toBe(providerError);
    });
    expect(screen.getByText('error')).toBeOnTheScreen();
    await act(async () => {
      await expect(bridge.signInWithGoogle()).resolves.toBeNull();
    });
    expect(mockStartSSOFlow).toHaveBeenCalledTimes(2);
    expect(screen.getByText('cancelled')).toBeOnTheScreen();
  } finally {
    log.mockRestore();
    config.scheme = previousScheme;
    process.env.EXPO_PUBLIC_API_URL = previousUrl;
  }
});
