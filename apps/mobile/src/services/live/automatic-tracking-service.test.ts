import {
  configureAutomaticTrackingTokenProvider,
  createLiveAutomaticTrackingService
} from './automatic-tracking-service';
import { registerLiveClerkBridge, type LiveClerkBridge } from './auth-service';
import { defaultSnapshot } from '@masarifi/transaction-parser';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { usePreferenceStore } from '@/state/preferences';
import { buildPreferences } from '@/domain/foundation';
import { spawnSync } from 'node:child_process';
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn()
}));

jest.mock('@/config/mobile-automation', () => {
  const actual = jest.requireActual('@/config/mobile-automation');
  return {
    isMobileAutomationEnabled: (url?: string) =>
      actual.isMobileAutomationEnabled(url, { ...process.env })
  };
});
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { android: { package: 'com.masarifi.mobile' } } }
}));
jest.mock('../platform/phone-notification-service', () => ({
  phoneNotificationService: { getPermission: jest.fn(async () => 'granted') },
  getDeviceRegistration: async () => ({
    deviceFingerprint: 'synthetic-fingerprint',
    platform: 'android',
    appVersion: '1.0.0'
  })
}));
jest.mock('../tracking-source-preferences', () => ({
  trackingSourcePreferences: { load: async () => ({ smsActivationId: '42' }) }
}));
jest.mock('../tracking-device', () => ({
  getTrackingDeviceId: async () => 'aaaaaaaa-1111-4111-8111-111111111111'
}));

function registerIdentity(
  identity: Pick<LiveClerkBridge, 'getSession' | 'getToken'>
) {
  registerLiveClerkBridge({
    ...identity,
    startPhone: jest.fn(),
    verifyPhone: jest.fn(),
    resendPhone: jest.fn(),
    signInWithGoogle: jest.fn(),
    reverifyConflict: jest.fn(),
    signOut: jest.fn()
  });
}

jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: () => Promise.resolve('event-source-digest'),
  randomUUID: () => '00000000-0000-4000-8000-000000000001'
}));

function response(value: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

const developmentBuild = JSON.parse(
  spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import {createDevelopmentLaunch} from './scripts/staging-development.mjs'; const {env}=createDevelopmentLaunch('config',[],{EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_live_bWFzYXJpZmkudGVzdCQ'}); console.log(JSON.stringify({apiUrl:env.EXPO_PUBLIC_API_URL,variant:env.EXPO_PUBLIC_APP_VARIANT,mode:env.EXPO_PUBLIC_CLIENT_MODE}));"
    ],
    { cwd: process.cwd(), encoding: 'utf8' }
  ).stdout
) as { apiUrl: string; variant: string; mode: string };

function managedTrackingEnvironment() {
  const previous = { ...process.env };
  const platform = Platform.OS;
  const packageName = Constants.expoConfig!.android!.package;
  Object.defineProperty(Platform, 'OS', {
    configurable: true,
    value: 'android'
  });
  Constants.expoConfig!.android!.package = 'com.masarifi.mobile.dev';
  process.env.EXPO_PUBLIC_MOBILE_AUTOMATION_ENABLED = 'true';
  process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
  process.env.EXPO_PUBLIC_API_URL = developmentBuild.apiUrl;
  process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY = 'pk_live_bWFzYXJpZmkudGVzdCQ';
  return () => {
    process.env = previous;
    Constants.expoConfig!.android!.package = packageName;
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: platform
    });
  };
}

function managedRuleResponse() {
  return response({
    snapshot: defaultSnapshot,
    configurationHash: 'event-source-digest',
    rolloutMode: 'automatic',
    keywords: [],
    senders: []
  });
}

