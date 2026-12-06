import { useAppShellStore } from '@/state/app-shell';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { OnboardingProgress } from '@/domain/app-shell';
import { userProfileSchema, type UserProfile } from '@/domain/settings';
import { createAuthService } from '@/features/auth/auth-flow';
import { restoreAppShellSession } from '@/features/auth/session-controller';
import { resolveEntryRoute } from '@/features/shell/resolve-entry-route';
import { HttpError, requestJson } from './http-client';
import * as httpClient from './http-client';
import { createLiveAutomaticTrackingService } from './automatic-tracking-service';
import { createLiveAssistantApiService } from './assistant-api-service';
import { createLiveVoiceApiService } from './voice-api-service';
import * as phoneNotifications from '@/services/platform/phone-notification-service';
import { usePreferenceStore } from '@/state/preferences';
import {
  captureLiveAssistantClerkIdentity,
  captureLiveClerkIdentity,
  captureLiveClerkOwner,
  captureLiveReadClerkIdentity,
  getLiveClerkToken,
  leaveExpiredReportQaSession,
  createLiveAuthService,
  createNotificationAmountPrivacyClient,
  createLiveIdentityService,
  registerLiveClerkBridge
} from './auth-service';
const mockDatabases = new Map<string, ReturnType<typeof mockMakeDatabase>>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(), deleteItemAsync: jest.fn()
}));
function mockMakeDatabase() {
  const { DatabaseSync } = jest.requireActual('node:sqlite');
  const native = new DatabaseSync(':memory:');
  native.exec(
    'CREATE TABLE voice_operation_journal(id TEXT PRIMARY KEY,attempt_id TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL)'
  );
  native.exec(
    'CREATE TABLE voice_batch_operations(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,payload TEXT NOT NULL)'
  );
  return {
    native,
    getFirstAsync: async (sql: string, ...args: string[]) =>
      native.prepare(sql).get(...args) ?? null,
    getAllAsync: async (sql: string, ...args: (string | number)[]) =>
      native.prepare(sql).all(...args),
    runAsync: async (sql: string, ...args: (string | number)[]) =>
      native.prepare(sql).run(...args)
  };
}
jest.mock('@/storage/database', () => ({
  openDatabase: async (ownerId: string) => {
    if (!mockDatabases.has(ownerId))
      mockDatabases.set(ownerId, mockMakeDatabase());
    return mockDatabases.get(ownerId);
  },
  runExclusiveDatabaseTransaction: async (
    db: ReturnType<typeof mockMakeDatabase>,
    operation: (db: unknown) => Promise<void>
  ) => {
    db.native.exec('BEGIN IMMEDIATE');
    try {
      await operation(db);
      db.native.exec('COMMIT');
    } catch (error) {
      db.native.exec('ROLLBACK');
      throw error;
    }
  }
}));

afterAll(() => {
  for (const db of mockDatabases.values()) db.native.close();
});

jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID()
}));
jest.mock('@/config/mobile-automation', () => ({
  isMobileAutomationEnabled: jest.fn(() => false)
}));

const liveSession = {
  id: 'sess_live_123456',
  userId: 'user_live_123456',
  method: 'google' as const,
  issuedAt: 1_000,
  expiresAt: 61_000
};

function clerkBridge(overrides: Record<string, unknown> = {}) {
  return {
    getSession: jest.fn(async () => liveSession),
    getToken: jest.fn(async () => 'clerk-token'),
    startPhone: jest.fn(),
    verifyPhone: jest.fn(),
    resendPhone: jest.fn(),
    signInWithGoogle: jest.fn(async () => liveSession),
    signInWithApple: jest.fn(async () => ({ ...liveSession, method: 'apple' as const })),
    reverifyConflict: jest.fn(async () => liveSession),
    signOut: jest.fn(async () => undefined),
    ...overrides
  };
}

it('admits an Apple session through the same live identity service and preserves its method', async () => {
  const auth = createLiveAuthService(clerkBridge());
  await expect(auth.signInWithApple()).resolves.toMatchObject({
    status: 'authenticated', session: { userId: liveSession.userId, method: 'apple' }
  });
});

it('returns Apple cancellation without creating an authenticated application session', async () => {
  const auth = createLiveAuthService(clerkBridge({ signInWithApple: async () => null }));
  await expect(auth.signInWithApple()).resolves.toEqual({ status: 'cancelled' });
});

