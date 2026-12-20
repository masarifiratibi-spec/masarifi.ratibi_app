import { createMockAuthService } from '@/services/mocks/auth-service';
import { buildPreferences } from '@/domain/foundation';
import type { ProfileSetupSnapshot } from '@/domain/settings';
import type { AuthenticationSession } from '@/domain/app-shell';
import type { AuthService } from '@/services/contracts/app-shell-service';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { registerRuntimeIdentityReset } from '@/storage/runtime-user-data-reset';
import * as database from '@/storage/database';
import { loadPreferences, savePreferences } from '@/storage/secure-preferences';

import {
  completeAuthenticatedSession,
  restoreAppShellSession,
  signOutAppShellSession
} from './session-controller';
import { authenticatedSession } from '@/test-utils/app-shell-fixtures';
import { HttpError } from '@/services/live/http-client';

jest.mock('expo-secure-store', () => ({
  deleteItemAsync: jest.fn(),
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn()
}));
jest.mock('@/config/mobile-automation', () => ({
  isMobileAutomationEnabled: jest.fn(() => false)
}));
jest.mock('@/storage/local-data-reset', () => ({
  resetLocalUserData: jest.fn(async (operationId: string) => ({
    deletedRows: 0,
    operationId
  }))
}));
jest.mock('@/storage/secure-preferences', () => ({
  loadPreferences: jest.fn(),
  savePreferences: jest.fn().mockResolvedValue(undefined)
}));
jest.mock('@/services/mocks/subscription-settings-service', () => ({
  settingsService: {
    getProfileSetup: jest.fn(async () => ({ complete: true }))
  }
}));

const aedProfileSetup: ProfileSetupSnapshot = {
  complete: true,
  profile: {
    name: 'Dana',
    avatar: 'default',
    phone: '+966500000000',
    googleAccount: null,
    email: 'dana@example.com',
    country: 'AE',
    currency: 'AED',
    timeZone: 'Asia/Dubai',
    completion: ['identity', 'currency'],
    version: 1
  },
  preferences: {
    defaultCurrency: 'AED',
    language: 'ar',
    theme: 'light',
    calendar: 'gregorian',
    weekStart: 6,
    privacySettings: {},
    version: 1
  },
  onboarding: {
    step: 'complete',
    completedSteps: ['welcome', 'complete'],
    completedAt: new Date(0).toISOString(),
    version: 1
  }
};

const mockLoadPreferences = jest.mocked(loadPreferences);
const mockSavePreferences = jest.mocked(savePreferences);

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.EXPO_PUBLIC_CLIENT_MODE;
  process.env.EXPO_PUBLIC_DEMO_MODE = '1';
  mockLoadPreferences.mockResolvedValue(
    buildPreferences({ baseCurrencyCode: 'SAR' })
  );
  useAppShellStore.getState().reset();
  usePreferenceStore.setState({
    ...buildPreferences({ baseCurrencyCode: 'SAR' }),
    hydrated: true
  });
});

afterAll(() => {
  delete process.env.EXPO_PUBLIC_CLIENT_MODE;
  delete process.env.EXPO_PUBLIC_DEMO_MODE;
});