describe('live automatic tracking adapter', () => {
  it('never leaves an SDK validation between final capture consent and HTTP dispatch', async () => {
    let checked = false,
      posted = false,
      enabled = true;
    registerIdentity({
      getSession: async () => {
        if (checked && !posted) enabled = false;
        return {
          id: 'session-a',
          userId: 'owner-a',
          method: 'google',
          issuedAt: 1,
          expiresAt: 99
        };
      },
      getToken: async () => 'fresh-token'
    });
    const service = createLiveAutomaticTrackingService({
      request: async () => {
        expect(enabled).toBe(true);
        posted = true;
        return response({ resource: importSession('received') });
      }
    });
    const prepared = await service.prepareImportSubmission!(
      'owner-a',
      async () => {
        checked = true;
        if (!enabled) throw Error('ios_shortcut_disabled');
      }
    );
    await expect(
      prepared(
        { schemaVersion: 1, sourceType: 'manual', events: [] },
        'ios:final-dispatch',
        'owner-a'
      )
    ).resolves.toMatchObject({ id: 'session-1' });
  });
  it('retains an owned POST receipt if capture consent changes after dispatch', async () => {
    registerIdentity({
      getSession: async () => ({
        id: 'session-a',
        userId: 'owner-a',
        method: 'google',
        issuedAt: 1,
        expiresAt: 99
      }),
      getToken: async () => 'fresh-token'
    });
    let enabled = true;
    const service = createLiveAutomaticTrackingService({
      request: async () => {
        enabled = false;
        return response({ resource: importSession('received') });
      }
    });
    const prepared = await service.prepareImportSubmission!(
      'owner-a',
      async () => {
        if (!enabled) throw Error('ios_shortcut_disabled');
      }
    );
    await expect(
      prepared(
        { schemaVersion: 1, sourceType: 'manual', events: [] },
        'ios:receipt-consent',
        'owner-a'
      )
    ).resolves.toMatchObject({ id: 'session-1' });
  });
  it('rechecks iOS capture consent after token preparation and before sending HTTP', async () => {
    registerIdentity({
      getSession: async () => ({
        id: 'session-a',
        userId: 'owner-a',
        method: 'google',
        issuedAt: 1,
        expiresAt: 99
      }),
      getToken: async () => 'fresh-token'
    });
    let enabled = true;
    const request = jest.fn(async () =>
      response({ resource: importSession('received') })
    );
    const service = createLiveAutomaticTrackingService({ request });
    const prepared = await service.prepareImportSubmission!(
      'owner-a',
      async () => {
        if (!enabled) throw Error('ios_shortcut_disabled');
      }
    );
    enabled = false;
    await expect(
      prepared(
        {
          schemaVersion: 1,
          sourceType: 'manual',
          sourceChannel: 'ios_shortcut',
          events: []
        },
        'ios:consent-test',
        'owner-a'
      )
    ).rejects.toThrow('ios_shortcut_disabled');
    expect(request).not.toHaveBeenCalled();
  });
  it.each([401, 403])(
    'withholds saved tracking history after an authoritative HTTP %s denial',
    async (status) => {
      const service = createLiveAutomaticTrackingService({
        token: async () => 'token',
        request: jest
          .fn()
          .mockResolvedValue(response({ code: 'ACCESS_DENIED' }, status))
      });
      await expect(service.listHistory()).rejects.toMatchObject({
        code: 'permission_required'
      });
    }
  );
  it.each([
    [
      'com.masarifi.mobile.dev',
      true,
      'live',
      'https://api.staging.masarifiratibi.com',
      'POST'
    ],
    [
      'com.masarifi.mobile',
      true,
      'live',
      'https://api.staging.masarifiratibi.com',
      'POST'
    ],
    [
      'com.masarifi.mobile.dev.privacy',
      true,
      'live',
      'https://api.staging.masarifiratibi.com',
      'GET'
    ],
    [
      'com.masarifi.mobile.dev',
      false,
      'live',
      'https://api.staging.masarifiratibi.com',
      'GET'
    ],
    [
      'com.masarifi.mobile.dev',
      true,
      'demo',
      'https://api.staging.masarifiratibi.com',
      'GET'
    ],
    [
      'com.masarifi.mobile.dev',
      true,
      'live',
      'https://evil.example.test',
      'GET'
    ]
  ])(
    'uses managed capture only for a configured supported client (%s,%s,%s,%s)',
    async (packageName, flag, mode, baseUrl, method) => {
      const previous = { ...process.env };
      const platform = Platform.OS;
      Object.defineProperty(Platform, 'OS', {
        configurable: true,
        value: 'android'
      });
      Constants.expoConfig!.android!.package = packageName;
      process.env.EXPO_PUBLIC_MOBILE_AUTOMATION_ENABLED = String(flag);
      process.env.EXPO_PUBLIC_CLIENT_MODE = mode;
      process.env.EXPO_PUBLIC_API_URL = developmentBuild.apiUrl;
      process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY =
        'pk_live_bWFzYXJpZmkudGVzdCQ';
      const getToken = jest.fn(
        async (_options?: { skipCache?: boolean }) => 'token'
      );
      registerIdentity({
        getSession: async () => ({
          id: 'session-any',
          userId: 'any-authenticated-user',
          method: 'google',
          issuedAt: 1,
          expiresAt: 9999999999999
        }),
        getToken
      });
      usePreferenceStore.setState({
        ...buildPreferences({}),
        hydrated: true,
        returnRemindersPausedOwnerId: null
      });
      const request = jest.fn().mockResolvedValue(
        response({
          snapshot: defaultSnapshot,
          configurationHash: 'event-source-digest',
          rolloutMode: 'automatic',
          keywords: [],
          senders: []
        })
      );
      try {
        await createLiveAutomaticTrackingService({ baseUrl, request })
          .getRuleConfiguration!();
        const [url, init] = request.mock.calls[0];
        expect(init.method).toBe(method);
        if (method === 'POST') {
          expect(getToken.mock.calls).toEqual([[{ skipCache: true }]]);
          expect(url).toBe(baseUrl + '/api/v1/tracking/device/rule-snapshot');
          expect(init.headers).not.toHaveProperty('x-masarifi-client-variant');
          expect(JSON.parse(init.body)).toMatchObject({
            deviceId: 'aaaaaaaa-1111-4111-8111-111111111111',
            remindersEnabled: true,
            reminderLocale: 'ar',
            reminderTimeZone: 'Asia/Riyadh'
          });
        }
      } finally {
        process.env = previous;
        Constants.expoConfig!.android!.package = 'com.masarifi.mobile';
        Object.defineProperty(Platform, 'OS', {
          configurable: true,
          value: platform
        });
      }
    }
  );
  it.each([
    ['granted', false, true],
    ['denied', false, false],
    ['granted', true, false]
  ])(
    'respects OS %s and explicit opt-out %s',
    async (permission, optedOut, expected) => {
      const previous = { ...process.env };
      const platform = Platform.OS;
      Object.defineProperty(Platform, 'OS', {
        configurable: true,
        value: 'android'
      });
      Constants.expoConfig!.android!.package = 'com.masarifi.mobile.dev';
      process.env.EXPO_PUBLIC_MOBILE_AUTOMATION_ENABLED = 'true';
      process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
      process.env.EXPO_PUBLIC_API_URL = developmentBuild.apiUrl;
      process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY =
        'pk_live_bWFzYXJpZmkudGVzdCQ';
      jest
        .requireMock('../platform/phone-notification-service')
        .phoneNotificationService.getPermission.mockResolvedValue(permission);
      registerIdentity({
        getSession: async () => ({
          id: 'session-any',
          userId: 'new-owner-b',
          method: 'google',
          issuedAt: 1,
          expiresAt: 9999999999999
        }),
        getToken: async () => 'token'
      });
      usePreferenceStore.setState({
        ...buildPreferences({
          returnReminderChoices: {
            'account:owner-a': false,
            ...(optedOut ? { 'account:new-owner-b': false } : {})
          }
        }),
        hydrated: true,
        returnRemindersPausedOwnerId: null
      });
      const request = jest.fn().mockResolvedValue(
        response({
          snapshot: defaultSnapshot,
          configurationHash: 'event-source-digest',
          rolloutMode: 'automatic',
          keywords: [],
          senders: []
        })
      );
      try {
        await createLiveAutomaticTrackingService({
          baseUrl: developmentBuild.apiUrl,
          request
        }).getRuleConfiguration!();
        expect(JSON.parse(request.mock.calls[0][1].body).remindersEnabled).toBe(
          expected
        );
      } finally {
        process.env = previous;
        Constants.expoConfig!.android!.package = 'com.masarifi.mobile';
        Object.defineProperty(Platform, 'OS', {
          configurable: true,
          value: platform
        });
        jest
          .requireMock('../platform/phone-notification-service')
          .phoneNotificationService.getPermission.mockResolvedValue('granted');
      }
    }
  );
  const editorRule = {
    id: 'visible-rule',
    value: 'paid',
    normalizedValue: 'paid',
    group: 'expense' as const,
    language: 'en' as const,
    origin: 'custom' as const,
    enabled: true
  };
  const keywordRow = (id: string, keyword: string) => ({
    id,
    keyword,
    groupKey: 'expense',
    languageCode: 'en',
    origin: 'custom',
    enabled: true,
    version: 1,
    recentUseCount: 0,
    lastUsedAt: null
  });

  it('preserves a concurrently added keyword when deleting a visible keyword', async () => {
    const rows = new Map([
      ['visible-rule', keywordRow('visible-rule', 'paid')],
      ['other-rule', keywordRow('other-rule', 'spent')]
    ]);
    const request = jest.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        if (init?.method === 'DELETE') {
          rows.delete(
            new URL(String(url), 'https://inert.invalid').pathname
              .split('/')
              .pop()!
          );
          return response({}, 204);
        }
        return response({ items: [...rows.values()], nextCursor: null });
      }
    );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });
    const result = await service.saveKeywordRules([], [editorRule]);
    expect(
      request.mock.calls
        .filter(([, init]) => init?.method === 'DELETE')
        .map(([url]) => String(url))
    ).toEqual([expect.stringContaining('/visible-rule?expectedVersion=1')]);
    expect(result.value.map((rule) => rule.id)).toEqual(['other-rule']);
  });

  it('rejects a stale keyword edit before issuing any mutation', async () => {
    const request = jest.fn(
      async (_url: string | URL | Request, init?: RequestInit) =>
        init?.method === 'GET'
          ? response({
              items: [keywordRow('visible-rule', 'credited')],
              nextCursor: null
            })
          : response({}, 204)
    );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });
    await expect(
      service.saveKeywordRules(
        [{ ...editorRule, enabled: false }],
        [editorRule]
      )
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(request.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(
      true
    );
  });

  it('keeps tracking preference reads cached and commands freshly authenticated', async () => {
    const getToken = jest.fn(async ({ skipCache }: { skipCache: boolean }) =>
      skipCache ? 'fresh-token' : 'cached-token'
    );
    registerIdentity({
      getSession: async () => ({
        id: 'sess_live_tracking',
        userId: 'user_live_tracking',
        method: 'google',
        issuedAt: 1,
        expiresAt: 9999999999999
      }),
      getToken
    });
    const request = jest.fn(
      async (_url: string | URL | Request, init?: RequestInit) =>
        init?.method === 'GET'
          ? response({
              sourceRetentionDays: 30,
              historyRetentionDays: 90,
              version: 1
            })
          : response({ code: 'SERVICE_UNAVAILABLE' }, 503)
    );
    await expect(
      createLiveAutomaticTrackingService({
        baseUrl: 'https://inert.invalid',
        request
      }).setMode('paused')
    ).rejects.toThrow();
    expect(
      request.mock.calls.map(([, init]) => ({
        method: init?.method,
        authorization: (init?.headers as Record<string, string>).Authorization
      }))
    ).toEqual([
      { method: 'GET', authorization: 'Bearer cached-token' },
      { method: 'PUT', authorization: 'Bearer fresh-token' }
    ]);
    expect(getToken.mock.calls).toEqual([
      [{ skipCache: false }],
      [{ skipCache: true }]
    ]);
  });
  it('requests and preserves the authenticated device content policy boundary', async () => {
    const request = jest.fn().mockResolvedValue(
      response({
        snapshot: defaultSnapshot,
        configurationHash: 'event-source-digest',
        rolloutMode: 'automatic',
        keywords: [],
        senders: [],
        sourceAdmissionPolicy: 'financial_content_v1',
        currencyAccountPolicy: 'source_currency_v1',
        policyActivatedAt: 1791980000000,
        policySmsActivationId: '42'
      })
    );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });
    await expect(service.getRuleConfiguration!()).resolves.toMatchObject({
      sourceAdmissionPolicy: 'financial_content_v1',
      currencyAccountPolicy: 'source_currency_v1',
      policyActivatedAt: 1791980000000,
      policySmsActivationId: '42'
    });
    expect(request.mock.calls[0][0]).toContain(
      '/api/v1/tracking/rule-snapshot?deviceId=aaaaaaaa-1111-4111-8111-111111111111'
    );
  });
  it('preserves the production receipt and independent source activation boundaries without enrolling on read', async () => {
    const installation = {
      deviceId: 'aaaaaaaa-1111-4111-8111-111111111111',
      version: 3,
      generation: 'bbbbbbbb-2222-4222-8222-222222222222',
      sessionBinding: 'a'.repeat(64),
      captureAllowed: true,
      sources: {
        smsEnabled: true,
        notificationEnabled: true,
        smsActivatedAt: '2026-11-04T10:00:00Z',
        smsActivationId: '42',
        notificationActivatedAt: '2026-11-04T11:00:00Z'
      }
    };
    const request = jest.fn().mockResolvedValue(
      response({
        snapshot: defaultSnapshot,
        configurationHash: 'event-source-digest',
        configurationAvailable: true,
        installation,
        rolloutMode: 'automatic',
        keywords: [],
        senders: []
      })
    );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });
    await expect(service.getRuleConfiguration!()).resolves.toMatchObject({
      installation,
      activation: {
        smsActivatedAt: Date.parse(installation.sources.smsActivatedAt),
        smsActivationId: '42',
        notificationActivatedAt: Date.parse(
          installation.sources.notificationActivatedAt
        )
      }
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1].method).toBe('GET');
  });
  it.each([
    {
      sourceAdmissionPolicy: 'financial_content_v1',
      currencyAccountPolicy: 'source_currency_v2'
    },
    { currencyAccountPolicy: 'source_currency_v1' }
  ])(
    'rejects an unrecognized or ungated source currency policy (%j)',
    async (policy) => {
      const service = createLiveAutomaticTrackingService({
        token: async () => 'token',
        request: jest.fn().mockResolvedValue(
          response({
            snapshot: defaultSnapshot,
            configurationHash: 'event-source-digest',
            rolloutMode: 'automatic',
            keywords: [],
            senders: [],
            ...('sourceAdmissionPolicy' in policy
              ? { policyActivatedAt: 1791980000000 }
              : {}),
            ...policy
          })
        )
      });
      await expect(service.getRuleConfiguration!()).rejects.toMatchObject({
        code: 'unknown'
      });
    }
  );
  it.each([undefined, -1, 1.5])(
    'rejects a content policy without a valid activation boundary (%s)',
    async (policyActivatedAt) => {
      const service = createLiveAutomaticTrackingService({
        token: async () => 'token',
        request: jest.fn().mockResolvedValue(
          response({
            snapshot: defaultSnapshot,
            configurationHash: 'event-source-digest',
            rolloutMode: 'automatic',
            keywords: [],
            senders: [],
            sourceAdmissionPolicy: 'financial_content_v1',
            policyActivatedAt
          })
        )
      });
      await expect(service.getRuleConfiguration!()).rejects.toMatchObject({
        code: 'unknown'
      });
    }
  );
  it.each([
    'source_proof_required',
    'account_proof_required',
    'lifecycle_not_completed',
    'original_transaction_required',
    'configuration_stale'
  ])('preserves the specific exception reason %s', async (reason) => {
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request: jest.fn().mockResolvedValue(
        response({
          id: 'review-safety',
          importItemId: 'item-safety',
          status: 'pending',
          reason,
          proposedValues: {},
          version: 1,
          reviewedAt: null,
          createdAt: '2026-10-09T10:00:00Z',
          updatedAt: '2026-10-09T10:00:00Z'
        })
      )
    });
    await expect(service.getReviewItem('review-safety')).resolves.toMatchObject(
      { reasonCodes: [reason] }
    );
  });
  it.each(['before capture', 'during token acquisition'])(
    'rejects an owner A import or session poll after switching to B %s',
    async (timing) => {
      let owner = timing === 'before capture' ? 'owner-b' : 'owner-a';
      registerIdentity({
        getSession: async () => ({
          id: `session-${owner}`,
          userId: owner,
          method: 'google',
          issuedAt: 1,
          expiresAt: 99
        }),
        getToken: async () => {
          owner = 'owner-b';
          return 'token-b';
        }
      });
      const request = jest
        .fn()
        .mockResolvedValue(response({ resource: importSession('received') }));
      const service = createLiveAutomaticTrackingService({ request });
      await expect(
        service.submitImport(
          { schemaVersion: 1, sourceType: 'sms', events: [] },
          'sms:owner-a',
          'owner-a'
        )
      ).rejects.toThrow();
      await expect(
        service.getImportSession('session-a', 'owner-a')
      ).rejects.toThrow();
      expect(request).not.toHaveBeenCalled();
    }
  );

  it('retries a same-owner import with its pinned token and original idempotency key', async () => {
    registerIdentity({
      getSession: async () => ({
        id: 'session-a',
        userId: 'owner-a',
        method: 'google',
        issuedAt: 1,
        expiresAt: 99
      }),
      getToken: async () => 'token-a'
    });
    const request = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response({ resource: importSession('received') }));
    const service = createLiveAutomaticTrackingService({ request });
    const input = {
      schemaVersion: 1 as const,
      sourceType: 'sms' as const,
      events: []
    };
    await expect(
      service.submitImport(input, 'sms:stable', 'owner-a')
    ).rejects.toThrow('offline');
    await expect(
      service.submitImport(input, 'sms:stable', 'owner-a')
    ).resolves.toMatchObject({ id: 'session-1' });
    for (const [, options] of request.mock.calls)
      expect(options.headers).toMatchObject({
        Authorization: 'Bearer token-a',
        'Idempotency-Key': 'sms:stable'
      });
  });

  const importSession = (status: string) => ({
    id: 'session-1',
    sourceType: 'sms',
    sourceName: null,
    schemaVersion: 1,
    status,
    itemCount: 1,
    acceptedCount: status === 'complete' ? 1 : 0,
    rejectedCount: status === 'failed' ? 1 : 0,
    attemptCount: 1,
    nextAttemptAt: null,
    startedAt: '2026-09-12T10:00:00.000Z',
    completedAt: ['complete', 'failed', 'cancelled'].includes(status)
      ? '2026-09-12T10:01:00.000Z'
      : null,
    createdAt: '2026-09-12T10:00:00.000Z',
    updatedAt: '2026-09-12T10:01:00.000Z',
    version: 2
  });

  it('submits an SMS import with the caller idempotency key', async () => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue(
        response({ resource: importSession('received') }, 202)
      );
    const service = createLiveAutomaticTrackingService({
      baseUrl: 'https://api.example.test',
      token: async () => 'token',
      request
    });
    const input = {
      schemaVersion: 1 as const,
      sourceType: 'sms' as const,
      sourceChannel: 'android_sms' as const,
      events: [
        {
          sourceItemKey: 'sha256:message',
          sender: 'BANK',
          amountMinor: -1250,
          currency: 'SAR',
          kind: 'expense' as const,
          accountId: '10000000-0000-4000-8000-000000000001',
          receivedAt: '2026-09-12T10:00:00.000Z'
        }
      ]
    };

    await expect(
      service.submitImport(input, 'sms:sha256:message')
    ).resolves.toMatchObject({
      id: 'session-1',
      status: 'received',
      itemCount: 1
    });
    expect(request).toHaveBeenCalledWith(
      'https://api.example.test/api/v1/imports',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Idempotency-Key': 'sms:sha256:message'
        }),
        body: JSON.stringify(input)
      })
    );
  });

  it('passes an observation cancellation signal to the HTTP transport', async () => {
    const controller = new AbortController();
    const request = jest
      .fn()
      .mockResolvedValue(response(importSession('processing')));
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });
    await service.getImportSession('session-1', undefined, controller.signal);
    expect(request).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ signal: controller.signal })
    );
  });

  it('uses one fresh SDK actor for the managed rules and submission of the same prepared pass', async () => {
    const restore = managedTrackingEnvironment();
    const getToken = jest.fn(async () => 'fresh-command-token');
    registerIdentity({
      getSession: async () => ({
        id: 'session-a',
        userId: 'owner-a',
        method: 'google',
        issuedAt: 1,
        expiresAt: 99
      }),
      getToken
    });
    const request = jest.fn(async (url: string | URL | Request) =>
      String(url).endsWith('/device/rule-snapshot')
        ? managedRuleResponse()
        : response({ resource: importSession('received') })
    );
    const service = createLiveAutomaticTrackingService({
      baseUrl: developmentBuild.apiUrl,
      request
    });
    try {
      const prepared = await service.prepareImportSubmission!('owner-a');
      const rules = await (prepared.getRuleConfiguration
        ? prepared.getRuleConfiguration()
        : service.getRuleConfiguration!());
      expect(rules.rolloutMode).toBe('automatic');
      await expect(
        prepared(
          { schemaVersion: 1, sourceType: 'sms', events: [] },
          'sms:one-prepared-pass',
          'owner-a'
        )
      ).resolves.toMatchObject({ id: 'session-1' });
      expect(getToken.mock.calls).toEqual([[{ skipCache: true }]]);
      expect(request).toHaveBeenCalledTimes(2);
      await service.getRuleConfiguration!();
      expect(getToken).toHaveBeenCalledTimes(2);
    } finally {
      restore();
    }
  });

  it.each([
    ['before', 'owner'],
    ['before', 'session'],
    ['during', 'owner'],
    ['during', 'session']
  ])(
    'rejects bound rules for a change %s transport: SDK %s',
    async (phase, change) => {
      const restore = managedTrackingEnvironment();
      let current = {
        id: 'session-a',
        userId: 'owner-a',
        method: 'google' as const,
        issuedAt: 1,
        expiresAt: 99
      };
      const replace = () => {
        current = {
          ...current,
          ...(change === 'owner' ? { userId: 'owner-b' } : { id: 'session-b' })
        };
      };
      registerIdentity({
        getSession: async () => current,
        getToken: async () => 'fresh-token'
      });
      const request = jest.fn(async () => {
        replace();
        return managedRuleResponse();
      });
      const service = createLiveAutomaticTrackingService({
        baseUrl: developmentBuild.apiUrl,
        request
      });
      try {
        const prepared = await service.prepareImportSubmission!('owner-a');
        if (phase === 'before') replace();
        await expect(prepared.getRuleConfiguration!()).rejects.toThrow();
        expect(request).toHaveBeenCalledTimes(phase === 'before' ? 0 : 1);
      } finally {
        restore();
      }
    }
  );

  it.each([-1, 16000, 16001])(
    'refreshes the bound rule actor rather than using its prepared credential at clock %s',
    async (now) => {
      const restore = managedTrackingEnvironment();
      const getToken = jest
        .fn()
        .mockResolvedValueOnce('initial-token')
        .mockResolvedValue('fresh-rule-token');
      registerIdentity({
        getSession: async () => ({
          id: 'session-a',
          userId: 'owner-a',
          method: 'google',
          issuedAt: 1,
          expiresAt: 99
        }),
        getToken
      });
      const request = jest
        .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
        .mockImplementation(async () => managedRuleResponse());
      const service = createLiveAutomaticTrackingService({
        baseUrl: developmentBuild.apiUrl,
        request
      });
      const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
      try {
        const prepared = await service.prepareImportSubmission!('owner-a');
        clock.mockReturnValue(now);
        await expect(prepared.getRuleConfiguration!()).resolves.toMatchObject({
          rolloutMode: 'automatic'
        });
        expect(getToken.mock.calls).toEqual([
          [{ skipCache: true }],
          [{ skipCache: true }]
        ]);
        expect(request).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            headers: expect.objectContaining({
              Authorization: 'Bearer fresh-rule-token'
            })
          })
        );
      } finally {
        clock.mockRestore();
        restore();
      }
    }
  );

  it('prepares a fresh owned import token without sending an import and reuses it within that command', async () => {
    const getToken = jest.fn(async () => 'fresh-token');
    registerIdentity({
      getSession: async () => ({
        id: 'session-a',
        userId: 'owner-a',
        method: 'google',
        issuedAt: 1,
        expiresAt: 99
      }),
      getToken
    });
    const request = jest
      .fn()
      .mockImplementation(async () =>
        response({ resource: importSession('received') })
      );
    const service = createLiveAutomaticTrackingService({ request });
    const submit = await service.prepareImportSubmission!('owner-a');
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(getToken).toHaveBeenCalledWith({ skipCache: true });
    expect(request).not.toHaveBeenCalled();
    await submit(
      { schemaVersion: 1, sourceType: 'sms', events: [] },
      'sms:prepared',
      'owner-a'
    );
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1].headers).toMatchObject({
      Authorization: 'Bearer fresh-token',
      'Idempotency-Key': 'sms:prepared'
    });
  });

  it.each(['owner', 'session'])(
    'rejects a prepared import after its SDK %s changes',
    async (change) => {
      let current = {
        id: 'session-a',
        userId: 'owner-a',
        method: 'google' as const,
        issuedAt: 1,
        expiresAt: 99
      };
      registerIdentity({
        getSession: async () => current,
        getToken: async () => 'fresh-token'
      });
      const request = jest.fn();
      const service = createLiveAutomaticTrackingService({ request });
      const submit = await service.prepareImportSubmission!('owner-a');
      current = {
        ...current,
        ...(change === 'owner' ? { userId: 'owner-b' } : { id: 'session-b' })
      };
      await expect(
        submit(
          { schemaVersion: 1, sourceType: 'sms', events: [] },
          'sms:prepared',
          'owner-a'
        )
      ).rejects.toThrow();
      expect(request).not.toHaveBeenCalled();
    }
  );

  it.each([16001, -1])(
    'refreshes a stale prepared token at clock %s and still rejects another expected owner',
    async (now) => {
      const getToken = jest
        .fn()
        .mockResolvedValueOnce('first-token')
        .mockResolvedValue('refreshed-token');
      registerIdentity({
        getSession: async () => ({
          id: 'session-a',
          userId: 'owner-a',
          method: 'google',
          issuedAt: 1,
          expiresAt: 99
        }),
        getToken
      });
      const request = jest
        .fn()
        .mockImplementation(async () =>
          response({ resource: importSession('received') })
        );
      const service = createLiveAutomaticTrackingService({ request });
      const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
      try {
        const submit = await service.prepareImportSubmission!('owner-a');
        await expect(
          submit(
            { schemaVersion: 1, sourceType: 'sms', events: [] },
            'sms:wrong-owner',
            'owner-b'
          )
        ).rejects.toThrow();
        expect(request).not.toHaveBeenCalled();
        clock.mockReturnValue(now);
        await submit(
          { schemaVersion: 1, sourceType: 'sms', events: [] },
          'sms:expired',
          'owner-a'
        );
        expect(getToken).toHaveBeenCalledTimes(2);
        expect(request.mock.calls[0][1].headers.Authorization).toBe(
          'Bearer refreshed-token'
        );
      } finally {
        clock.mockRestore();
      }
    }
  );

  it('rejects a prepared import result if its SDK session changes during the HTTP request', async () => {
    let id = 'session-a';
    registerIdentity({
      getSession: async () => ({
        id,
        userId: 'owner-a',
        method: 'google',
        issuedAt: 1,
        expiresAt: 99
      }),
      getToken: async () => 'fresh-token'
    });
    const request = jest.fn(async () => {
      id = 'session-b';
      return response({ resource: importSession('received') });
    });
    const service = createLiveAutomaticTrackingService({ request });
    const submit = await service.prepareImportSubmission!('owner-a');
    await expect(
      submit(
        { schemaVersion: 1, sourceType: 'sms', events: [] },
        'sms:prepared',
        'owner-a'
      )
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does not let a stale prepared command adopt a different same-owner SDK session during reacquisition', async () => {
    let id = 'session-a';
    let revalidating = false;
    let reads = 0;
    registerIdentity({
      getSession: async () => {
        if (revalidating && ++reads === 2) id = 'session-b';
        return {
          id,
          userId: 'owner-a',
          method: 'google',
          issuedAt: 1,
          expiresAt: 99
        };
      },
      getToken: async () => 'fresh-token'
    });
    const request = jest
      .fn()
      .mockImplementation(async () =>
        response({ resource: importSession('received') })
      );
    const service = createLiveAutomaticTrackingService({ request });
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      const submit = await service.prepareImportSubmission!('owner-a');
      clock.mockReturnValue(16001);
      revalidating = true;
      await expect(
        submit(
          { schemaVersion: 1, sourceType: 'sms', events: [] },
          'sms:expired-session',
          'owner-a'
        )
      ).rejects.toThrow();
      expect(request).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it.each([
    'received',
    'processing',
    'review',
    'complete',
    'failed',
    'cancelled'
  ])('maps the %s import session state', async (status) => {
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request: jest.fn().mockResolvedValue(response(importSession(status)))
    });

    await expect(service.getImportSession('session-1')).resolves.toMatchObject({
      id: 'session-1',
      status,
      updatedAt: Date.parse('2026-09-12T10:01:00.000Z')
    });
  });

  it('lists every duplicate page and preserves backend IDs', async () => {
    const duplicate = {
      id: 'duplicate-1',
      leftItemId: 'item-1',
      rightTransactionId: 'transaction-1',
      score: '0.91',
      reasons: ['same_amount'],
      resolution: null,
      status: 'proposed',
      decidedAt: null
    };
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(response({ items: [], nextCursor: 'next' }))
      .mockResolvedValueOnce(
        response({ items: [duplicate], nextCursor: null })
      );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await expect(service.listDuplicates()).resolves.toEqual([
      expect.objectContaining({
        id: 'duplicate-1',
        detectedEventId: 'item-1',
        existingTransactionId: 'transaction-1'
      })
    ]);
    expect(request.mock.calls[1]?.[0]).toContain('cursor=next');
  });

  it('lists import item IDs through the existing session-items endpoint', async () => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(
        response({ items: [{ id: 'item-1' }], nextCursor: 'next' })
      )
      .mockResolvedValueOnce(
        response({ items: [{ id: 'item-2' }], nextCursor: null })
      );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await expect(service.listImportItemIds('session-1')).resolves.toEqual([
      'item-1',
      'item-2'
    ]);
    expect(request.mock.calls[0]?.[0]).toContain(
      '/api/v1/imports/session-1/items'
    );
  });

  it('rejects malformed import sessions', async () => {
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request: jest
        .fn()
        .mockResolvedValue(
          response({ ...importSession('complete'), itemCount: -1 })
        )
    });

    await expect(service.getImportSession('session-1')).rejects.toMatchObject({
      code: 'unknown'
    });
  });

  it('uses authenticated HTTP and maps owner status without fixture data', async () => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue(
        response({
          available: true,
          mode: 'review_all',
          lastDetectedAt: null,
          lastSuccessfulTransactionId: null,
          detectedThisMonth: 3,
          reviewCount: 2,
          activeKeywordCount: 4,
          activeSenderCount: 5,
          lastUpdatedAt: '2026-09-02T08:00:00Z'
        })
      );
    const service = createLiveAutomaticTrackingService({
      baseUrl: 'https://api.example.test',
      token: async () => 'owner-token',
      request
    });

    await expect(service.getStatus()).resolves.toMatchObject({
      mode: 'review_all',
      serviceState: 'healthy',
      reviewCount: 2
    });
    expect(request).toHaveBeenCalledWith(
      'https://api.example.test/api/v1/tracking/status',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer owner-token'
        })
      })
    );
    expect(request.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(false);
  });

  it.each(['token', 'fetch', 'body'] as const)(
    'bounds status %s to one deadline and ignores late completion',
    async (stage) => {
      jest.useFakeTimers();
      let release!: (value: unknown) => void;
      const pending = new Promise((resolve) => {
        release = resolve;
      });
      const json = jest.fn(async () => (stage === 'body' ? pending : {}));
      const lateResponse = {
        ok: true,
        status: 200,
        json
      } as unknown as Response;
      const request = jest
        .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
        .mockImplementation(async () =>
          stage === 'fetch' ? (pending as Promise<Response>) : lateResponse
        );
      const success = jest.fn();
      const service = createLiveAutomaticTrackingService({
        token: async () =>
          stage === 'token' ? (pending as Promise<string>) : 'owner-token',
        request
      });
      const result = service
        .getStatus()
        .then(success)
        .catch((error: unknown) => error);
      try {
        await jest.advanceTimersByTimeAsync(14_999);
        expect(success).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);
        expect(await result).toMatchObject({
          code: 'provider_unavailable',
          failureSource: 'timeout'
        });
        if (stage !== 'token')
          expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
        release(
          stage === 'token'
            ? 'late-token'
            : stage === 'fetch'
              ? lateResponse
              : {}
        );
        await jest.advanceTimersByTimeAsync(0);
        expect(success).not.toHaveBeenCalled();
        if (stage === 'token') expect(request).not.toHaveBeenCalled();
        if (stage === 'fetch') expect(json).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    }
  );

  it('sends expected versions and idempotency keys for rule mutations', async () => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(
        response({
          items: [
            {
              id: 'rule-1',
              keyword: 'paid',
              groupKey: 'expense',
              languageCode: 'en',
              origin: 'custom',
              enabled: true,
              recentUseCount: 0,
              lastUsedAt: null,
              version: 7
            }
          ],
          nextCursor: null
        })
      )
      .mockResolvedValueOnce(response({ id: 'rule-1' }))
      .mockResolvedValueOnce(
        response({
          items: [
            {
              id: 'rule-1',
              keyword: 'spent',
              groupKey: 'expense',
              languageCode: 'en',
              origin: 'custom',
              enabled: true,
              recentUseCount: 0,
              lastUsedAt: null,
              version: 8
            }
          ],
          nextCursor: null
        })
      );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await service.saveKeywordRules(
      [
        {
          id: 'rule-1',
          value: 'spent',
          normalizedValue: 'spent',
          group: 'expense',
          language: 'en',
          origin: 'custom',
          enabled: true
        }
      ],
      [{ ...editorRule, id: 'rule-1' }]
    );

    const mutation = request.mock.calls[1]?.[1];
    expect(mutation?.headers).toEqual(
      expect.objectContaining({ 'Idempotency-Key': expect.any(String) })
    );
    expect(JSON.parse(String(mutation?.body))).toMatchObject({
      expectedVersion: 7,
      value: 'spent'
    });
  });

  it('creates new keyword rules and deletes removed rules of either origin', async () => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(
        response({
          items: [
            {
              id: 'rule-1',
              keyword: 'paid',
              groupKey: 'expense',
              languageCode: 'en',
              origin: 'default',
              enabled: true,
              recentUseCount: 0,
              lastUsedAt: null,
              version: 7
            }
          ],
          nextCursor: null
        })
      )
      .mockResolvedValueOnce(response({}, 204))
      .mockResolvedValueOnce(response({ id: 'rule-2' }, 201))
      .mockResolvedValueOnce(
        response({
          items: [
            {
              id: 'rule-2',
              keyword: 'coffee',
              groupKey: 'expense',
              languageCode: 'en',
              origin: 'custom',
              enabled: true,
              recentUseCount: 0,
              lastUsedAt: null,
              version: 1
            }
          ],
          nextCursor: null
        })
      );
    const service = createLiveAutomaticTrackingService({
      baseUrl: 'https://api.example.test',
      token: async () => 'token',
      request
    });

    await service.saveKeywordRules(
      [
        {
          id: 'expense-en-coffee',
          value: 'coffee',
          normalizedValue: 'coffee',
          group: 'expense',
          language: 'en',
          origin: 'custom',
          enabled: true
        }
      ],
      [{ ...editorRule, id: 'rule-1', origin: 'default' }]
    );

    expect(request.mock.calls[1]?.[0]).toContain(
      '/api/v1/tracking/keyword-rules/rule-1?expectedVersion=7'
    );
    expect(request.mock.calls[1]?.[1]?.method).toBe('DELETE');
    expect(request.mock.calls[2]?.[0]).toContain(
      '/api/v1/tracking/keyword-rules'
    );
    expect(request.mock.calls[2]?.[1]?.method).toBe('POST');
    expect(
      JSON.parse(String(request.mock.calls[2]?.[1]?.body))
    ).not.toHaveProperty('expectedVersion');
  });

  it('preserves owner cursors and maps review filters to the backend contract', async () => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(
        response({
          items: [
            {
              id: 'history-1',
              sourceRef: 'item-1',
              outcome: 'accepted',
              reasonCodes: [],
              occurredAt: '2026-09-02T08:00:00Z'
            }
          ],
          nextCursor: 'next-history'
        })
      )
      .mockResolvedValueOnce(
        response({ items: [], nextCursor: 'next-review' })
      );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await expect(
      service.listHistory({ cursor: 'history-cursor', pageSize: 20 })
    ).resolves.toMatchObject({
      nextCursor: 'next-history',
      items: [{ action: 'auto_added' }]
    });
    await expect(
      service.listReviewItems({
        cursor: 'review-cursor',
        pageSize: 10,
        status: 'ignored'
      })
    ).resolves.toMatchObject({
      nextCursor: 'next-review'
    });
    expect(request.mock.calls[0]?.[0]).toContain('cursor=history-cursor');
    expect(request.mock.calls[1]?.[0]).toContain('status=rejected');
  });

  it('requests pending reviews by default and reads a card repayment', async () => {
    const request = jest.fn().mockResolvedValue(response({
        items: [{
          id: 'review-1',
          importItemId: 'item-1',
          status: 'pending',
          reason: 'card_repayment_requires_transfer',
          proposedValues: { type: 'transfer' },
          reviewedAt: null,
          createdAt: '2026-11-19T12:00:00Z',
          updatedAt: '2026-11-19T12:00:00Z'
        }],
        nextCursor: null
      }));
    const service = createLiveAutomaticTrackingService({ token: async () => 'token', request });
    await expect(service.listReviewItems()).resolves.toMatchObject({
      items: [{ detectedEventId: 'item-1', reasonCodes: ['card_repayment_requires_transfer'] }]
    });
    expect(request.mock.calls[0]?.[0]).toContain('status=pending');
  });

  it('parses source-account review reasons and sends a selection without an amount', async () => {
    const item = {
      id: 'review-source-currency',
      importItemId: 'item-1',
      status: 'pending',
      reason: 'source_currency_account_ambiguous',
      proposedValues: { sourceAmountDecimal: '12.340', currency: 'EUR' },
      version: 7,
      reviewedAt: null,
      createdAt: '2026-09-02T08:00:00Z',
      updatedAt: '2026-09-02T08:00:00Z'
    };
    const request = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(
      async (_url, init) => init?.method === 'POST'
        ? response({ resource: {
            ...item, status: 'edited', postingStatus: 'queued',
            reviewedAt: '2026-09-02T08:01:00Z'
          } })
        : response(item)
    );
    const service = createLiveAutomaticTrackingService({ token: async () => 'token', request });
    await expect(service.getReviewItem(item.id)).resolves.toMatchObject({
      reasonCodes: ['source_currency_account_ambiguous'],
      missingFields: ['accountId'],
      proposedValues: { sourceAmountDecimal: '12.340', currency: 'EUR' }
    });
    await expect(service.resolveReview(item.id, { action: 'confirm' })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(service.resolveReview(item.id, {
      action: 'confirm', values: { accountId: 'account-1', currency: 'USD' }
    })).rejects.toMatchObject({ code: 'invalid_input' });
    expect(request.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    await expect(service.resolveReview(item.id, {
      action: 'confirm', values: { accountId: 'account-1', currency: 'EUR', amountMinor: 1234 }
    })).resolves.toMatchObject({ value: { status: 'resolved', postingStatus: 'queued' } });
    const decision = request.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(decision?.[1]?.body))).toEqual({
      decision: 'edit_accept', expectedVersion: 7,
      edit: { accountId: 'account-1', currency: 'EUR' }
    });
  });

  it('maps a blocked-account conflict from a review decision', async () => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(
        response({
          id: 'review-1',
          importItemId: 'item-1',
          status: 'pending',
          reason: 'low_confidence',
          proposedValues: {},
          version: 1,
          reviewedAt: null,
          createdAt: '2026-09-02T08:00:00Z',
          updatedAt: '2026-09-02T08:00:00Z'
        })
      )
      .mockResolvedValueOnce(
        response({ code: 'TRACKING_ACCOUNT_BLOCKED' }, 409)
      );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await expect(
      service.resolveReview('review-1', { action: 'confirm' })
    ).rejects.toMatchObject({ code: 'account_blocked' });
  });

  it.each([
    ['confirm', undefined, 'accept'],
    ['confirm', { merchant: 'Corrected merchant' }, 'edit_accept'],
    ['ignore', undefined, 'reject'],
    ['report_wrong', undefined, 'reject']
  ] as const)(
    'maps the %s review action to the owner decision without a direct ledger request',
    async (action, values, expectedDecision) => {
      const request = jest.fn<
        ReturnType<typeof fetch>,
        Parameters<typeof fetch>
      >(async (input, init) => {
        const url = String(input);
        if (init?.method === 'GET')
          return response({
            id: 'review-1',
            importItemId: 'item-1',
            status: 'pending',
            reason: 'low_confidence',
            proposedValues: {},
            version: 7,
            reviewedAt: null,
            createdAt: '2026-09-02T08:00:00Z',
            updatedAt: '2026-09-02T08:00:00Z'
          });
        if (url.endsWith('/api/v1/reviews/review-1/decision'))
          return response({
            resource: {
              id: 'review-1',
              importItemId: 'item-1',
              status: expectedDecision === 'reject' ? 'rejected' : 'accepted',
              reason: 'low_confidence',
              proposedValues: {},
              version: 8,
              reviewedAt: '2026-09-02T08:01:00Z',
              createdAt: '2026-09-02T08:00:00Z',
              updatedAt: '2026-09-02T08:01:00Z'
            }
          });
        throw new Error(`unexpected request: ${url}`);
      });
      const service = createLiveAutomaticTrackingService({
        token: async () => 'token',
        request
      });

      await service.resolveReview('review-1', { action, values });

      const decision = request.mock.calls.find(([url]) =>
        String(url).endsWith('/api/v1/reviews/review-1/decision')
      );
      expect(JSON.parse(String(decision?.[1]?.body))).toMatchObject({
        decision: expectedDecision,
        expectedVersion: 7
      });
      expect(request.mock.calls.map(([url]) => String(url))).not.toEqual(
        expect.arrayContaining([expect.stringContaining('/transactions')])
      );
    }
  );

  it('undoes an automatic addition through the ledger reversal command before feedback', async () => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(
        response({
          items: [
            {
              id: 'history-1',
              sourceRef: 'item-1',
              transactionId: 'transaction-1',
              outcome: 'accepted',
              occurredAt: '2026-09-02T08:00:00Z'
            }
          ],
          nextCursor: null
        })
      )
      .mockResolvedValueOnce(response({ transaction: { version: 4 } }))
      .mockResolvedValueOnce(response({ operationId: 'reverse-1' }, 201))
      .mockResolvedValueOnce(
        response(
          {
            resource: {
              id: 'feedback-1',
              createdAt: '2026-09-02T08:01:00Z'
            }
          },
          201
        )
      );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await expect(
      service.undoAutomaticAddition('history-1')
    ).resolves.toMatchObject({
      value: {
        id: 'feedback-1',
        transactionId: 'transaction-1',
        status: 'undone'
      }
    });
    expect(request.mock.calls[2]?.[0]).toContain(
      '/api/v1/transactions/transaction-1/reverse'
    );
    expect(request.mock.calls[2]?.[1]).toMatchObject({ method: 'POST' });
    expect(JSON.parse(String(request.mock.calls[2]?.[1]?.body))).toMatchObject({
      expectedVersion: 4,
      reason: 'Undo automatic tracking addition'
    });
    expect(request.mock.calls[3]?.[0]).toContain('/api/v1/tracking/feedback');
  });

  it('keeps processMockEvent unavailable in the live provider', async () => {
    const request = jest.fn<
      ReturnType<typeof fetch>,
      Parameters<typeof fetch>
    >();
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await expect(
      service.processMockEvent({
        sourceFingerprint: 'demo-only',
        eventType: 'purchase',
        confidenceBasisPoints: 9000
      })
    ).rejects.toMatchObject({ code: 'permission_required' });
    expect(request).not.toHaveBeenCalled();
  });

  it('uses the configured Clerk token provider when no request token is injected', async () => {
    configureAutomaticTrackingTokenProvider(
      async () => 'configured-owner-token'
    );
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue(
        response({
          available: true,
          mode: 'paused',
          lastDetectedAt: null,
          lastSuccessfulTransactionId: null,
          detectedThisMonth: 0,
          reviewCount: 0,
          activeKeywordCount: 0,
          activeSenderCount: 0,
          lastUpdatedAt: '2026-09-02T08:00:00Z'
        })
      );

    await createLiveAutomaticTrackingService({ request }).getStatus();

    expect(request.mock.calls[0]?.[1]?.headers).toEqual(
      expect.objectContaining({
        Authorization: 'Bearer configured-owner-token'
      })
    );
  });

  it('preserves retention preferences when changing mode', async () => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(
        response({
          enabled: false,
          reviewRequired: true,
          sourceRetentionDays: 7,
          historyRetentionDays: 90,
          version: 4
        })
      )
      .mockResolvedValueOnce(response({ resource: { version: 5 } }))
      .mockResolvedValueOnce(
        response({
          available: true,
          mode: 'review_all',
          lastDetectedAt: null,
          lastSuccessfulTransactionId: null,
          detectedThisMonth: 0,
          reviewCount: 0,
          activeKeywordCount: 0,
          activeSenderCount: 0,
          lastUpdatedAt: '2026-09-02T08:00:00Z'
        })
      );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await service.setMode('review_all');

    expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toEqual({
      enabled: true,
      reviewRequired: true,
      sourceRetentionDays: 7,
      historyRetentionDays: 90,
      expectedVersion: 4
    });
  });

  it('traverses every cursor when locating history records', async () => {
    const history = {
      id: 'history-late',
      sourceRef: 'event-late',
      sourceType: 'manual',
      outcome: 'rejected',
      reasonCodes: ['invalid_input'],
      occurredAt: '2026-09-02T08:00:00Z',
      createdAt: '2026-09-02T08:00:00Z',
      updatedAt: '2026-09-02T08:00:00Z',
      eventType: 'purchase',
      confidenceBasisPoints: 1000,
      amountMinor: 1200,
      currencyCode: 'SAR',
      merchant: 'Merchant',
      categoryId: null,
      accountId: null,
      paymentMethod: null,
      transactionId: null
    };
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(response({ items: [], nextCursor: 'late-cursor' }))
      .mockResolvedValueOnce(response({ items: [history], nextCursor: null }));
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await expect(service.getDetectedEvent('event-late')).resolves.toMatchObject(
      {
        id: 'event-late',
        eventType: 'purchase',
        amountMinor: 1200
      }
    );
    expect(request.mock.calls[1]?.[0]).toContain('cursor=late-cursor');
  });

  it('traverses every cursor when reporting a wrong detection', async () => {
    const history = {
      id: 'history-report',
      sourceRef: 'event-report',
      sourceType: 'manual',
      outcome: 'accepted',
      reasonCodes: ['clear_success'],
      occurredAt: '2026-09-02T08:00:00Z',
      createdAt: '2026-09-02T08:00:00Z',
      updatedAt: '2026-09-02T08:00:00Z',
      eventType: 'purchase',
      confidenceBasisPoints: 9000,
      amountMinor: 1200,
      currencyCode: 'SAR',
      merchant: 'Merchant',
      categoryId: null,
      accountId: null,
      paymentMethod: null,
      transactionId: 'transaction-report'
    };
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(response({ items: [], nextCursor: 'report-next' }))
      .mockResolvedValueOnce(response({ items: [history], nextCursor: null }))
      .mockResolvedValueOnce(
        response({
          resource: {
            id: 'feedback-report',
            createdAt: '2026-09-02T08:03:00Z'
          }
        })
      )
      .mockResolvedValueOnce(response({ items: [], nextCursor: 'event-next' }))
      .mockResolvedValueOnce(response({ items: [history], nextCursor: null }));
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await expect(
      service.reportWrongDetection('event-report')
    ).resolves.toMatchObject({
      value: {
        id: 'event-report',
        decisionStatus: 'rejected',
        updatedAt: Date.parse('2026-09-02T08:03:00Z')
      }
    });
    expect(request.mock.calls[1]?.[0]).toContain('cursor=report-next');
    expect(request.mock.calls[4]?.[0]).toContain('cursor=event-next');
  });

  it('traverses every cursor for keyword and sender rule collections', async () => {
    const keyword = {
      id: 'keyword-late',
      keyword: 'paid',
      groupKey: 'expense',
      languageCode: 'en',
      origin: 'custom',
      enabled: true,
      recentUseCount: 2,
      lastUsedAt: '2026-09-02T08:00:00Z',
      version: 3
    };
    const sender = {
      id: 'sender-late',
      senderPattern: 'BANK',
      displayLabel: 'Bank',
      institutionId: null,
      origin: 'custom',
      enabled: true,
      trusted: false,
      recentUseCount: 1,
      lastUsedAt: null,
      createdAt: '2026-09-02T08:00:00Z',
      updatedAt: '2026-09-02T08:00:00Z',
      version: 2
    };
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(
        response({ items: [], nextCursor: 'keyword-next' })
      )
      .mockResolvedValueOnce(response({ items: [keyword], nextCursor: null }))
      .mockResolvedValueOnce(response({ items: [], nextCursor: 'sender-next' }))
      .mockResolvedValueOnce(response({ items: [sender], nextCursor: null }));
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await expect(service.listKeywordRules()).resolves.toHaveLength(1);
    await expect(service.listSenderRules()).resolves.toHaveLength(1);
    expect(request.mock.calls[1]?.[0]).toContain('cursor=keyword-next');
    expect(request.mock.calls[3]?.[0]).toContain('cursor=sender-next');
  });

  it('rejects unknown owner states instead of coercing them', async () => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue(
        response({
          available: true,
          mode: 'future-mode',
          lastDetectedAt: null,
          lastSuccessfulTransactionId: null,
          detectedThisMonth: 0,
          reviewCount: 0,
          activeKeywordCount: 0,
          activeSenderCount: 0,
          lastUpdatedAt: '2026-09-02T08:00:00Z'
        })
      );
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request
    });

    await expect(service.getStatus()).rejects.toMatchObject({
      code: 'unknown'
    });
  });

  it('rejects incomplete status and duplicate resources instead of inventing values', async () => {
    const incompleteStatus = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request: jest.fn().mockResolvedValue(
        response({
          mode: 'paused',
          lastDetectedAt: null,
          lastSuccessfulTransactionId: null,
          detectedThisMonth: 0,
          reviewCount: 0,
          activeKeywordCount: 0,
          activeSenderCount: 0,
          lastUpdatedAt: '2026-09-02T08:00:00Z'
        })
      )
    });
    const incompleteDuplicate = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request: jest.fn().mockResolvedValue(
        response({
          id: 'duplicate-1',
          leftItemId: 'item-1',
          rightTransactionId: 'transaction-1',
          resolution: null,
          status: 'proposed',
          decidedAt: null
        })
      )
    });

    await expect(incompleteStatus.getStatus()).rejects.toMatchObject({
      code: 'unknown'
    });
    await expect(
      incompleteDuplicate.getDuplicate('duplicate-1')
    ).rejects.toMatchObject({ code: 'unknown' });
  });

  it('reports a missing undo history item as not found', async () => {
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request: jest
        .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
        .mockResolvedValue(response({ items: [], nextCursor: null }))
    });

    await expect(
      service.undoAutomaticAddition('missing')
    ).rejects.toMatchObject({
      code: 'not_found'
    });
  });
});