it('only leaves the selected, expired session in isolated report QA', async () => {
  const oldFlag = process.env.EXPO_PUBLIC_STAGING_REPORT_FILES;
  const oldUrl = process.env.EXPO_PUBLIC_API_URL;
  const before = useAppShellStore.getState().session;
  const bridge = clerkBridge();
  const expired = { ...liveSession, status: 'expired' as const, restoration: 'restored' as const };
  try {
    process.env.EXPO_PUBLIC_STAGING_REPORT_FILES = 'true';
    process.env.EXPO_PUBLIC_API_URL = 'https://api.staging.masarifiratibi.com/qa-reports';
    registerLiveClerkBridge(bridge);
    useAppShellStore.setState({ session: expired });
    await expect(leaveExpiredReportQaSession('other-session')).rejects.toThrow();
    useAppShellStore.setState({ session: { ...expired, userId: 'other-owner' } });
    await expect(leaveExpiredReportQaSession(liveSession.id)).rejects.toThrow();
    useAppShellStore.setState({ session: { ...expired, status: 'authenticated' } });
    await expect(leaveExpiredReportQaSession(liveSession.id)).rejects.toThrow();
    useAppShellStore.setState({ session: expired });
    process.env.EXPO_PUBLIC_STAGING_REPORT_FILES = 'false';
    await expect(leaveExpiredReportQaSession(liveSession.id)).rejects.toThrow();
    expect(bridge.signOut).not.toHaveBeenCalled();
    process.env.EXPO_PUBLIC_STAGING_REPORT_FILES = 'true';
    await leaveExpiredReportQaSession(liveSession.id);
    expect(bridge.signOut).toHaveBeenCalledTimes(1);
    expect(bridge.signOut).toHaveBeenCalledWith({ scope: 'current', sessionId: liveSession.id });
  } finally {
    registerLiveClerkBridge(clerkBridge({ getSession: async () => null }));
    useAppShellStore.setState({ session: before });
    if (oldFlag === undefined) delete process.env.EXPO_PUBLIC_STAGING_REPORT_FILES;
    else process.env.EXPO_PUBLIC_STAGING_REPORT_FILES = oldFlag;
    if (oldUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = oldUrl;
  }
});

describe('DEV authenticated sign-out', () => {
  const deviceRegistration = {
    deviceFingerprint: 'owned-installation-fingerprint',
    platform: 'android' as const,
    appVersion: '1.0.0'
  };
  beforeEach(() => {
    jest
      .requireMock('@/config/mobile-automation')
      .isMobileAutomationEnabled.mockReturnValue(true);
    jest
      .spyOn(phoneNotifications, 'getDeviceRegistration')
      .mockResolvedValue(deviceRegistration);
    usePreferenceStore.setState({
      returnRemindersEnabled: true,
      returnRemindersOwnerId: liveSession.userId
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest
      .requireMock('@/config/mobile-automation')
      .isMobileAutomationEnabled.mockReturnValue(false);
  });

  test('revokes the owned DEV installation before closing Clerk and leaves the next owner opted out', async () => {
    const bridge = clerkBridge();
    const request = jest.fn(async () => {
      expect(bridge.signOut).not.toHaveBeenCalled();
      expect(usePreferenceStore.getState().returnRemindersEnabled).toBe(false);
      return {};
    });
    await createLiveAuthService(bridge, request).signOut('local');
    expect(request).toHaveBeenCalledWith(
      '/api/v1/tracking/device/installations/sign-out',
      { method: 'POST', body: { deviceRegistration } }
    );
    expect(bridge.signOut).toHaveBeenCalledWith({
      scope: 'current',
      sessionId: liveSession.id
    });
    expect(usePreferenceStore.getState().returnRemindersEnabled).toBe(false);
  });

  test('retains the Clerk credential for retry when the server revoke is offline', async () => {
    const bridge = clerkBridge();
    const request = jest.fn(async () => {
      throw new HttpError('provider_unavailable', 503);
    });
    await expect(
      createLiveAuthService(bridge, request).signOut('local')
    ).rejects.toMatchObject({ code: 'provider_unavailable' });
    expect(bridge.signOut).not.toHaveBeenCalled();
    expect(usePreferenceStore.getState().returnRemindersEnabled).toBe(false);
  });

  test('does not close a replacement owner when the old revoke response arrives', async () => {
    let current = liveSession;
    const bridge = clerkBridge({ getSession: jest.fn(async () => current) });
    const request = jest.fn(async () => {
      current = { ...liveSession, userId: 'owner-b', id: 'session-b' };
      return {};
    });
    await expect(
      createLiveAuthService(bridge, request).signOut('local')
    ).rejects.toMatchObject({ code: 'session_expired' });
    expect(bridge.signOut).not.toHaveBeenCalled();
  });

  test('does not revoke a replacement session after delayed device lookup', async () => {
    let current = liveSession;
    const bridge = clerkBridge({ getSession: jest.fn(async () => current) });
    jest
      .mocked(phoneNotifications.getDeviceRegistration)
      .mockImplementationOnce(async () => {
        current = { ...liveSession, id: 'replacement-session' };
        return deviceRegistration;
      });
    const request = jest.fn(async () => ({}));
    await expect(
      createLiveAuthService(bridge, request).signOut('local')
    ).rejects.toMatchObject({ code: 'session_expired' });
    expect(request).not.toHaveBeenCalled();
    expect(bridge.signOut).not.toHaveBeenCalled();
  });
});

describe('Voice read authentication', () => {
  const sessionId = '55555555-5555-4555-8555-555555555555';
  const cancelled = {
    sessionId,
    batchId: null,
    status: 'cancelled',
    transactionIds: [],
    addedCount: 0,
    ledgerVersion: 0
  };
  const response = (value: unknown) =>
    ({ ok: true, status: 200, json: async () => value }) as Response;

  test('uses SDK cached authentication for recovery GETs and fresh authentication for cancellation POSTs', async () => {
    const bridge = clerkBridge({
      getToken: jest.fn(async ({ skipCache }: { skipCache: boolean }) =>
        skipCache ? 'fresh-write-token' : 'cached-read-token'
      )
    });
    registerLiveClerkBridge(bridge);
    const request = jest.fn(async (_url, init?: RequestInit) =>
      response(init?.method === 'GET' ? { items: [] } : cancelled)
    );
    const service = createLiveVoiceApiService({
      baseUrl: 'https://inert.invalid',
      request
    });
    await service.recoverBatches!();
    await service.cancelBatch!(sessionId);
    expect(
      request.mock.calls.map(([, init]) => ({
        method: init?.method,
        authorization: (init?.headers as Record<string, string>).authorization
      }))
    ).toEqual([
      { method: 'GET', authorization: 'Bearer cached-read-token' },
      { method: 'POST', authorization: 'Bearer fresh-write-token' }
    ]);
    expect(bridge.getToken.mock.calls).toEqual([
      [{ skipCache: false }],
      [{ skipCache: true }]
    ]);
  });

  test('coalesces concurrent Voice recovery token lookups through the existing read helper', async () => {
    let release!: (token: string) => void;
    const pending = new Promise<string>((resolve) => {
      release = resolve;
    });
    const bridge = clerkBridge({
      getToken: jest.fn(() => pending)
    });
    registerLiveClerkBridge(bridge);
    const request = jest.fn(async () => response({ items: [] }));
    const first = createLiveVoiceApiService({
      baseUrl: 'https://inert.invalid',
      request
    }).recoverBatches!();
    const second = createLiveVoiceApiService({
      baseUrl: 'https://inert.invalid',
      request
    }).recoverBatches!();
    for (let step = 0; step < 30; step++) await Promise.resolve();
    release('read-token');
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
    expect(request).toHaveBeenCalledTimes(2);
    expect(bridge.getToken).toHaveBeenCalledTimes(1);
    expect(bridge.getToken).toHaveBeenCalledWith({ skipCache: false });
  });

  test.each(['owner', 'session'])(
    'does not dispatch a recovery token resolved after a %s switch',
    async (switchKind) => {
      let current = liveSession;
      registerLiveClerkBridge(
        clerkBridge({
          getSession: async () => current,
          getToken: async () => {
            current = {
              ...liveSession,
              id: 'different-session',
              ...(switchKind === 'owner' ? { userId: 'different-owner' } : {})
            };
            return 'late-token';
          }
        })
      );
      const request = jest.fn(async () => response({ items: [] }));
      const service = createLiveVoiceApiService({
        baseUrl: 'https://inert.invalid',
        request
      });
      await expect(service.recoverBatches!()).rejects.toBeDefined();
      expect(request).not.toHaveBeenCalled();
    }
  );

  test('rejects a late recovery response after the active owner changes', async () => {
    let current = liveSession;
    registerLiveClerkBridge(clerkBridge({ getSession: async () => current }));
    const request = jest.fn(async () => {
      current = {
        ...liveSession,
        id: 'different-session',
        userId: 'different-owner'
      };
      return response({ items: [] });
    });
    const service = createLiveVoiceApiService({
      baseUrl: 'https://inert.invalid',
      request
    });
    await expect(service.recoverBatches!()).rejects.toMatchObject({
      code: 'operation_cancelled'
    });
    expect(request).toHaveBeenCalledTimes(1);
  });
});

test('hydrates owner-bound local work without contacting the token service', async () => {
  const bridge = clerkBridge({
    getToken: jest.fn(async () => {
      throw new Error('network unavailable');
    })
  });
  registerLiveClerkBridge(bridge);
  const owner = await captureLiveClerkOwner();
  expect(owner.userId).toBe('user_live_123456');
  await expect(owner.assertCurrent()).resolves.toBeUndefined();
  expect(bridge.getToken).not.toHaveBeenCalled();
  registerLiveClerkBridge(
    clerkBridge({
      getSession: jest.fn(async () => ({
        ...liveSession,
        userId: 'another_owner'
      }))
    })
  );
  await expect(owner.assertCurrent()).rejects.toMatchObject({
    code: 'session_expired'
  });
});

test('preserves cached reads across a bridge refresh for the same active session', async () => {
  let release!: (token: string) => void;
  let entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const bridge = clerkBridge({
    getToken: jest.fn(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
          entered();
        })
    )
  });
  registerLiveClerkBridge(bridge);
  const pending = captureLiveReadClerkIdentity();
  await started;
  registerLiveClerkBridge(clerkBridge());
  release('original-token');
  await expect(pending).resolves.toMatchObject({
    userId: 'user_live_123456',
    token: 'original-token'
  });
});

test.each([
  getLiveClerkToken,
  captureLiveClerkIdentity,
  captureLiveReadClerkIdentity
])(
  'bounds a stalled Clerk token lookup and allows recovery without accepting its late result',
  async (capture) => {
    jest.useFakeTimers();
    let release!: (token: string) => void;
    const getToken = jest
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            release = resolve;
          })
      )
      .mockResolvedValue('recovered-token');
    registerLiveClerkBridge(clerkBridge({ getToken }));
    const pending = capture().then(
      (value) => ({ value }),
      (error) => ({ error })
    );
    try {
      await jest.advanceTimersByTimeAsync(10_000);
      const observed = await Promise.race([
        pending,
        Promise.resolve({ stillPending: true })
      ]);
      expect(observed).toEqual({
        error: expect.objectContaining({
          code: 'provider_unavailable',
          status: 503,
          failureSource: 'timeout'
        })
      });
      const recovered = await capture();
      expect(typeof recovered === 'string' ? recovered : recovered.token).toBe(
        'recovered-token'
      );
      expect(getToken).toHaveBeenCalledTimes(2);
    } finally {
      release('late-original-token');
      await pending;
      jest.useRealTimers();
    }
  }
);

test('shares pending cached read authentication while keeping mutations freshly authenticated', async () => {
  let release!: (token: string) => void;
  let entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const getToken = jest
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
          entered();
        })
    )
    .mockResolvedValue('fresh-mutation-token');
  registerLiveClerkBridge(clerkBridge({ getToken }));
  const first = captureLiveReadClerkIdentity();
  const second = captureLiveReadClerkIdentity();
  await started;
  release('cached-read-token');
  await expect(first).resolves.toMatchObject({
    token: 'cached-read-token',
    userId: 'user_live_123456'
  });
  await expect(second).resolves.toMatchObject({ token: 'cached-read-token' });
  expect(getToken).toHaveBeenCalledTimes(1);
  expect(getToken).toHaveBeenNthCalledWith(1, { skipCache: false });
  await expect(captureLiveClerkIdentity()).resolves.toMatchObject({
    token: 'fresh-mutation-token'
  });
  expect(getToken).toHaveBeenNthCalledWith(2, { skipCache: true });
});

test.each([
  getLiveClerkToken,
  captureLiveClerkIdentity,
  captureLiveReadClerkIdentity
])(
  'classifies a documented Clerk transport failure before HTTP dispatch',
  async (capture) => {
    registerLiveClerkBridge(
      clerkBridge({
        getToken: jest.fn(async () => {
          throw Object.assign(new Error('SDK transport failed'), {
            code: 'network_error'
          });
        })
      })
    );
    await expect(capture()).rejects.toMatchObject({
      code: 'provider_unavailable',
      status: 503,
      failureSource: 'network'
    });
  }
);

test('does not turn an invalid Clerk configuration into an offline notice', async () => {
  const failure = Object.assign(new Error('Invalid SDK configuration'), {
    code: 'invalid_publishable_key'
  });
  registerLiveClerkBridge(
    clerkBridge({
      getToken: jest.fn(async () => {
        throw failure;
      })
    })
  );
  await expect(getLiveClerkToken()).rejects.toBe(failure);
});