describe('session-controller', () => {
  it('repeats authentication before reading a matching live session with no database owner', async () => {
    delete process.env.EXPO_PUBLIC_DEMO_MODE;
    process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
    const session = { ...authenticatedSession, userId: 'user_offline_restore' };
    const auth = createMockAuthService();
    const previous = useAppShellStore.getState().authenticate;
    const calls: string[] = [];
    const unbound = jest.spyOn(database, 'isDatabaseOwnerUnbound').mockReturnValue(true);
    const authenticate = jest.fn(async () => {
      calls.push('authenticate');
    });
    useAppShellStore.setState({ session, authenticate, profileSetupStatus: 'error' });
    try {
      await restoreAppShellSession(
        { ...auth, restoreSession: async () => session },
        () => true,
        {
          getProfileSetup: async () => {
            calls.push('read');
            throw new HttpError('provider_unavailable', 503);
          }
        }
      );
      expect(calls).toEqual(['authenticate', 'read']);
      expect(authenticate).toHaveBeenCalledWith(session, expect.any(Function));
      expect(useAppShellStore.getState().profileSetupStatus).toBe('error');
    } finally {
      unbound.mockRestore();
      useAppShellStore.setState({ authenticate: previous });
      delete process.env.EXPO_PUBLIC_CLIENT_MODE;
      process.env.EXPO_PUBLIC_DEMO_MODE = '1';
    }
  });

  it.each([
    ['AED', 0],
    ['SAR', 1]
  ] as const)(
    'restores authoritative currency from %s with only %s automatic preference writes',
    async (currency, writes) => {
      const auth = createMockAuthService();
      await auth.signInWithGoogle();
      useAppShellStore.setState({ session: await auth.restoreSession() });
      usePreferenceStore.setState({
        baseCurrencyCode: currency,
        hydrated: true
      });
      mockSavePreferences.mockClear();
      const updates = jest.fn();
      const unsubscribe = usePreferenceStore.subscribe(updates);
      try {
        await restoreAppShellSession(auth, () => true, {
          getProfileSetup: async () => aedProfileSetup
        });
        expect(usePreferenceStore.getState().baseCurrencyCode).toBe('AED');
        expect(useAppShellStore.getState().profileSetupSnapshot).toEqual(
          aedProfileSetup
        );
        expect(mockSavePreferences).toHaveBeenCalledTimes(writes);
        expect(updates).toHaveBeenCalledTimes(writes);
        if (writes)
          expect(mockSavePreferences).toHaveBeenLastCalledWith(
            expect.objectContaining({ baseCurrencyCode: 'AED' })
          );
      } finally {
        unsubscribe();
      }
    }
  );

  it.each(['local', 'restored'] as const)(
    'keeps the already authorized same-owner %s shell readable while profile revalidation is pending',
    async (restorationState) => {
      const auth = createMockAuthService();
      await auth.signInWithGoogle();
      const remote = await auth.restoreSession();
      useAppShellStore.setState({
        session: { ...remote, restoration: restorationState },
        profileSetupStatus: 'complete',
        profileSetupSnapshot: aedProfileSetup
      });
      let requested!: () => void;
      const started = new Promise<void>((resolve) => {
        requested = resolve;
      });
      let finish!: (value: ProfileSetupSnapshot) => void;
      const restoration = restoreAppShellSession(auth, () => true, {
        getProfileSetup: () => {
          requested();
          return new Promise((resolve) => {
            finish = resolve;
          });
        }
      });
      try {
        await started;
        expect(useAppShellStore.getState().profileSetupStatus).toBe('complete');
        expect(useAppShellStore.getState().profileSetupSnapshot).toBe(
          aedProfileSetup
        );
      } finally {
        finish(aedProfileSetup);
        await restoration;
      }
    }
  );
  it.each(['server', 'network'] as const)(
    'keeps a complete local shell after a %s refresh failure without treating it as freshly synchronized',
    async (kind) => {
      const auth = createMockAuthService();
      await auth.signInWithGoogle();
      const remote = await auth.restoreSession();
      const local = { ...remote, restoration: 'local' as const };
      useAppShellStore.setState({
        session: local,
        profileSetupStatus: 'complete',
        profileSetupSnapshot: aedProfileSetup
      });
      const failure = new HttpError('provider_unavailable', 503);
      if (kind === 'network')
        Object.assign(failure, { failureSource: 'network' });
      await restoreAppShellSession(auth, () => true, {
        getProfileSetup: async () => {
          throw failure;
        }
      });
      expect(useAppShellStore.getState()).toMatchObject({
        session: local,
        profileSetupStatus: 'complete',
        profileSetupSnapshot: aedProfileSetup
      });
      expect(useAppShellStore.getState().session?.restoration).toBe('local');
    }
  );
  it('withdraws local-shell access when revalidation authoritatively denies the owner', async () => {
    const auth = createMockAuthService();
    await auth.signInWithGoogle();
    useAppShellStore.setState({
      session: { ...(await auth.restoreSession()), restoration: 'local' },
      profileSetupStatus: 'complete',
      profileSetupSnapshot: aedProfileSetup
    });
    await restoreAppShellSession(auth, () => true, {
      getProfileSetup: async () => {
        throw new HttpError('forbidden', 403);
      }
    });
    expect(useAppShellStore.getState().profileSetupStatus).toBe('error');
  });
  it.each(['network', 'timeout', 'server'] as const)(
    'keeps a recoverable %s profile failure separate from expired authentication',
    async (kind) => {
      const auth = createMockAuthService();
      await auth.signInWithGoogle();
      const failure = new HttpError('provider_unavailable', 503);
      if (kind !== 'server') Object.assign(failure, { failureSource: kind });
      await restoreAppShellSession(auth, () => true, {
        getProfileSetup: async () => {
          throw failure;
        }
      });
      expect(useAppShellStore.getState().profileSetupStatus).toBe(
        kind === 'server' ? 'error' : 'unavailable'
      );
      expect(useAppShellStore.getState().session?.status).toBe('authenticated');
      await restoreAppShellSession(auth, () => true, {
        getProfileSetup: async () => aedProfileSetup
      });
      expect(useAppShellStore.getState().profileSetupStatus).toBe('complete');
    }
  );
  it('requires Google authentication again when profile bootstrap rejects the account token', async () => {
    const auth = createMockAuthService();
    await auth.signInWithGoogle();
    await restoreAppShellSession(auth, () => true, {
      getProfileSetup: async () => {
        throw new HttpError('session_expired', 401);
      }
    });
    expect(useAppShellStore.getState().session?.status).toBe('expired');
  });
  it('retains owner-scoped state when active session metadata changes during Retry', async () => {
    process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
    const previous = { ...authenticatedSession, userId: 'user_live_retry' };
    await database.configureDatabaseOwner(previous.userId);
    useAppShellStore.setState({
      hydrated: true,
      session: previous,
      profilePromptDismissed: true
    });
    const reset = jest.fn();
    const unregister = registerRuntimeIdentityReset(reset);
    try {
      await restoreAppShellSession(
        {
          restoreSession: async () => ({
            ...previous,
            issuedAt: 42,
            expiresAt: 4_000_000_000_000
          })
        } as AuthService,
        () => true,
        { getProfileSetup: async () => aedProfileSetup }
      );
      expect(useAppShellStore.getState().profilePromptDismissed).toBe(true);
      expect(reset).not.toHaveBeenCalled();
    } finally {
      unregister();
      await database.clearDatabaseOwner();
    }
  });
  it('hands live Google completion to the provider without resetting private owner state', async () => {
    process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
    useAppShellStore.setState({
      hydrated: true,
      pendingDestination: '/reports'
    });
    await expect(
      completeAuthenticatedSession({
        ...authenticatedSession,
        userId: 'user_live_google'
      })
    ).resolves.toBe('/');
    expect(useAppShellStore.getState().pendingDestination).toBe('/reports');
    expect(useAppShellStore.getState().session).toBeNull();
  });
  it('loads server profile setup after restoring an authenticated session', async () => {
    const auth = createMockAuthService({ now: () => 1_000 });
    await auth.signInWithGoogle();
    const snapshot = {
      complete: false,
      profile: { name: null },
      preferences: {},
      onboarding: {}
    };

    await restoreAppShellSession(auth, () => true, {
      getProfileSetup: jest.fn(async () => snapshot)
    } as never);

    expect(useAppShellStore.getState()).toMatchObject({
      profileSetupStatus: 'incomplete',
      profileSetupSnapshot: snapshot,
      session: { status: 'authenticated' }
    });
  });

  it('keeps a valid session and exposes retry when the server check fails', async () => {
    const auth = createMockAuthService({ now: () => 1_000 });
    await auth.signInWithGoogle();

    await restoreAppShellSession(auth, () => true, {
      getProfileSetup: jest.fn(async () => {
        throw new Error('offline');
      })
    } as never);

    expect(useAppShellStore.getState()).toMatchObject({
      profileSetupStatus: 'error',
      profileSetupSnapshot: null,
      session: { status: 'authenticated' }
    });
  });

  it('restores an authenticated mock session into the app shell store', async () => {
    const auth = createMockAuthService({ now: () => 1_000 });
    await auth.signInWithGoogle();

    await restoreAppShellSession(auth);

    expect(useAppShellStore.getState().session).toMatchObject({
      status: 'authenticated',
      method: 'google'
    });
  });

  it('keeps local identity data when Clerk restores the same session after Google sign-in', async () => {
    process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
    const session: AuthenticationSession = {
      status: 'authenticated',
      userId: 'user_live_123',
      method: 'google',
      issuedAt: 4_000_000_000_000,
      expiresAt: 4_000_003_600_000,
      restoration: 'restored'
    };
    await database.configureDatabaseOwner(session.userId!);
    useAppShellStore.setState({
      hydrated: true,
      session,
      profileSetupStatus: 'unknown'
    });
    const resetIdentity = jest.fn();
    const unregister = registerRuntimeIdentityReset(resetIdentity);
    const auth = {
      restoreSession: jest.fn(async () => session)
    } as unknown as AuthService;

    try {
      await restoreAppShellSession(auth, () => true, {
        getProfileSetup: jest.fn(async () => aedProfileSetup)
      });
      expect(resetIdentity).not.toHaveBeenCalled();
    } finally {
      unregister();
      await database.clearDatabaseOwner();
    }
  });

  it('restores the server profile currency into local preferences', async () => {
    const auth = createMockAuthService({ now: () => 1_000 });
    await auth.signInWithGoogle();
    await restoreAppShellSession(auth, () => true, {
      getProfileSetup: jest.fn(async () => aedProfileSetup)
    });

    expect(usePreferenceStore.getState().baseCurrencyCode).toBe('AED');
  });

  it('applies server currency after concurrent preference hydration', async () => {
    let finishHydration!: () => void;
    mockLoadPreferences.mockReturnValueOnce(
      new Promise((resolve) => {
        finishHydration = () =>
          resolve(buildPreferences({ locale: 'en', baseCurrencyCode: 'SAR' }));
      })
    );
    usePreferenceStore.setState({
      ...buildPreferences({}),
      hydrated: false
    });
    const auth = createMockAuthService({ now: () => 1_000 });
    await auth.signInWithGoogle();
    let profileRequested!: () => void;
    const profileRequest = new Promise<void>((resolve) => {
      profileRequested = resolve;
    });

    const hydration = usePreferenceStore.getState().hydrate();
    const restoration = restoreAppShellSession(auth, () => true, {
      getProfileSetup: jest.fn(async () => {
        profileRequested();
        return aedProfileSetup;
      })
    });
    await profileRequest;
    finishHydration();
    await Promise.all([hydration, restoration]);

    expect(usePreferenceStore.getState()).toMatchObject({
      hydrated: true,
      locale: 'en',
      baseCurrencyCode: 'AED'
    });
  });

  it('waits for active preference hydration before saving server currency', async () => {
    let finishNormalization!: () => void;
    let normalizationStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      normalizationStarted = resolve;
    });
    mockLoadPreferences.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishNormalization = () =>
            resolve(
              buildPreferences({ theme: 'dark', baseCurrencyCode: 'SAR' })
            );
          normalizationStarted();
        })
    );
    usePreferenceStore.setState({
      ...buildPreferences({}),
      hydrated: false
    });
    const auth = createMockAuthService({ now: () => 1_000 });
    await auth.signInWithGoogle();

    const hydration = usePreferenceStore.getState().hydrate();
    await started;
    let restored = false;
    let profileRequested!: () => void;
    const profileRequest = new Promise<void>((resolve) => {
      profileRequested = resolve;
    });
    const restoration = restoreAppShellSession(auth, () => true, {
      getProfileSetup: jest.fn(async () => {
        profileRequested();
        return aedProfileSetup;
      })
    }).then(() => {
      restored = true;
    });
    await profileRequest;
    await Promise.resolve();

    expect(mockSavePreferences).not.toHaveBeenCalled();
    expect(restored).toBe(false);
    finishNormalization();
    await Promise.all([hydration, restoration]);
    expect(usePreferenceStore.getState().baseCurrencyCode).toBe('AED');
  });

  it('preserves server profile status when preference hydration fails', async () => {
    const auth = createMockAuthService({ now: () => 1_000 });
    await auth.signInWithGoogle();
    usePreferenceStore.setState({
      ...buildPreferences({}),
      hydrated: false,
      hydrate: jest.fn().mockRejectedValue(new Error('storage unavailable'))
    });

    await restoreAppShellSession(auth, () => true, {
      getProfileSetup: jest.fn(async () => aedProfileSetup)
    });

    expect(useAppShellStore.getState()).toMatchObject({
      profileSetupStatus: 'complete',
      profileSetupSnapshot: aedProfileSetup
    });
  });

  it('clears local shell state after local or all-device sign-out simulation', async () => {
    const auth = createMockAuthService();
    await auth.signInWithGoogle();
    await restoreAppShellSession(auth);

    await signOutAppShellSession(auth, 'all');

    expect(useAppShellStore.getState().session?.status).toBe('signed_out');
    await expect(auth.restoreSession()).resolves.toMatchObject({
      status: 'signed_out'
    });
  });

  it('clears local private state when provider sign-out fails', async () => {
    const auth = createMockAuthService();
    await auth.signInWithGoogle();
    await restoreAppShellSession(auth);
    const resetIdentity = jest.fn();
    const unregister = registerRuntimeIdentityReset(resetIdentity);
    const providerFailure = new Error('provider unavailable');
    jest.spyOn(auth, 'signOut').mockRejectedValueOnce(providerFailure);

    await expect(signOutAppShellSession(auth, 'all')).rejects.toBe(
      providerFailure
    );

    expect(useAppShellStore.getState().session?.status).toBe('signed_out');
    expect(resetIdentity).toHaveBeenCalledTimes(1);
    unregister();
  });

  it('retains the DEV shell and credential for retry when server withdrawal fails offline', async () => {
    const gate = jest.requireMock('@/config/mobile-automation')
      .isMobileAutomationEnabled as jest.Mock;
    const auth = createMockAuthService();
    await auth.signInWithGoogle();
    await restoreAppShellSession(auth);
    const owner = useAppShellStore.getState().session?.userId;
    const failure = new HttpError('provider_unavailable', 503);
    jest.spyOn(auth, 'signOut').mockRejectedValueOnce(failure);
    gate.mockReturnValue(true);
    try {
      await expect(signOutAppShellSession(auth, 'local')).rejects.toBe(failure);
      expect(useAppShellStore.getState().session?.userId).toBe(owner);
      expect(useAppShellStore.getState().session?.status).toBe('authenticated');
    } finally {
      gate.mockReturnValue(false);
    }
  });

  it('starts the correct onboarding path after authentication', async () => {
    await expect(
      completeAuthenticatedSession(authenticatedSession, {
        platform: { os: 'android', smsAvailable: true },
        now: () => 10
      })
    ).resolves.toBe('/(onboarding)/tracking-intro');

    expect(useAppShellStore.getState().onboarding).toMatchObject({
      platformPath: 'android',
      currentStep: 'tracking_intro'
    });

    useAppShellStore.getState().reset();
    await expect(
      completeAuthenticatedSession(authenticatedSession, {
        platform: { os: 'ios', smsAvailable: false },
        now: () => 10
      })
    ).resolves.toBe('/(onboarding)/ios-capture-options');

    useAppShellStore.getState().reset();
    await expect(
      completeAuthenticatedSession(authenticatedSession, {
        platform: { os: 'windows', smsAvailable: false },
        now: () => 10
      })
    ).resolves.toBe('/(onboarding)/tracking-demo');
  });

  it('does not repeat completed onboarding after re-authentication', async () => {
    useAppShellStore.setState({
      onboarding: {
        platformPath: 'android',
        status: 'completed',
        completedSteps: ['complete'],
        skippedSteps: [],
        currentStep: null,
        permissionEducationSeen: true,
        trackingPreference: null,
        updatedAt: 10
      }
    });

    await expect(
      completeAuthenticatedSession(authenticatedSession, {
        platform: { os: 'android', smsAvailable: true },
        now: () => 20
      })
    ).resolves.toBe('/(tabs)/home');

    expect(useAppShellStore.getState().onboarding?.status).toBe('completed');
  });

  it('routes from the newly authenticated owner state instead of the previous owner view', async () => {
    useAppShellStore.setState({
      onboarding: {
        platformPath: 'android',
        status: 'completed',
        completedSteps: ['complete'],
        skippedSteps: [],
        currentStep: null,
        permissionEducationSeen: true,
        trackingPreference: null,
        updatedAt: 10
      }
    });
    const authenticate = jest
      .spyOn(useAppShellStore.getState(), 'authenticate')
      .mockImplementation(async () => {
        useAppShellStore.setState({ onboarding: null });
      });

    await expect(
      completeAuthenticatedSession(authenticatedSession, {
        platform: { os: 'android', smsAvailable: true },
        now: () => 20
      })
    ).resolves.toBe('/(onboarding)/tracking-intro');
    authenticate.mockRestore();
  });
});