test('reads the startup profile with valid cached tokens instead of forcing network refreshes', async () => {
  const bridge = clerkBridge();
  registerLiveClerkBridge(bridge);
  jest
    .spyOn(httpClient, 'requestJson')
    .mockResolvedValueOnce({
      id: liveSession.userId,
      displayName: 'Network name',
      primaryEmailMasked: null,
      phoneMasked: null,
      locale: 'ar',
      timezone: 'Asia/Riyadh',
      status: 'active',
      version: 1
    })
    .mockResolvedValueOnce({
      defaultCurrency: 'SAR',
      language: 'ar',
      theme: 'system',
      calendar: 'gregorian',
      weekStart: 6,
      privacySettings: {},
      version: 1
    });
  const service = createLiveIdentityService({
    getOwnerId: () => liveSession.userId
  });
  await expect(service.getProfile()).resolves.toMatchObject({
    name: 'Network name',
    currency: 'SAR'
  });
  expect(bridge.getToken).toHaveBeenCalledWith({ skipCache: false });
  expect(bridge.getToken).not.toHaveBeenCalledWith({ skipCache: true });
});

describe('live Clerk authentication', () => {
  test('ships the Expo runtime packages required by Clerk Google SSO', () => {
    const packageJson = JSON.parse(
      readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { dependencies: Record<string, string> };
    expect(packageJson.dependencies).toEqual(
      expect.objectContaining({
        'expo-auth-session': expect.any(String),
        'expo-web-browser': expect.any(String)
      })
    );
  });
  test('fails closed on provider errors and does not claim conflict reverification', () => {
    const provider = readFileSync(
      resolve(process.cwd(), 'src/services/live/clerk-provider.tsx'),
      'utf8'
    );
    expect(provider).toContain('if (!isIdentifierNotFound(error)) throw error');
    expect(provider).toContain('reverifyConflict: async () => null');
    expect(provider).not.toContain('expiresAt: now + 60 * 60 * 1_000');
  });

  test('registers the bridge before live selection and refreshes API tokens', async () => {
    const bridge = clerkBridge();
    registerLiveClerkBridge(bridge);

    const selected = createAuthService(false);
    expect(selected.metadata).toMatchObject({
      kind: 'live',
      availability: 'available'
    });
    await expect(selected.restoreSession()).resolves.toMatchObject({
      status: 'authenticated',
      userId: liveSession.userId,
      method: 'google',
      restoration: 'restored'
    });

    const request = jest.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
    );
    await requestJson(
      '/api/v1/me',
      z.object({ ok: z.literal(true) }).strict(),
      {
        baseUrl: 'https://api.example.test',
        request
      }
    );
    expect(bridge.getToken).toHaveBeenCalledWith({ skipCache: true });
    expect(request).toHaveBeenCalledWith(
      'https://api.example.test/api/v1/me',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer clerk-token'
        })
      })
    );

    const trackingRequest = jest.fn(
      async () =>
        new Response(
          JSON.stringify({
            available: true,
            mode: 'paused',
            lastDetectedAt: null,
            lastSuccessfulTransactionId: null,
            detectedThisMonth: 0,
            reviewCount: 0,
            activeKeywordCount: 0,
            activeSenderCount: 0,
            lastUpdatedAt: '2026-09-02T08:00:00.000Z'
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    );
    await createLiveAutomaticTrackingService({
      request: trackingRequest
    }).getStatus();
    expect(trackingRequest).toHaveBeenCalledWith(
      '/api/v1/tracking/status',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer clerk-token'
        })
      })
    );

    const assistantRequest = jest.fn<
      ReturnType<typeof fetch>,
      Parameters<typeof fetch>
    >(
      async () =>
        new Response(
          JSON.stringify({
            status: 'available',
            limit: 5,
            used: 0,
            remaining: 5,
            resetsAt: '2026-09-03T08:00:00.000Z'
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    );
    await createLiveAssistantApiService({
      baseUrl: 'https://api.example.test',
      request: assistantRequest
    }).getAvailability();
    expect(assistantRequest.mock.calls[0]?.[1]?.headers).toEqual(
      expect.objectContaining({ Authorization: 'Bearer clerk-token' })
    );

    const voiceRequest = jest.fn<
      ReturnType<typeof fetch>,
      Parameters<typeof fetch>
    >(async (input) =>
      String(input) === 'private://audio'
        ? new Response(new Uint8Array([1]), {
            status: 200,
            headers: { 'content-type': 'audio/wav' }
          })
        : new Response(JSON.stringify({ code: 'AI_UNAVAILABLE' }), {
            status: 503,
            headers: { 'content-type': 'application/json' }
          })
    );
    await expect(
      createLiveVoiceApiService({
        baseUrl: 'https://api.example.test',
        request: voiceRequest
      }).transcribe('private://audio', 'clear_en', 1000)
    ).rejects.toMatchObject({ code: 'provider_unavailable' });
    expect(voiceRequest.mock.calls[1]?.[1]?.headers).toEqual(
      expect.objectContaining({ Authorization: 'Bearer clerk-token' })
    );
  });

  test('rejects synthetic sessions and maps local versus all-session sign-out', async () => {
    const synthetic = clerkBridge({
      getSession: jest.fn(async () => ({
        ...liveSession,
        id: 'mock-session',
        userId: 'mock-user'
      }))
    });
    await expect(
      createLiveAuthService(synthetic).restoreSession()
    ).rejects.toMatchObject({
      code: 'contract_mismatch'
    });

    const bridge = clerkBridge();
    const service = createLiveAuthService(bridge);
    await service.signOut('local');
    await service.signOut('all');
    expect(bridge.signOut).toHaveBeenNthCalledWith(1, { scope: 'current' });
    expect(bridge.signOut).toHaveBeenNthCalledWith(2, { scope: 'all' });
  });

  test('touches only the profile endpoint for foreground activity', async () => {
    const request = jest.fn(async () => ({
      id: 'user-1',
      displayName: null,
      primaryEmailMasked: null,
      phoneMasked: null,
      locale: 'en',
      timezone: 'Asia/Riyadh',
      status: 'active',
      version: 1
    }));
    const service = createLiveAuthService(clerkBridge(), request);

    await service.touchActivity();

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('/api/v1/me', undefined);
  });
});

describe('live owner identity mappings', () => {
  const localProfile: UserProfile = {
    name: 'Local draft',
    avatar: 'LD',
    phone: null,
    birthday: '1995-05-10',
    gender: 'female',
    googleAccount: null,
    email: null,
    country: 'SA',
    currency: 'SAR',
    timeZone: 'Asia/Riyadh',
    completion: ['birthday'],
    version: 2
  };
  const localOnboarding: OnboardingProgress = {
    platformPath: 'android',
    status: 'in_progress',
    completedSteps: ['tracking_intro'],
    skippedSteps: ['permission_request'],
    currentStep: 'permission_education',
    permissionEducationSeen: true,
    trackingPreference: {
      mode: 'review_all',
      selectedAt: 500,
      isRecommended: false
    },
    updatedAt: 500
  };

  test('keeps the saved contact number through a fresh owner profile read', async () => {
    let stored = { ...localProfile };
    const remote = { id: liveSession.userId, displayName: 'Owner', primaryEmailMasked: null,
      phoneMasked: '+***55', locale: 'ar', timezone: 'Asia/Riyadh', status: 'active', version: 3 };
    const service = createLiveIdentityService({
      getOwnerId: () => liveSession.userId,
      request: async path => path.endsWith('/preferences') ? {
        defaultCurrency: 'SAR', language: 'ar', theme: 'system', calendar: 'gregorian',
        weekStart: 0, privacySettings: {}, version: 1
      } : remote,
      loadLocalProfile: async owner => owner === liveSession.userId ? stored : null,
      saveLocalProfile: async (next, owner) => {
        expect(owner).toBe(liveSession.userId);
        stored = next;
      }
    });
    await service.saveProfile({ ...stored, phone: '+201001234567' }, 2, 'save-phone');
    expect((await service.getProfile()).phone).toBe('+201001234567');
  });

  test('maps profile, onboarding, devices, and revocation without dropping local-only data', async () => {
    const request = jest.fn(async (path: string) => {
      if (path === '/api/v1/me')
        return {
          id: liveSession.userId,
          displayName: 'Authoritative name',
          primaryEmailMasked: 'au***@example.test',
          phoneMasked: '+966***55',
          locale: 'ar',
          timezone: 'Asia/Riyadh',
          status: 'active',
          version: 7
        };
      if (path === '/api/v1/me/preferences')
        return {
          defaultCurrency: 'SAR',
          language: 'ar',
          theme: 'system',
          calendar: 'gregorian',
          weekStart: 6,
          privacySettings: {},
          version: 4
        };
      if (path === '/api/v1/me/onboarding')
        return {
          step: 'keywords',
          completedSteps: ['welcome', 'tracking_intro', 'permission_education'],
          completedAt: null,
          version: 3
        };
      if (path.startsWith('/api/v1/me/devices?'))
        return {
          items: [
            {
              id: '8f47b766-3d34-4ce0-94df-4fc066a38bf2',
              platform: 'android',
              appVersion: '1.0.0',
              deviceName: 'Pixel',
              trusted: true,
              lastSeenAt: '2026-09-08T03:00:00.000Z',
              current: true,
              revokedAt: null,
              version: 2
            }
          ],
          nextCursor: null
        };
      if (path.includes('/api/v1/me/devices/')) return null;
      throw new Error(`unexpected path ${path}`);
    });
    const service = createLiveIdentityService({
      request,
      loadLocalProfile: async () => localProfile,
      loadLocalOnboarding: async () => localOnboarding
    });

    await expect(service.getProfile()).resolves.toEqual({
      ...localProfile,
      name: 'Authoritative name',
      phone: '+966***55',
      googleAccount: 'au***@example.test',
      email: null,
      currency: 'SAR',
      timeZone: 'Asia/Riyadh',
      version: 7
    });
    await expect(service.loadProgress()).resolves.toEqual({
      ...localOnboarding,
      completedSteps: ['tracking_intro', 'permission_education'],
      currentStep: 'keywords',
      updatedAt: 500
    });
    await expect(service.listSessions()).resolves.toEqual([
      {
        id: '8f47b766-3d34-4ce0-94df-4fc066a38bf2',
        deviceLabel: 'Pixel',
        platform: 'android',
        createdAt: Date.parse('2026-09-08T03:00:00.000Z'),
        lastActiveAt: Date.parse('2026-09-08T03:00:00.000Z'),
        isCurrentDevice: true,
        status: 'active'
      }
    ]);
    await service.revokeSession(
      '8f47b766-3d34-4ce0-94df-4fc066a38bf2',
      'revoke-device-123'
    );
    expect(request).toHaveBeenCalledWith(
      '/api/v1/me/devices/8f47b766-3d34-4ce0-94df-4fc066a38bf2',
      expect.objectContaining({
        method: 'DELETE',
        headers: { 'Idempotency-Key': 'revoke-device-123' }
      })
    );
  });

  test('loads every device page before exposing revocation choices', async () => {
    const device = (id: string) => ({
      id,
      platform: 'android',
      appVersion: '1.0.0',
      deviceName: 'Phone',
      trusted: true,
      lastSeenAt: '2026-09-08T03:00:00.000Z',
      current: false,
      revokedAt: null,
      version: 1
    });
    const request = jest
      .fn()
      .mockResolvedValueOnce({
        items: [device('8f47b766-3d34-4ce0-94df-4fc066a38bf2')],
        nextCursor: 'page-2'
      })
      .mockResolvedValueOnce({
        items: [device('9f47b766-3d34-4ce0-94df-4fc066a38bf3')],
        nextCursor: null
      });

    await expect(
      createLiveIdentityService({ request }).listSessions()
    ).resolves.toHaveLength(2);
    expect(request).toHaveBeenNthCalledWith(
      2,
      '/api/v1/me/devices?limit=100&cursor=page-2',
      undefined
    );
  });

  test('submits live privacy requests and exposes only the mobile contract', async () => {
    const request = jest.fn(async (path: string) => {
      if (path === '/api/v1/me/privacy/exports')
        return {
          id: 'export-123',
          status: 'verified',
          scope: ['identity@1'],
          requestedAt: '2026-09-12T10:00:00.000Z',
          expiresAt: null,
          version: 1
        };
      if (path === '/api/v1/me/deletion-requests')
        return {
          id: 'deletion-123',
          status: 'processing',
          requestedAt: '2026-09-12T11:00:00.000Z',
          coolingOffEndsAt: '2026-09-13T11:00:00.000Z',
          completedAt: null,
          retainedCategories: [],
          version: 1
        };
      throw new Error(`unexpected path ${path}`);
    });
    const service = createLiveIdentityService({ request });

    await expect(
      service.requestPrivacyAction('data_export', 'export-operation-123')
    ).resolves.toEqual({
      value: {
        id: 'export-123',
        operationId: 'export-operation-123',
        kind: 'data_export',
        status: 'accepted',
        requestedAt: Date.parse('2026-09-12T10:00:00.000Z'),
        updatedAt: Date.parse('2026-09-12T10:00:00.000Z'),
        safeFailure: null
      },
      affectedScopes: ['settings.privacy-request.data_export']
    });
    await expect(
      service.requestPrivacyAction('account_deletion', 'delete-op')
    ).resolves.toEqual({
      value: {
        id: 'deletion-123',
        operationId: 'delete-op',
        kind: 'account_deletion',
        status: 'pending',
        requestedAt: Date.parse('2026-09-12T11:00:00.000Z'),
        updatedAt: Date.parse('2026-09-12T11:00:00.000Z'),
        safeFailure: null,
        serverStatus: 'processing',
        coolingOffEndsAt: Date.parse('2026-09-13T11:00:00.000Z'),
        completedAt: null,
        retainedCategories: [],
        version: 1
      },
      affectedScopes: ['settings.privacy-request.account_deletion']
    });
    expect(request).toHaveBeenNthCalledWith(1, '/api/v1/me/privacy/exports', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'export-operation-123' },
      body: {}
    });
    expect(request).toHaveBeenNthCalledWith(2, '/api/v1/me/deletion-requests', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'delete-op' },
      body: { confirmation: 'DELETE_MY_ACCOUNT' }
    });
  });

  test.each([
    ['verified', 'review', null],
    ['completed', 'accepted', '2026-09-13T12:00:00.000Z']
  ])(
    'keeps deletion %s distinct from completion',
    async (serverStatus, status, completedAt) => {
      const service = createLiveIdentityService({
        request: async () => ({
          id: 'deletion-123',
          status: serverStatus,
          requestedAt: '2026-09-12T11:00:00.000Z',
          coolingOffEndsAt: '2026-09-13T11:00:00.000Z',
          completedAt,
          retainedCategories: ['ledger'],
          version: 2
        })
      });
      await expect(
        service.requestPrivacyAction('account_deletion', 'delete-op')
      ).resolves.toMatchObject({
        value: {
          status,
          serverStatus,
          coolingOffEndsAt: Date.parse('2026-09-13T11:00:00.000Z'),
          completedAt: completedAt ? Date.parse(completedAt) : null,
          retainedCategories: ['ledger'],
          version: 2
        }
      });
    }
  );

  test('refreshes and cancels the owned deletion request through existing endpoints', async () => {
    const request = jest
      .fn()
      .mockResolvedValueOnce({
        id: 'deletion-123',
        status: 'verified',
        requestedAt: '2026-09-12T11:00:00.000Z',
        coolingOffEndsAt: '2026-09-13T11:00:00.000Z',
        completedAt: null,
        retainedCategories: [],
        version: 2
      })
      .mockResolvedValueOnce(null);
    const service = createLiveIdentityService({ request });
    await expect(
      service.getAccountDeletion('deletion-123')
    ).resolves.toMatchObject({ serverStatus: 'verified', version: 2 });
    await expect(
      service.cancelAccountDeletion('deletion-123', 'cancel-op')
    ).resolves.toEqual({
      value: null,
      affectedScopes: ['settings.privacy-request.account_deletion']
    });
    expect(request).toHaveBeenLastCalledWith(
      '/api/v1/me/deletion-requests/deletion-123',
      {
        method: 'DELETE',
        headers: { 'Idempotency-Key': 'cancel-op' },
        emptyValue: null
      }
    );
  });

  test('rejects an unrecognized privacy status', async () => {
    const service = createLiveIdentityService({
      request: async () => ({
        id: 'export-123',
        status: 'unknown',
        scope: ['identity@1'],
        requestedAt: '2026-09-12T10:00:00.000Z',
        expiresAt: null,
        version: 1
      })
    });

    await expect(
      service.requestPrivacyAction('data_export', 'export-operation-123')
    ).rejects.toMatchObject({ code: 'contract_mismatch' });
  });

  test.each([
    ['data_export', 'requested', 'review', null],
    ['data_export', 'verified', 'accepted', null],
    ['data_export', 'processing', 'pending', null],
    ['data_export', 'ready', 'accepted', null],
    ['data_export', 'expired', 'failed', 'expired'],
    ['data_export', 'failed', 'failed', 'representative_failure'],
    ['account_deletion', 'requested', 'review', null],
    ['account_deletion', 'verified', 'review', null],
    ['account_deletion', 'processing', 'pending', null],
    ['account_deletion', 'completed', 'accepted', null],
    ['account_deletion', 'cancelled', 'cancelled', null],
    ['account_deletion', 'failed', 'failed', 'representative_failure']
  ] as const)(
    'maps %s %s to the complete mobile privacy request',
    async (kind, serverStatus, status, safeFailure) => {
      const requestedAt = '2026-09-12T12:00:00.000Z';
      const service = createLiveIdentityService({
        request: async () =>
          kind === 'data_export'
            ? {
                id: 'export-status-123',
                status: serverStatus,
                scope: ['identity@1'],
                requestedAt,
                expiresAt: null,
                version: 1
              }
            : {
                id: 'deletion-status-123',
                status: serverStatus,
                requestedAt,
                coolingOffEndsAt: '2026-09-13T12:00:00.000Z',
                completedAt: null,
                retainedCategories: [],
                version: 1
              }
      });
      const operationId = `${kind}-${serverStatus}-123`;

      await expect(
        service.requestPrivacyAction(kind, operationId)
      ).resolves.toEqual({
        value: {
          id:
            kind === 'data_export'
              ? 'export-status-123'
              : 'deletion-status-123',
          operationId,
          kind,
          status,
          requestedAt: Date.parse(requestedAt),
          updatedAt: Date.parse(requestedAt),
          safeFailure,
          ...(kind === 'account_deletion'
            ? {
                serverStatus,
                coolingOffEndsAt: Date.parse('2026-09-13T12:00:00.000Z'),
                completedAt: null,
                retainedCategories: [],
                version: 1
              }
            : {})
        },
        affectedScopes: [`settings.privacy-request.${kind}`]
      });
    }
  );
});

describe('live profile setup', () => {
  test.each(['refreshed', 'revoked', 'session-changed'] as const)(
    'rechecks a rejected cached credential during cold profile setup (%s)',
    async (outcome) => {
      const originalApiUrl = process.env.EXPO_PUBLIC_API_URL;
      process.env.EXPO_PUBLIC_API_URL = 'https://inert.invalid';
      let session = liveSession;
      let refreshed = false;
      const bridge = clerkBridge({
        getSession: async () => session,
        getToken: async ({ skipCache }: { skipCache: boolean }) => {
          if (skipCache) refreshed = true;
          return refreshed ? 'replacement-token' : 'cached-token';
        }
      });
      registerLiveClerkBridge(bridge);
      const shell = useAppShellStore.getState();
      const meTokens: string[] = [];
      const request = jest
        .spyOn(global, 'fetch')
        .mockImplementation(async (input, init) => {
          const token = new Headers(init?.headers).get('Authorization') ?? '';
          const url = String(input);
          if (url.endsWith('/me')) {
            meTokens.push(token);
            if (outcome === 'session-changed')
              session = { ...liveSession, id: 'sess_other' };
            if (token === 'Bearer cached-token' || outcome === 'revoked') {
              return new Response(
                JSON.stringify({ code: 'AUTH_TOKEN_INVALID' }),
                { status: 401 }
              );
            }
          }
          if (url.endsWith('/preferences')) {
            return new Response(
              JSON.stringify({
                ...preferences,
                defaultCurrency: 'SAR',
                currencySelectionRequired: false
              })
            );
          }
          if (url.endsWith('/onboarding')) {
            return new Response(
              JSON.stringify({ ...onboarding, completedSteps: ['welcome'] })
            );
          }
          return new Response(JSON.stringify(profile));
        });
      try {
        useAppShellStore.getState().reset();
        await restoreAppShellSession(
          createLiveAuthService(bridge),
          () => true,
          createLiveIdentityService()
        );
        const restored = useAppShellStore.getState();
        const destination = resolveEntryRoute({
          ...restored,
          now: liveSession.issuedAt + 1,
          firstLaunchOnboardingCompleted: false
        });
        expect(destination).toBe(
          outcome === 'refreshed' ? '/(tabs)/home' : '/(public)/auth-pending'
        );
        expect(meTokens).toEqual(
          outcome === 'session-changed'
            ? ['Bearer cached-token']
            : ['Bearer cached-token', 'Bearer replacement-token']
        );
      } finally {
        request.mockRestore();
        useAppShellStore.setState(shell);
        if (originalApiUrl === undefined)
          delete process.env.EXPO_PUBLIC_API_URL;
        else process.env.EXPO_PUBLIC_API_URL = originalApiUrl;
      }
    }
  );

  test.each(
    (['getProfile', 'getProfileSetup', 'saveProfileSetup'] as const).flatMap(
      (operation) =>
        [null, 'contact@example.test'].map((email) => ({ operation, email }))
    )
  )(
    '$operation persists masked Google identity while preserving contact email $email',
    async ({ operation, email }) => {
      const local = userProfileSchema.parse({
        name: null,
        avatar: 'default',
        phone: null,
        googleAccount: null,
        email,
        country: 'SA',
        currency: 'SAR',
        timeZone: 'Asia/Riyadh',
        completion: [],
        version: 1
      });
      const saveLocalProfile = jest.fn(async (value: UserProfile) => {
        userProfileSchema.parse(value);
      });
      const service = createLiveIdentityService({
        loadLocalProfile: async () => local,
        saveLocalProfile,
        request: async (path) =>
          path === '/api/v1/me'
            ? profile
            : path.endsWith('/preferences')
              ? {
                  ...preferences,
                  defaultCurrency: 'SAR',
                  currencySelectionRequired: false
                }
              : onboarding
      });
      if (operation === 'saveProfileSetup') {
        await service.saveProfileSetup(
          { name: 'Owner', currency: 'SAR' },
          { profile: local, preferences, onboarding, complete: false },
          'masked-contact'
        );
      } else {
        await service[operation]();
      }
      expect(saveLocalProfile).toHaveBeenCalledWith(
        expect.objectContaining({ googleAccount: 'a***@example.test', email }),
        undefined
      );
    }
  );

  test('stops the remaining profile setup writes when the owner changes during the first request', async () => {
    let owner = liveSession.userId;
    let finish!: (value: unknown) => void;
    const delayed = new Promise((resolve) => {
      finish = resolve;
    });
    const writes: string[] = [];
    const service = createLiveIdentityService({
      getOwnerId: () => owner,
      request: async (path, options) => {
        if (options?.method) {
          writes.push(path);
          if (path === '/api/v1/me') return delayed;
        }
        return path === '/api/v1/me'
          ? profile
          : path.endsWith('/preferences')
            ? preferences
            : onboarding;
      }
    });
    const snapshot = await service.getProfileSetup();
    const pending = service.saveProfileSetup(
      { name: 'Old owner edit', currency: 'SAR' },
      snapshot,
      'owner-switch-test'
    );
    owner = 'user_live_replacement';
    finish({ ...profile, displayName: 'Old owner edit' });
    await expect(pending).rejects.toMatchObject({ code: 'session_expired' });
    expect(writes).toEqual(['/api/v1/me']);
  });
  test('rejects a late profile response after an owner switch before writing local profile data', async () => {
    let owner = liveSession.userId;
    let finish!: (value: unknown) => void;
    const delayed = new Promise((resolve) => {
      finish = resolve;
    });
    const saveLocalProfile = jest.fn();
    const service = createLiveIdentityService({
      getOwnerId: () => owner,
      saveLocalProfile,
      request: async (path) =>
        path === '/api/v1/me'
          ? delayed
          : path.endsWith('/preferences')
            ? preferences
            : onboarding
    });
    const pending = service.getProfileSetup();
    owner = 'user_live_replacement';
    finish(profile);
    await expect(pending).rejects.toMatchObject({ code: 'session_expired' });
    expect(saveLocalProfile).not.toHaveBeenCalled();
  });
  const profile = {
    id: liveSession.userId,
    displayName: null,
    primaryEmailMasked: 'a***@example.test',
    phoneMasked: null,
    locale: 'ar' as const,
    timezone: 'Asia/Riyadh',
    status: 'active' as const,
    version: 2
  };
  const preferences = {
    defaultCurrency: 'XXX',
    language: 'ar' as const,
    theme: 'system' as const,
    calendar: 'gregorian' as const,
    weekStart: 6,
    privacySettings: {},
    version: 3
  };
  test('merges amount privacy after a concurrent unrelated preference change', async () => {
    const current = {
      ...preferences,
      defaultCurrency: 'SAR',
      currencySelectionRequired: false,
      privacySettings: { hideBalances: false, trackingPersonalization: true }
    };
    const latest = { ...current, language: 'en', version: 4 };
    const request = jest
      .fn()
      .mockResolvedValueOnce(current)
      .mockRejectedValueOnce(new HttpError('conflict', 409))
      .mockResolvedValueOnce(latest)
      .mockResolvedValueOnce({
        ...latest,
        privacySettings: {
          ...latest.privacySettings,
          hideAmountsOnLockScreen: false
        },
        version: 5
      });
    const client = createNotificationAmountPrivacyClient('owner', request);
    await expect(
      client.update({ hideAmountsOnLockScreen: false }, 'privacy-change-123')
    ).resolves.toEqual({
      hideBalances: false,
      hideAmountsOnLockScreen: false
    });
    expect(request.mock.calls[3][1].body).toEqual({
      defaultCurrency: 'SAR',
      language: 'en',
      theme: 'system',
      calendar: 'gregorian',
      weekStart: 6,
      privacySettings: {
        hideBalances: false,
        trackingPersonalization: true,
        hideAmountsOnLockScreen: false
      },
      expectedVersion: 4
    });
    expect(request.mock.calls[0][1].headers.Accept).toContain(
      'notification-amount-privacy=1'
    );
  });
  test('preserves a concurrent explicit hide and fails the pending opt-in', async () => {
    const request = jest
      .fn()
      .mockResolvedValueOnce(preferences)
      .mockRejectedValueOnce(new HttpError('conflict', 409))
      .mockResolvedValueOnce({
        ...preferences,
        version: 4,
        privacySettings: { hideBalances: true }
      });
    const client = createNotificationAmountPrivacyClient('owner', request);
    await expect(
      client.update(
        { hideBalances: false, hideAmountsOnLockScreen: false },
        'privacy-change-123'
      )
    ).rejects.toMatchObject({ status: 409 });
    expect(request).toHaveBeenCalledTimes(3);
  });
  const onboarding = {
    step: 'welcome' as const,
    completedSteps: [] as string[],
    completedAt: null,
    version: 4
  };
  const storedProfile = userProfileSchema.parse({
    name: 'Saved owner',
    avatar: 'default',
    phone: null,
    googleAccount: 'a***@example.test',
    email: null,
    country: 'SA',
    currency: 'SAR',
    timeZone: 'Asia/Riyadh',
    completion: [],
    version: 2
  });

  test('derives account completion from remote welcome and defaults unsupported currency to SAR', async () => {
    const request = jest.fn(async (path: string) => {
      if (path === '/api/v1/me') return profile;
      if (path === '/api/v1/me/preferences') return preferences;
      if (path === '/api/v1/me/onboarding') return onboarding;
      throw new Error(`unexpected path ${path}`);
    });
    const service = createLiveIdentityService({ request });

    await expect(service.getProfileSetup()).resolves.toMatchObject({
      complete: false,
      profile: { name: null, currency: 'SAR', version: 2 },
      preferences: { defaultCurrency: 'XXX', version: 3 },
      onboarding: { step: 'welcome', completedSteps: [], version: 4 }
    });
  });

  test('waits for new-owner provisioning before reading dependent setup records', async () => {
    let provisioned = false;
    const request = async (path: string) => {
      if (path === '/api/v1/me') {
        await Promise.resolve();
        provisioned = true;
        return profile;
      }
      if (!provisioned) throw new Error('PROFILE_INACTIVE');
      if (path === '/api/v1/me/preferences') return preferences;
      if (path === '/api/v1/me/onboarding') return onboarding;
      throw new Error(`unexpected path ${path}`);
    };
    await expect(
      createLiveIdentityService({
        request,
        getOwnerId: () => liveSession.userId,
        loadLocalProfile: async () => null
      }).getProfileSetup()
    ).resolves.toMatchObject({
      complete: false,
      onboarding: { completedSteps: [] }
    });
  });

  test('overlaps independent setup reads for an owner with a saved profile without publishing unverified data', async () => {
    let finishProfile!: (value: typeof profile) => void;
    const delayedProfile = new Promise<typeof profile>((resolve) => {
      finishProfile = resolve;
    });
    const paths: string[] = [];
    const saveLocalProfile = jest.fn();
    const service = createLiveIdentityService({
      getOwnerId: () => liveSession.userId,
      loadLocalProfile: async () => storedProfile,
      saveLocalProfile,
      request: async (path) => {
        paths.push(path);
        return path === '/api/v1/me'
          ? delayedProfile
          : path.endsWith('/preferences')
            ? preferences
            : onboarding;
      }
    });
    const pending = service.getProfileSetup();
    try {
      for (let index = 0; index < 20; index++) await Promise.resolve();
      expect(paths).toEqual(
        expect.arrayContaining([
          '/api/v1/me',
          '/api/v1/me/preferences',
          '/api/v1/me/onboarding'
        ])
      );
      expect(saveLocalProfile).not.toHaveBeenCalled();
    } finally {
      finishProfile(profile);
    }
    await expect(pending).resolves.toMatchObject({
      profile: { version: 2 },
      complete: false
    });
  });

  test.each(['forbidden', 'provider_unavailable'] as const)(
    'does not publish a saved profile when concurrent server validation returns %s',
    async (code) => {
      const failure = new HttpError(code, code === 'forbidden' ? 403 : 503);
      const saveLocalProfile = jest.fn();
      const service = createLiveIdentityService({
        getOwnerId: () => liveSession.userId,
        loadLocalProfile: async () => storedProfile,
        saveLocalProfile,
        request: async (path) => {
          if (path === '/api/v1/me') throw failure;
          return path.endsWith('/preferences') ? preferences : onboarding;
        }
      });
      await expect(service.getProfileSetup()).rejects.toBe(failure);
      expect(saveLocalProfile).not.toHaveBeenCalled();
    }
  );

  test('reopens legacy completed welcome when the server requires currency selection', async () => {
    const service = createLiveIdentityService({
      request: async (path) =>
        path === '/api/v1/me'
          ? profile
          : path.endsWith('/preferences')
            ? {
                ...preferences,
                defaultCurrency: 'SAR',
                currencySelectionRequired: true
              }
            : {
                ...onboarding,
                step: 'tracking_intro',
                completedSteps: ['welcome']
              }
    });
    await expect(service.getProfileSetup()).resolves.toMatchObject({
      complete: false,
      preferences: { currencySelectionRequired: true }
    });
  });

  test('keeps completed welcome incomplete when an old API omits currency provenance', async () => {
    const service = createLiveIdentityService({
      request: async (path) =>
        path === '/api/v1/me'
          ? profile
          : path.endsWith('/preferences')
            ? { ...preferences, defaultCurrency: 'SAR' }
            : {
                ...onboarding,
                step: 'complete',
                completedSteps: ['welcome', 'complete'],
                completedAt: '2026-10-10T00:00:00.000Z'
              }
    });
    await expect(service.getProfileSetup()).resolves.toMatchObject({
      complete: false
    });
  });

  test('preserves completed welcome when the negotiated server proves configured currency', async () => {
    const service = createLiveIdentityService({
      request: async (path) =>
        path === '/api/v1/me'
          ? profile
          : path.endsWith('/preferences')
            ? {
                ...preferences,
                defaultCurrency: 'SAR',
                currencySelectionRequired: false
              }
            : {
                ...onboarding,
                step: 'tracking_intro',
                completedSteps: ['welcome']
              }
    });
    await expect(service.getProfileSetup()).resolves.toMatchObject({
      complete: true
    });
  });

  test('rejects missing server currency confirmation before completing welcome or saving local setup', async () => {
    const writes: string[] = [];
    const localSaves: UserProfile[] = [];
    const service = createLiveIdentityService({
      saveLocalProfile: async (value) => {
        localSaves.push(value);
      },
      request: async (path, options) => {
        if (options?.method) writes.push(path);
        return path === '/api/v1/me'
          ? { ...profile, displayName: 'New customer' }
          : path.endsWith('/preferences')
            ? { ...preferences, defaultCurrency: 'AED' }
            : {
                ...onboarding,
                step: 'tracking_intro',
                completedSteps: ['welcome']
              };
      }
    });
    const snapshot = await service.getProfileSetup();
    localSaves.length = 0;
    await expect(
      service.saveProfileSetup(
        { name: 'New customer', currency: 'AED' },
        snapshot,
        'legacy-no-proof'
      )
    ).rejects.toMatchObject({ code: 'contract_mismatch' });
    expect(writes).toEqual(['/api/v1/me', '/api/v1/me/preferences']);
    expect(localSaves).toEqual([]);
  });

  test('opts into currency onboarding status when the preference server preserves legacy clients', async () => {
    const service = createLiveIdentityService({
      request: async (path, options) => {
        if (path === '/api/v1/me') return profile;
        if (path.endsWith('/preferences')) {
          const current =
            (options?.headers as Record<string, string> | undefined)?.Accept ===
            'application/json; currency-onboarding=1';
          return {
            ...preferences,
            defaultCurrency: 'SAR',
            ...(current ? { currencySelectionRequired: true } : {})
          };
        }
        return {
          ...onboarding,
          step: 'tracking_intro',
          completedSteps: ['welcome']
        };
      }
    });
    await expect(service.getProfileSetup()).resolves.toMatchObject({
      complete: false,
      preferences: { currencySelectionRequired: true }
    });
  });

  test('keeps onboarding incomplete when a selected currency is unavailable on the server', async () => {
    const service = createLiveIdentityService({
      request: async (path, options) =>
        path === '/api/v1/me'
          ? profile
          : path.endsWith('/preferences')
            ? {
                ...preferences,
                defaultCurrency: options?.method ? 'AED' : 'SAR',
                currencySelectionRequired: true
              }
            : onboarding
    });
    const snapshot = await service.getProfileSetup();
    await expect(
      service.saveProfileSetup(
        { name: 'New customer', currency: 'AED' },
        snapshot,
        'disabled-currency'
      )
    ).rejects.toMatchObject({ code: 'validation_error' });
  });

  test('completes profile setup through the HTTP transport with currency negotiation', async () => {
    const writes: string[] = [];
    const saveLocalProfile = jest.fn();
    const transport = jest.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        const path = new URL(String(url)).pathname;
        const writing = init?.method === 'PUT' || init?.method === 'PATCH';
        if (writing) writes.push(path);
        let value: unknown;
        if (path === '/api/v1/me') value = profile;
        else if (path === '/api/v1/me/preferences') {
          value = {
            ...preferences,
            ...(new Headers(init?.headers)
              .get('accept')
              ?.includes('currency-onboarding=1')
              ? { currencySelectionRequired: !writing }
              : {})
          };
        } else if (path === '/api/v1/me/onboarding') {
          value = writing
            ? {
                ...onboarding,
                step: 'tracking_intro',
                completedSteps: ['welcome']
              }
            : onboarding;
        } else throw new Error('unexpected fixture request');
        return new Response(JSON.stringify(value), { status: 200 });
      }
    );
    const service = createLiveIdentityService({
      saveLocalProfile,
      request: (path, options) =>
        requestJson(path, z.unknown(), {
          ...options,
          baseUrl: 'https://inert.invalid',
          token: 'fixture-token',
          request: transport
        })
    });
    const snapshot = await service.getProfileSetup();
    saveLocalProfile.mockClear();
    await expect(
      service.saveProfileSetup(
        { name: 'Fixture customer', currency: 'SAR' },
        snapshot,
        'profile-transport-test'
      )
    ).resolves.toMatchObject({
      value: {
        complete: true,
        preferences: { currencySelectionRequired: false }
      }
    });
    expect(writes).toEqual([
      '/api/v1/me',
      '/api/v1/me/preferences',
      '/api/v1/me/onboarding'
    ]);
    expect(saveLocalProfile).toHaveBeenCalledTimes(1);
  });

  test('saves name and currency before marking welcome complete', async () => {
    const calls: { path: string; options: Record<string, unknown> }[] = [];
    const request = jest.fn(
      async (path: string, options: Record<string, unknown> = {}) => {
        if (!options.method) {
          if (path === '/api/v1/me') return profile;
          if (path === '/api/v1/me/preferences')
            return { ...preferences, defaultCurrency: 'SAR' };
          if (path === '/api/v1/me/onboarding') return onboarding;
        }
        calls.push({ path, options });
        if (path === '/api/v1/me')
          return { ...profile, displayName: 'Adel Mohamed', version: 3 };
        if (path === '/api/v1/me/preferences')
          return {
            ...preferences,
            defaultCurrency: 'AED',
            version: 4,
            currencySelectionRequired: false
          };
        if (path === '/api/v1/me/onboarding')
          return {
            step: 'tracking_intro',
            completedSteps: ['welcome'],
            completedAt: null,
            version: 5
          };
        throw new Error(`unexpected path ${path}`);
      }
    );
    const service = createLiveIdentityService({ request });
    const snapshot = await service.getProfileSetup();

    await expect(
      service.saveProfileSetup(
        { name: '  Adel Mohamed  ', currency: 'AED' },
        snapshot,
        'profile-setup-123'
      )
    ).resolves.toMatchObject({
      value: {
        complete: true,
        profile: { name: 'Adel Mohamed', currency: 'AED', version: 3 },
        preferences: { defaultCurrency: 'AED', version: 4 },
        onboarding: {
          step: 'tracking_intro',
          completedSteps: ['welcome'],
          version: 5
        }
      }
    });
    expect(calls.map(({ path }) => path)).toEqual([
      '/api/v1/me',
      '/api/v1/me/preferences',
      '/api/v1/me/onboarding'
    ]);
    expect(calls[0]?.options).toMatchObject({
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'profile-setup-123-profile' },
      body: { displayName: 'Adel Mohamed', expectedVersion: 2 }
    });
    expect(calls[1]?.options).toMatchObject({
      method: 'PUT',
      headers: { 'Idempotency-Key': 'profile-setup-123-preferences' },
      body: {
        defaultCurrency: 'AED',
        currencySelectionConfirmed: true,
        language: 'ar',
        theme: 'system',
        calendar: 'gregorian',
        weekStart: 6,
        privacySettings: {},
        expectedVersion: 3
      }
    });
    expect(calls[2]?.options).toMatchObject({
      method: 'PUT',
      headers: { 'Idempotency-Key': 'profile-setup-123-onboarding' },
      body: {
        step: 'tracking_intro',
        completedSteps: ['welcome'],
        complete: false,
        expectedVersion: 4
      }
    });
  });

  test('preserves profile completion when later tracking onboarding is saved', async () => {
    const request = jest.fn(
      async (_path: string, options?: { body?: unknown }) => {
        if (!options)
          return {
            step: 'tracking_intro',
            completedSteps: ['welcome'],
            completedAt: null,
            version: 8
          };
        return {
          step: 'permission_education',
          completedSteps: ['welcome', 'tracking_intro'],
          completedAt: null,
          version: 9
        };
      }
    );
    const service = createLiveIdentityService({ request });
    await service.loadProgress();
    await service.saveProgress({
      platformPath: 'android',
      status: 'in_progress',
      completedSteps: ['tracking_intro'],
      skippedSteps: [],
      currentStep: 'permission_education',
      permissionEducationSeen: true,
      trackingPreference: null,
      updatedAt: 10
    });

    expect(request).toHaveBeenLastCalledWith(
      '/api/v1/me/onboarding',
      expect.objectContaining({
        body: expect.objectContaining({
          completedSteps: ['welcome', 'tracking_intro'],
          expectedVersion: 8
        })
      })
    );
  });
});

describe('assistant Clerk token capture', () => {
  test('coalesces concurrent same-session token requests and uses the SDK valid-token cache', async () => {
    let release!: (token: string) => void;
    const pending = new Promise<string>((resolve) => {
      release = resolve;
    });
    const bridge = clerkBridge({ getToken: jest.fn(() => pending) });
    registerLiveClerkBridge(bridge);
    const first = captureLiveAssistantClerkIdentity();
    const second = captureLiveAssistantClerkIdentity();
    for (let step = 0; step < 10; step++) await Promise.resolve();
    release('assistant-token');
    const identities = await Promise.all([first, second]);
    expect(identities.map(({ userId, token }) => ({ userId, token }))).toEqual([
      { userId: liveSession.userId, token: 'assistant-token' },
      { userId: liveSession.userId, token: 'assistant-token' }
    ]);
    expect(bridge.getToken).toHaveBeenCalledTimes(1);
    expect(bridge.getToken).toHaveBeenCalledWith({ skipCache: false });
    await captureLiveAssistantClerkIdentity();
    expect(bridge.getToken).toHaveBeenCalledTimes(2);
    await captureLiveClerkIdentity();
    expect(bridge.getToken).toHaveBeenLastCalledWith({ skipCache: true });
  });

  test('rejects a token that resolves after an account switch and gives the new owner a separate flight', async () => {
    let current = liveSession;
    let release!: (token: string) => void;
    const bridge = clerkBridge({
      getSession: jest.fn(async () => current),
      getToken: jest
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<string>((resolve) => {
              release = resolve;
            })
        )
        .mockResolvedValue('owner-b-token')
    });
    registerLiveClerkBridge(bridge);
    const first = captureLiveAssistantClerkIdentity().then(
      () => 'unexpected-success',
      (error: { code: string }) => error.code
    );
    for (let step = 0; step < 10; step++) await Promise.resolve();
    current = { ...liveSession, id: 'session-b', userId: 'owner-b' };
    await expect(captureLiveAssistantClerkIdentity()).resolves.toMatchObject({
      userId: 'owner-b',
      token: 'owner-b-token'
    });
    release('late-owner-a-token');
    expect(await first).toBe('session_expired');
  });

  test('rejects a late token when the bridge is replaced even with identical session IDs', async () => {
    let release!: (token: string) => void;
    registerLiveClerkBridge(
      clerkBridge({
        getToken: jest.fn(
          () =>
            new Promise<string>((resolve) => {
              release = resolve;
            })
        )
      })
    );
    const first = captureLiveAssistantClerkIdentity().then(
      () => 'unexpected-success',
      (error: { code: string }) => error.code
    );
    for (let step = 0; step < 10; step++) await Promise.resolve();
    registerLiveClerkBridge(clerkBridge());
    release('late-token');
    expect(await first).toBe('session_expired');
  });

  test('clears rejected flights so the same owner can recover', async () => {
    const bridge = clerkBridge({
      getToken: jest
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue('recovered')
    });
    registerLiveClerkBridge(bridge);
    await expect(captureLiveAssistantClerkIdentity()).rejects.toThrow(
      'offline'
    );
    await expect(captureLiveAssistantClerkIdentity()).resolves.toMatchObject({
      token: 'recovered'
    });
  });

  test('rejects a captured identity after sign-out', async () => {
    let signedIn = true;
    registerLiveClerkBridge(
      clerkBridge({
        getSession: jest.fn(async () => (signedIn ? liveSession : null))
      })
    );
    const captured = await captureLiveAssistantClerkIdentity();
    signedIn = false;
    await expect(captured.assertCurrent()).rejects.toMatchObject({
      code: 'session_expired'
    });
    await expect(captureLiveAssistantClerkIdentity()).rejects.toMatchObject({
      code: 'session_expired'
    });
  });
});

test('a stalled assistant token flight does not pin later recovery attempts', async () => {
  const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
  let release!: (token: string) => void;
  try {
    const bridge = clerkBridge({
      getToken: jest
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<string>((resolve) => {
              release = resolve;
            })
        )
        .mockResolvedValue('recovered-token')
    });
    registerLiveClerkBridge(bridge);
    const original = captureLiveAssistantClerkIdentity();
    for (let step = 0; step < 10; step++) await Promise.resolve();
    clock.mockReturnValue(16000);
    const recovery = captureLiveAssistantClerkIdentity();
    for (let step = 0; step < 10; step++) await Promise.resolve();
    release('old-flight-token');
    await original;
    await expect(recovery).resolves.toMatchObject({ token: 'recovered-token' });
  } finally {
    clock.mockRestore();
  }
});

test.each([false, true])(
  'deletion never dispatches for an owner switched before or during token resolution (%s)',
  async (duringToken) => {
    const originalFetch = global.fetch;
    const originalApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = 'https://inert.invalid';
    const request = jest.fn().mockResolvedValue({
      ok: true,
      status: 202,
      json: async () => ({
        id: 'deletion-fenced',
        status: 'verified',
        requestedAt: '2026-10-16T00:00:00.000Z',
        coolingOffEndsAt: '2026-10-19T00:00:00.000Z',
        completedAt: null,
        retainedCategories: [],
        version: 1
      })
    });
    global.fetch = request;
    let current = duringToken
      ? liveSession
      : { ...liveSession, userId: 'user_other_owner', id: 'sess_other' };
    registerLiveClerkBridge(
      clerkBridge({
        getSession: async () => current,
        getToken: async () => {
          current = {
            ...liveSession,
            userId: 'user_other_owner',
            id: 'sess_other'
          };
          return 'other-owner-token';
        }
      })
    );
    try {
      const service = createLiveIdentityService({
        getOwnerId: () => liveSession.userId
      });
      await expect(
        service.requestPrivacyAction(
          'account_deletion',
          'owner-fenced-operation'
        )
      ).rejects.toMatchObject({ code: 'session_expired' });
      expect(request).not.toHaveBeenCalled();
    } finally {
      global.fetch = originalFetch;
      if (originalApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
      else process.env.EXPO_PUBLIC_API_URL = originalApiUrl;
    }
  }
);

it('maps owner security events and pagination without carrying metadata into UI state', async () => {
  const request = jest.fn(async (_path: string) => ({
    items: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        eventType: 'privacy.export_ready',
        severity: 'info',
        occurredAt: '2026-10-24T00:00:00.000Z',
        safeMetadata: { token: 'never-render-this' }
      }
    ],
    nextCursor: 'next-page'
  }));
  const service = createLiveIdentityService({ request });
  const page = await service.listSecurityEvents('previous-page');
  expect(request.mock.calls[0][0]).toContain('cursor=previous-page');
  expect(page.nextCursor).toBe('next-page');
  expect(page.items[0]).toMatchObject({ eventType: 'privacy.export_ready' });
  expect(JSON.stringify(page)).not.toContain('never-render-this');
});

it('reads a ready export with a validated HTTPS signed download link', async () => {
  const value = {
    id: 'export-owner',
    status: 'ready',
    scope: ['identity@1'],
    requestedAt: '2026-10-24T00:00:00.000Z',
    expiresAt: '2026-10-25T00:00:00.000Z',
    version: 2,
    basename: 'masarifi-privacy-export.zip',
    mediaType: 'application/zip',
    downloadUrl: 'https://storage.example.test/signed',
    downloadUrlExpiresAt: '2026-10-24T01:00:00.000Z'
  };
  const request = jest.fn(async () => value);
  const service = createLiveIdentityService({ request });
  await expect(service.getPrivacyExport(value.id)).resolves.toEqual(value);
  request.mockResolvedValueOnce({
    ...value,
    downloadUrl: 'http://unsafe.example.test/signed'
  });
  await expect(service.getPrivacyExport(value.id)).rejects.toMatchObject({
    code: 'contract_mismatch'
  });
});


test.each([
  ['read', captureLiveReadClerkIdentity],
  ['assistant', captureLiveAssistantClerkIdentity]
] as const)(
  '%s cached-only reads stay offline while Clerk has not restored its session, without losing local authorization',
  async (_kind, capture) => {
    const previousSession = useAppShellStore.getState().session;
    const previousLock = useAppShellStore.getState().privacyLock;
    const bridge = clerkBridge({ getSession: jest.fn(async () => null) });
    registerLiveClerkBridge(bridge);
    useAppShellStore.setState({
      session: {
        status: 'authenticated',
        userId: liveSession.userId,
        method: 'google',
        issuedAt: 1,
        expiresAt: 9999999999999,
        restoration: 'local'
      },
      privacyLock: {
        enabled: true,
        autoLockDuration: 'immediate',
        appLockStatus: 'unlocked'
      }
    });
    try {
      await expect(capture()).rejects.toMatchObject({
        code: 'provider_unavailable',
        status: 503
      });
      expect(bridge.getToken).not.toHaveBeenCalled();
    } finally {
      useAppShellStore.setState({
        session: previousSession,
        privacyLock: previousLock
      });
    }
  }
);

test.each([
  ['read', captureLiveReadClerkIdentity],
  ['assistant', captureLiveAssistantClerkIdentity]
] as const)(
  '%s cached-only read fallback cannot pass a locked privacy gate',
  async (_kind, capture) => {
    const previousSession = useAppShellStore.getState().session;
    const previousLock = useAppShellStore.getState().privacyLock;
    registerLiveClerkBridge(
      clerkBridge({ getSession: jest.fn(async () => null) })
    );
    useAppShellStore.setState({
      session: {
        status: 'authenticated',
        userId: liveSession.userId,
        method: 'google',
        issuedAt: 1,
        expiresAt: 9999999999999,
        restoration: 'local'
      },
      privacyLock: {
        enabled: true,
        autoLockDuration: 'immediate',
        appLockStatus: 'locked'
      }
    });
    try {
      await expect(capture()).rejects.toMatchObject({
        code: 'session_expired',
        status: 401
      });
    } finally {
      useAppShellStore.setState({
        session: previousSession,
        privacyLock: previousLock
      });
    }
  }
);

test.each([
  ['read', captureLiveReadClerkIdentity],
  ['assistant', captureLiveAssistantClerkIdentity]
] as const)(
  '%s credentials cannot cross from a different Clerk owner into the displayed owner scope',
  async (_kind, capture) => {
    const previousSession = useAppShellStore.getState().session;
    const bridge = clerkBridge({
      getSession: jest.fn(async () => ({ ...liveSession, userId: 'owner-b' }))
    });
    registerLiveClerkBridge(bridge);
    useAppShellStore.setState({
      session: {
        status: 'authenticated',
        userId: liveSession.userId,
        method: 'google',
        issuedAt: 1,
        expiresAt: 9999999999999,
        restoration: 'restored'
      }
    });
    try {
      await expect(capture()).rejects.toMatchObject({
        code: 'session_expired',
        status: 401
      });
      expect(bridge.getToken).not.toHaveBeenCalled();
    } finally {
      useAppShellStore.setState({ session: previousSession });
    }
  }
);

test('cached-only DEV access cannot provide a remote financial credential', async () => {
  const previousSession = useAppShellStore.getState().session;
  const previousLock = useAppShellStore.getState().privacyLock;
  const bridge = clerkBridge();
  registerLiveClerkBridge(bridge);
  useAppShellStore.setState({
    session: {
      status: 'authenticated',
      userId: liveSession.userId,
      method: 'google',
      issuedAt: 1,
      expiresAt: 9999999999999,
      restoration: 'local'
    },
    privacyLock: {
      enabled: true,
      autoLockDuration: 'immediate',
      appLockStatus: 'unlocked'
    }
  });
  try {
    await expect(captureLiveClerkOwner()).resolves.toMatchObject({
      userId: liveSession.userId
    });
    await expect(getLiveClerkToken()).rejects.toMatchObject({
      code: 'provider_unavailable',
      status: 503
    });
    await expect(captureLiveClerkIdentity()).rejects.toMatchObject({
      code: 'provider_unavailable',
      status: 503
    });
    expect(bridge.getToken).not.toHaveBeenCalled();
  } finally {
    useAppShellStore.setState({
      session: previousSession,
      privacyLock: previousLock
    });
  }
});
