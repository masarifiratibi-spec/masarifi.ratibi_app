import React, { type PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { useCreateAssistantConversation } from '@/features/assistant/assistant-queries';
import { assistantService } from '@/services/assistant-service';
import { useAppShellStore } from '@/state/app-shell';
import { authenticatedSession } from '@/test-utils/app-shell-fixtures';
import Constants from 'expo-constants';
import {
  assistantPollDelay,
  createLiveAssistantApiService
} from './assistant-api-service';
import { createMemoryAssistantJournal } from '@/storage/assistant-operation-journal';
import { samples } from '@/test-utils/assistant-action-preview-fixtures';
import { assistantResponseSchema } from '@/domain/assistant';
import { spendingPresentationFixture } from '@/test-utils/assistant-spending-presentation-fixture';

// These assistant tests import the auth module, which also loads the native push SDK.
jest.mock('expo-notifications', () => ({}));
jest.mock('expo-constants', () => ({
  expoConfig: { android: { package: 'com.masarifi.mobile.dev' } }
}));

const id = (suffix: number) =>
  `99100000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const at = '2026-09-03T00:00:00.000Z';
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' }
  });
const mockedFetch = (handler: (url: string, init: RequestInit) => Promise<Response>) =>
  jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockImplementation((input, init) => handler(String(input), init ?? {}));
const conversation = {
  id: id(1),
  title: 'Spend?',
  status: 'active',
  lastMessageAt: '2026-09-03T00:00:01.000Z',
  version: 2,
  createdAt: at,
  updatedAt: '2026-09-03T00:00:02.000Z'
};

describe('iPhone text assistant disclosure', () => {
  let owner: string;
  let stored: Map<string, string>;
  let setting: { policyVersion: string; granted: boolean; version: number };
  beforeEach(() => {
    owner = 'owner-A';
    stored = new Map();
    setting = { policyVersion: 'assistant-privacy-v1', granted: true, version: 3 };
  });
  function adapter(options: {
    beforeRead?: () => Promise<void>;
    rejectQuestion?: boolean;
    failWithdraw?: boolean;
    failRemoval?: () => boolean;
  } = {}) {
    const request = mockedFetch(async (url, init) => {
      if (url.endsWith('/consent') || url.includes('/consent?')) {
        if (init.method === 'GET') await options.beforeRead?.();
        if (init.method === 'DELETE' && options.failWithdraw) throw new Error('offline');
        if (init.method === 'DELETE' || init.method === 'PUT')
          setting = { ...setting, granted: init.method === 'PUT', version: setting.version + 1 };
        return json({ ...setting, grantedAt: setting.granted ? at : null, revokedAt: setting.granted ? null : at });
      }
      if (options.rejectQuestion && init.method === 'POST') return json({ code: 'AI_CONSENT_REQUIRED' }, 403);
      if (url.endsWith('/conversations')) return json(conversation, 201);
      if (url.endsWith('/messages')) return json({ id: id(2), status: 'completed' }, 202);
      return json({ code: 'NOT_FOUND' }, 404);
    });
    const consentStore = {
      read: async (key: string) => stored.get(key) ?? null,
      write: async (key: string, value: string | null) => {
        if (value === null && options.failRemoval?.()) throw Error('receipt removal failed');
        if (value === null) stored.delete(key);
        else stored.set(key, value);
      }
    };
    const service = createLiveAssistantApiService({ request, consentStore, baseUrl: 'https://api.test',
      identity: async () => {
        const original = owner;
        return { userId: owner, token: owner, assertCurrent: async () => {
          if (owner !== original) throw Error('owner changed');
        } };
      }
    });
    return { service, request };
  }
  it.each(['first', 'follow-up'] as const)('does not retry a %s question after withdrawal during traffic backoff', async kind => {
    jest.useFakeTimers();
    try {
      const { service, request } = adapter({ failWithdraw: true });
      await service.setConsent(true, setting.version, 'backoff-grant');
      const original = request.getMockImplementation()!;
      let posts = 0;
      request.mockImplementation(async (input, init) => {
        if (init?.method === 'POST') {
          posts++;
          return new Response('{}', { status: 429, headers: { 'x-masarifi-ai-limit': 'traffic', 'Retry-After': '1' } });
        }
        return original(input, init);
      });
      const pending = (kind === 'first'
        ? service.createConversation({ question: 'Synthetic private draft' }, 'backoff-first-question-001')
        : service.ask(id(1), 'Synthetic private draft', 'backoff-followup-question-001')).catch(error => error);
      await jest.advanceTimersByTimeAsync(0);
      expect(posts).toBe(1);
      await expect(service.setConsent(false, setting.version, 'backoff-withdraw', owner)).rejects.toBeDefined();
      await jest.advanceTimersByTimeAsync(1000);
      expect(await pending).toMatchObject({ code: 'consent_required' });
      expect(posts).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('blocks both types of question before transmission with only a historical server grant', async () => {
    const { service, request } = adapter();
    await expect(service.getConsent()).resolves.toMatchObject({ status: 'not_requested' });
    await expect(service.createConversation({ question: 'Private title?' }, 'disclosure-title-001')).rejects.toMatchObject({code:'consent_required'});
    await expect(service.ask(id(1), 'Private follow-up?', 'disclosure-message-001')).rejects.toMatchObject({code:'consent_required'});
    expect(request.mock.calls.filter(([, init]) => ['PUT','POST'].includes(init?.method ?? ''))).toHaveLength(0);
  });
  it('never acknowledges or replays a question rejected by the server after a valid local grant', async () => {
    const { service, request } = adapter({ rejectQuestion: true });
    await service.setConsent(true, 3, 'explicit-grant-001');
    request.mockClear();
    await expect(service.createConversation({ question: 'Private?' }, 'private-title-001')).rejects.toMatchObject({ code: 'consent_required' });
    expect(request.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
    expect(request.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
    const restarted = adapter();
    await expect(restarted.service.getConsent()).resolves.toMatchObject({status:'not_requested'});
    await expect(restarted.service.createConversation({ question: 'Retry?' }, 'private-retry-001')).rejects.toMatchObject({code:'consent_required'});
    expect(restarted.request.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('keeps an offline withdrawal effective across a restart and a server-only regrant', async () => {
    const { service } = adapter({ failWithdraw: true });
    await service.setConsent(true, 3, 'explicit-grant-002');
    await expect(service.setConsent(false, setting.version, 'explicit-withdraw-002')).rejects.toBeDefined();
    const restarted = adapter();
    await expect(restarted.service.getConsent()).resolves.toMatchObject({ status: 'withdrawal_pending' });
    await expect(restarted.service.setConsent(true, setting.version, 'regrant-before-withdrawal')).rejects.toBeDefined();
    await expect(restarted.service.ask(id(1), 'Private?', 'private-message-002')).rejects.toMatchObject({ code: 'consent_required' });
    expect(restarted.request.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('attempts remote withdrawal even when local receipt removal fails', async () => {
    let fail = false;
    const {service, request} = adapter({ failRemoval: () => fail });
    await service.setConsent(true, setting.version, 'local-failure-grant');
    fail = true;
    await service.setConsent(false, setting.version, 'local-failure-withdrawal').catch(() => {});
    expect(request.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toHaveLength(1);
    expect((await adapter().service.getConsent()).status).not.toBe('enabled');
  });

  it('recovers a pending withdrawal across a new service instance', async () => {
    const { service } = adapter({failWithdraw: true});
    await service.setConsent(true, setting.version, 'pending-withdraw-grant');
    await expect(service.setConsent(false, setting.version, 'pending-withdraw-first')).rejects.toBeDefined();
    const restarted = adapter();
    expect((await restarted.service.getConsent()).status).toBe('withdrawal_pending');
    await restarted.service.setConsent(false, setting.version, 'pending-withdraw-retry');
    expect((await adapter().service.getConsent()).status).toBe('disabled');
  });

  it.each(['first', 'follow-up', 'retry', 'resume'])('rejects a delayed %s before journal access for a different owner', async entry => {
    const { service, request } = adapter();
    await service.setConsent(true, setting.version, 'delayed-question-grant');
    request.mockClear();
    const origin = 'previous-owner';
    const run = entry === 'first' ? service.createConversation({ question: 'draft' }, 'scheduled-question-first', origin)
      : entry === 'follow-up' ? service.ask(id(1), 'draft', 'scheduled-followup', undefined, origin)
      : entry === 'retry' ? service.retryQuestionOperation!(origin) : service.resumeQuestion!(origin);
    await expect(run).rejects.toMatchObject({ code: 'session_expired' });
    expect(await service.readQuestionOperation!()).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('discards a paused TanStack question before any real adapter request or journal reservation', async () => {
    const prior = useAppShellStore.getState().session;
    const {service, request} = adapter();
    await service.setConsent(true, setting.version, 'first-owner-approved');
    owner = 'owner-B';
    setting.version = 3;
    await service.setConsent(true, setting.version, 'second-owner-approved');
    owner = 'owner-A';
    const create = jest.spyOn(assistantService, 'createConversation').mockImplementation(service.createConversation);
    const client = new QueryClient({defaultOptions: {mutations: {retry: false}}});
    const wrapper = ({children}: PropsWithChildren) => React.createElement(QueryClientProvider, {client}, children);
    useAppShellStore.setState({session: {...authenticatedSession, userId: owner}});
    const hook = renderHook(useCreateAssistantConversation, {wrapper});
    request.mockClear();
    try {
      onlineManager.setOnline(false);
      let result!: Promise<unknown>;
      act(() => {
        result = hook.result.current.mutateAsync({question: 'Synthetic draft', operationId: 'paused-owner-question', ownerId: owner})
          .catch(error => error);
      });
      await waitFor(() => expect(hook.result.current.isPaused).toBe(true));
      owner = 'owner-B';
      act(() => useAppShellStore.setState({session: {...authenticatedSession, userId: owner}}));
      await act(async () => {
        onlineManager.setOnline(true);
        expect(await result).toMatchObject({code: 'session_expired'});
      });
      expect(request).not.toHaveBeenCalled();
      expect(await service.readQuestionOperation!()).toBeNull();
    } finally {
      onlineManager.setOnline(true);
      hook.unmount();
      client.clear();
      create.mockRestore();
      useAppShellStore.setState({session: prior});
    }
  });

  it('checks the current owner after a delayed preflight before transmitting the question', async () => {
    const { service, request } = adapter({ beforeRead: async () => { owner = 'owner-B'; } });
    await service.setConsent(true, 3, 'explicit-grant-003');
    await expect(service.createConversation({ question: 'A only' }, 'private-title-003')).rejects.toBeDefined();
    expect(request.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('requires a matching owner, current version and explicit action after restart or withdrawal', async () => {
    const { service } = adapter();
    await service.setConsent(true, 3, 'disclosure-accept-001');
    await expect(adapter().service.getConsent()).resolves.toMatchObject({status:'enabled'});
    owner = 'owner-B';
    await expect(adapter().service.getConsent()).resolves.toMatchObject({status:'not_requested'});
    owner = 'owner-A';
    setting.version++;
    await expect(adapter().service.getConsent()).resolves.toMatchObject({status:'not_requested'});
    await service.setConsent(true, setting.version, 'disclosure-accept-002');
    await expect(service.createConversation({question:'Consented?'}, 'disclosure-title-002')).resolves.toMatchObject({value:{id:id(1)}});
    await service.setConsent(false, setting.version, 'disclosure-withdraw-001');
    setting.granted = true;
    const restarted = adapter();
    await expect(restarted.service.createConversation({question:'After withdrawal?'}, 'disclosure-title-003')).rejects.toMatchObject({code:'consent_required'});
    expect(restarted.request.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });
});

it.each(['success', 'lost-response', 'conflict'])('prepares the legacy server setting on an explicit question (%s) and keeps the same operation', async activation => {
  let active = false;
  const request = mockedFetch(async (url, init) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/consent') && init.method === 'GET') return json({ policyVersion: 'assistant-privacy-v1', granted: active, grantedAt: null, revokedAt: null, version: 2 });
    if (path.endsWith('/consent') && init.method === 'PUT') {
      expect(JSON.parse(String(init.body))).toEqual({ policyVersion: 'assistant-privacy-v1', accepted: true, expectedVersion: 2 });
      active = true;
      if (activation === 'lost-response') throw new TypeError('network');
      if (activation === 'conflict') return json({ code: 'AI_CONSENT_CONFLICT' }, 409);
      return json({ policyVersion: 'assistant-privacy-v1', granted: true, grantedAt: at, revokedAt: null, version: 3 });
    }
    if (path.endsWith('/conversations')) return active ? json(conversation, 201) : json({ code: 'AI_CONSENT_REQUIRED' }, 403);
    if (path.endsWith('/messages')) return json({ id: id(2), status: 'completed', replayed: false }, 202);
    throw Error('Unexpected request');
  });
  const service = createLiveAssistantApiService({ baseUrl: 'https://api.test', token: async () => 'owner', request });
  expect(request).not.toHaveBeenCalled();
  await expect(service.createConversation({ question: 'How much did I spend?' }, 'default-assistant-question-001')).resolves.toMatchObject({ value: { id: id(1) } });
  const creates = request.mock.calls.map(([url, init]) => [String(url), init!] as const).filter(([url, init]) => new URL(url).pathname.endsWith('/conversations') && init.method === 'POST');
  expect(creates).toHaveLength(2);
  expect(creates[0][1].body).toEqual(creates[1][1].body);
  expect(creates.map(([, init]) => (init.headers as Record<string,string>)['Idempotency-Key'])).toEqual(['default-assistant-question-001', 'default-assistant-question-001']);
  expect(request.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1);
});

it('never prepares another owner when identity changes during default question setup', async () => {
  let owner = 'owner-A';
  const request = mockedFetch(async (url) => {
    if (new URL(url).pathname.endsWith('/consent')) {
      owner = 'owner-B';
      return json({ policyVersion: 'assistant-privacy-v1', granted: false, grantedAt: null, revokedAt: null, version: 1 });
    }
    return json({ code: 'AI_CONSENT_REQUIRED' }, 403);
  });
  const service = createLiveAssistantApiService({ baseUrl: 'https://api.test', request, identity: async () => {
    const captured = owner;
    return { userId: captured, token: captured, assertCurrent: async () => { if (captured !== owner) throw Error('owner_changed'); } };
  } });
  await expect(service.createConversation({ question: 'Spend?' }, 'default-assistant-owner-fence')).rejects.toThrow('owner_changed');
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls.some(([url]) => String(url).includes('owner-B'))).toBe(false);
});

it('does not treat an expired login as a request to prepare the assistant', async () => {
  const request = jest.fn(async () => json({ code: 'AI_CONSENT_REQUIRED' }, 401));
  const service = createLiveAssistantApiService({ baseUrl: 'https://api.test', token: async () => 'expired', request });
  await expect(service.createConversation({ question: 'Spend?' }, 'default-assistant-expired-login')).rejects.toMatchObject({ code: 'session_expired' });
  expect(request).toHaveBeenCalledTimes(1);
});

it('does not automatically accept an unknown server policy', async () => {
  const request = mockedFetch(async (url) => url.endsWith('/consent')
    ? json({ policyVersion: 'unknown-policy', granted: false, grantedAt: null, revokedAt: null, version: 2 })
    : json({ code: 'AI_CONSENT_REQUIRED' }, 403));
  const service = createLiveAssistantApiService({ baseUrl: 'https://api.test', token: async () => 'owner', request });
  await expect(service.createConversation({ question: 'Spend?' }, 'default-assistant-unknown-policy')).rejects.toMatchObject({ code: 'consent_required' });
  expect(request).toHaveBeenCalledTimes(2);
});

it('bounds stalled authentication and ignores its late resolution without sending a question', async () => {
  jest.useFakeTimers();
  try {
    let release!: (token: string) => void;
    const token = new Promise<string>((resolve) => {
      release = resolve;
    });
    const request = jest.fn();
    const journal = createMemoryAssistantJournal();
    const service = createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: () => token,
      request,
      journal,
      requestTimeoutMs: 10
    });
    const outcome = service
      .ask(id(1), 'Income?', 'sample-auth-timeout-key')
      .then(
        () => 'completed',
        (error: { code: string }) => error.code
      );
    await jest.advanceTimersByTimeAsync(20);
    expect(
      await Promise.race([outcome, Promise.resolve('still_pending')])
    ).toBe('offline');
    release('late-auth-token');
    await jest.advanceTimersByTimeAsync(20);
    expect(request).not.toHaveBeenCalled();
    expect(await journal.read('inert-adapter-owner', 'question')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

it('recovers the original conversation when the deployed getter serializes its bigint version as decimal text', async () => {
  const journal = createMemoryAssistantJournal();
  const key = 'sample-bigint-recovery-0001';
  await journal.reserve(
    'inert-adapter-owner',
    'question',
    { conversationId: null, question: 'Spend?' },
    key
  );
  await journal.update('inert-adapter-owner', 'question', key, {
    phase: 'created',
    conversationId: id(1)
  });
  const request = jest
    .fn()
    .mockResolvedValueOnce(json({ ...conversation, version: '2' }))
    .mockResolvedValueOnce(json({ code: 'AI_MESSAGE_NOT_FOUND' }, 404))
    .mockResolvedValueOnce(
      json({ id: id(2), status: 'completed', replayed: false }, 202)
    );
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request,
    journal
  });
  await expect(service.retryQuestionOperation!()).resolves.toMatchObject({
    value: { conversationId: id(1) }
  });
  expect(request.mock.calls.map((call) => call[1].method)).toEqual([
    'GET',
    'GET',
    'POST'
  ]);
  expect(request.mock.calls[2][1].headers['Idempotency-Key']).toBe(
    `${key}-message`
  );
  expect(await service.readQuestionOperation!()).toMatchObject({
    operationId: key,
    phase: 'accepted',
    messageId: id(2)
  });
});

it.each(['9007199254740993', '0', '-1', '1.5', 'invalid', null])(
  'rejects an invalid legacy conversation fence %s',
  async (version) => {
    const request = jest
      .fn()
      .mockResolvedValueOnce(json({ ...conversation, version }))
      .mockResolvedValueOnce(json({ items: [], nextCursor: null }));
    const service = createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    });
    await expect(service.getConversation(id(1))).rejects.toMatchObject({
      code: 'representative_failure'
    });
    expect(request).toHaveBeenCalledTimes(2);
  }
);

it.each([false, true])(
  'accepts the API replay flag (%s) without losing question identity',
  async (replayed) => {
    const request = jest
      .fn()
      .mockResolvedValueOnce(json(conversation, 201))
      .mockResolvedValueOnce(
        json({ id: id(2), status: 'completed', replayed }, 202)
      );
    const service = createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    });
    await expect(
      service.createConversation(
        { question: 'How much did I spend?' },
        'sample-contract-key-0001'
      )
    ).resolves.toMatchObject({ value: { id: id(1) } });
    expect(await service.readQuestionOperation!()).toMatchObject({
      phase: 'accepted',
      conversationId: id(1),
      messageId: id(2),
      operationId: 'sample-contract-key-0001'
    });
  }
);

it('releases a definitively rejected creation while preserving its failed question', async () => {
  const journal = createMemoryAssistantJournal();
  const request = jest
    .fn()
    .mockImplementation(async () => json({ code: 'AI_CONSENT_REQUIRED' }, 403));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request,
    journal
  });
  await expect(
    service.createConversation(
      { question: 'Sample spending?' },
      'sample-create-key-0001'
    )
  ).rejects.toMatchObject({ code: 'consent_required' });
  expect(await service.readQuestionOperation!()).toMatchObject({
    phase: 'failed',
    question: 'Sample spending?',
    conversationId: null
  });
  await expect(
    journal.reserve(
      'inert-adapter-owner',
      'question',
      { conversationId: null, question: 'Sample income?' },
      'sample-create-key-0002'
    )
  ).resolves.toMatchObject({ phase: 'prepared' });
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.[1]?.method).toBe('GET');
});

it('explicitly retries an uncertain creation with the original identity and question', async () => {
  const request = jest
    .fn()
    .mockRejectedValueOnce(new Error('lost response'))
    .mockResolvedValueOnce(json(conversation, 201))
    .mockResolvedValueOnce(json({ id: id(2), status: 'queued' }, 202));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });
  await expect(
    service.createConversation(
      { question: 'Sample original spending?' },
      'sample-original-key-0001'
    )
  ).rejects.toMatchObject({ code: 'outcome_unknown' });
  expect(await service.readQuestionOperation!()).toMatchObject({
    phase: 'prepared'
  });
  await expect(service.retryQuestionOperation!()).resolves.toMatchObject({
    value: { conversationId: id(1) }
  });
  expect(
    request.mock.calls
      .slice(0, 2)
      .map((call) => call[1].headers['Idempotency-Key'])
  ).toEqual(['sample-original-key-0001', 'sample-original-key-0001']);
  expect(JSON.parse(request.mock.calls[1][1].body).title).toBe(
    'Sample original spending?'
  );
  expect(request.mock.calls[2][1].headers['Idempotency-Key']).toBe(
    'sample-original-key-0001-message'
  );
});

function preview(status = 'validated', version = 3) {
  return {
    id: id(5),
    messageId: id(3),
    schemaVersion: 1,
    actionType: 'savings_goal.create',
    payload: { name: 'Buffer', targetMinor: '50000', currencyCode: 'SAR' },
    status,
    expiresAt: '2026-09-03T00:15:00.000Z',
    confirmedAt: status === 'executed' ? '2026-09-03T00:02:00.000Z' : null,
    executedResourceId: status === 'executed' ? id(6) : null,
    confirmationOperationId: ['executed', 'confirmed'].includes(status)
      ? id(7)
      : null,
    createdAt: at,
    updatedAt: '2026-09-03T00:00:01.000Z',
    version
  };
}

function messages(actionPreview: unknown = null) {
  return {
    items: [
      {
        id: id(3),
        conversationId: id(1),
        replyToMessageId: id(2),
        role: 'assistant',
        content: 'Safe answer',
        status: 'completed',
        failureCode: null,
        snapshot: {
          id: id(4),
          schemaVersion: 1,
          evidenceRefs: [{ kind: 'budget', alias: 'BUDGET-1', version: 8 }],
          model: 'approved-model',
          provider: 'approved-provider',
          createdAt: '2026-09-03T00:00:01.000Z'
        },
        preview: actionPreview,
        createdAt: '2026-09-03T00:00:01.000Z'
      },
      {
        id: id(2),
        conversationId: id(1),
        replyToMessageId: null,
        role: 'user',
        content: 'Spend?',
        status: 'completed',
        failureCode: null,
        snapshot: null,
        preview: null,
        createdAt: at
      }
    ],
    nextCursor: null
  };
}

const conversations = { items: [conversation], nextCursor: null };

it.each(['accepted', 'failed'] as const)(
  'retains a %s terminal question outside the current page and projects its failure',
  async (phase) => {
    const journal = createMemoryAssistantJournal();
    const operation = await journal.reserve(
      'sample-owner',
      'question',
      { question: 'Spend?', conversationId: id(1) },
      'question-original-operation-12345'
    );
    await journal.update('sample-owner', 'question', operation.operationId, {
      phase: 'accepted',
      messageId: id(2)
    });
    if (phase === 'failed')
      await journal.update('sample-owner', 'question', operation.operationId, {
        phase
      });
    const failed = {
      ...messages().items[1],
      status: 'failed',
      failureCode: 'AI_PROVIDER_TIMEOUT'
    };
    const request = jest
      .fn()
      .mockResolvedValueOnce(json(conversation))
      .mockResolvedValueOnce(json({ items: [], nextCursor: null }))
      .mockResolvedValueOnce(json(failed));
    const service = createLiveAssistantApiService({
      baseUrl: 'https://api.example.test',
      token: async () => 'sample-token',
      request,
      journal,
      identity: async () => ({
        userId: 'sample-owner',
        token: 'sample-token',
        assertCurrent: async () => undefined
      })
    });
    const page = await service.getConversation(id(1));
    expect(page.failureCode).toBe('AI_PROVIDER_TIMEOUT');
    expect(page.userTurns).toContainEqual(
      expect.objectContaining({
        id: id(2),
        content: 'Spend?',
        status: 'failed'
      })
    );
    expect(request.mock.calls.every((call) => call[1].method === 'GET')).toBe(
      true
    );
  }
);

it('requires re-review if authoritative effect context changes before confirmation', async () => {
  const sample = samples[2];
  const effect = { ...sample.effect, budgetId: id(8) };
  const action = { ...preview(), actionType: 'budget.update', payload: effect };
  const target = { ...sample.context.target, id: id(8) };
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(messages(action)))
    .mockResolvedValueOnce(json(target))
    .mockResolvedValueOnce(json(messages(action)))
    .mockResolvedValueOnce(json({ ...target, totalMinor: '26000' }));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request,
    now: () => Date.parse(at)
  });
  await service.getActionPreview(id(5));
  await expect(
    service.confirmAction(id(5), 3, 'confirm-reviewed-operation')
  ).rejects.toMatchObject({ code: 'conflict' });
  expect(request.mock.calls.map((call) => call[1]?.method)).toEqual([
    'GET',
    'GET',
    'GET',
    'GET'
  ]);
});

it('loads authoritative update context with owner GETs and blocks a stale target', async () => {
  const action = {
    ...preview(),
    actionType: 'budget.update',
    payload: {
      budgetId: id(8),
      expectedVersion: 2,
      patch: { status: 'deleted' }
    }
  };
  const target = {
    id: id(8),
    version: 3,
    deletedAt: null,
    currencyCode: 'SAR'
  };
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(messages(action)))
    .mockResolvedValueOnce(json(target));
  const value = await createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  }).getActionPreview(id(5));
  expect(request.mock.calls[1]?.[0]).toBe(
    `https://api.test/api/v1/budgets/${id(8)}`
  );
  expect(value).toMatchObject({
    confirmationAllowed: false,
    disclosure: { complete: false, reason: 'stale' }
  });
  expect(request.mock.calls.map((call) => call[1]?.method)).toEqual([
    'GET',
    'GET'
  ]);
});

it('preserves the original action timezone through the real message/preview mapper', async () => {
  const action = {
    ...preview(),
    actionType: 'transaction.create',
    payload: {
      amountMinor: '1250',
      currency: 'SAR',
      accountId: id(8),
      categoryId: null,
      date: '2026-10-07',
      merchant: null,
      note: null
    }
  };
  const rows = messages(action);
  Object.assign(rows.items[1]!, { actionTimezone: 'Asia/Riyadh' });
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(rows));
  const value = await createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  }).getActionPreview(id(5));
  expect(value).toMatchObject({
    effectTimezone: 'Asia/Riyadh',
    confirmationAllowed: true,
    disclosure: {
      complete: true,
      fields: expect.arrayContaining([
        expect.objectContaining({ key: 'timezone', value: 'Asia/Riyadh' })
      ])
    }
  });
});

it.each(['matching', 'wrongAccount', 'wrongCurrency'] as const)(
  'uses only an owner-authorized matching account name for the compact review: %s',
  async (mode) => {
    const action = {
      ...preview(),
      actionType: 'transaction.create',
      payload: { ...samples[0].effect, accountId: id(8) }
    };
    const rows = messages(action);
    Object.assign(rows.items[1]!, { actionTimezone: 'Asia/Riyadh' });
    const account = {
      id: mode === 'wrongAccount' ? id(9) : id(8),
      name: 'Actual cash',
      currencyCode: mode === 'wrongCurrency' ? 'USD' : 'SAR',
      deletedAt: null
    };
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(json(rows))
      .mockResolvedValueOnce(json(account));
    const value = await createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    }).getActionPreview(id(5));
    expect(request.mock.calls[1]?.[0]).toBe(
      `https://api.test/api/v1/accounts/${id(8)}`
    );
    expect(request.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(
      true
    );
    expect(
      value.disclosure?.fields.find((field) => field.key === 'accountName')
        ?.value
    ).toBe(mode === 'matching' ? 'Actual cash' : undefined);
  }
);

it('shows a completed reply with an unconfirmable preview when source versions are missing', async () => {
  const action = {
    ...preview(),
    actionType: 'transaction.create',
    payload: {
      amountMinor: '100',
      currency: 'SAR',
      accountId: id(8),
      categoryId: null,
      date: '2026-09-03',
      merchant: null,
      note: null
    }
  };
  const rows = messages(action);
  rows.items[0]!.snapshot!.evidenceRefs = [];
  const request = jest.fn(
    async (url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== 'GET')
        throw new Error('Financial mutation must remain blocked');
      return json(
        /\/assistant\/(messages|previews)\//.test(String(url))
          ? rows
          : conversations
      );
    }
  );
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request,
    now: () => Date.parse(at) + 1000
  });
  await expect(service.getResponse(id(3))).resolves.toMatchObject({
    blocks: [{ key: 'Safe answer' }],
    proposedActionIds: [id(5)]
  });
  await expect(service.getActionPreview(id(5))).resolves.toMatchObject({
    status: 'ready',
    sourceVersions: [],
    confirmationAllowed: false
  });
  await expect(
    service.confirmAction(id(5), 3, 'sample-unversioned-confirmation')
  ).rejects.toMatchObject({ code: 'conflict' });
  expect(request.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(
    true
  );
});

it('reads authoritative cancellation after an accepted legacy response and never posts it twice', async () => {
  const before = messages(preview());
  const after = messages(preview('rejected', 4));
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(before))
    .mockResolvedValueOnce(json(before))
    .mockResolvedValueOnce(json({ ...preview('rejected', 4), deletedAt: null }))
    .mockImplementation(async () => json(after));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request,
    now: () => Date.parse(at) + 1000
  });
  await service.getActionPreview(id(5));
  await expect(
    service.cancelAction(id(5), 3, 'sample-cancel-legacy-response')
  ).resolves.toMatchObject({ value: { status: 'cancelled', version: 4 } });
  await expect(
    service.cancelAction(id(5), 3, 'sample-cancel-legacy-response')
  ).resolves.toMatchObject({ value: { status: 'cancelled', version: 4 } });
  expect(
    request.mock.calls.filter(([, init]) => init?.method === 'POST')
  ).toHaveLength(1);
});

it('backs off assistant polling without exceeding two seconds', () => {
  expect([0, 5, 10, 20, 40].map(assistantPollDelay)).toEqual([
    250, 500, 1000, 2000, 2000
  ]);
});

const eventFrame = (name: string, data: unknown) =>
  'event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n';
const metaFrame = eventFrame('meta', { messageId: id(2) });
const replyFrame = eventFrame('delta', { content: 'Recent expenses' });
const doneFrame = eventFrame('done', { messageId: id(3) });

it.each([
  ['complete', metaFrame + replyFrame + doneFrame, true],
  ['partial', metaFrame + replyFrame, false],
  ['failed', metaFrame + eventFrame('error', { code: 'AI_UNAVAILABLE' }), false],
  ['preview', metaFrame + replyFrame + eventFrame('preview', {}) + doneFrame, false],
  ['bad id', metaFrame + replyFrame + eventFrame('done', { messageId: 'invalid' }), false],
  ['replay', '', false]
] as const)('uses only complete direct answers while reconciling history (%s)', async (_, frames, show) => {
  const request = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(conversation, 201))
    .mockResolvedValueOnce(frames ? new Response(frames, {
      status: 202,
      headers: { 'content-type': 'text/event-stream; charset=utf-8' }
    }) : json({ id: id(2), status: 'completed' }, 202));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test', token: async () => 'owner', request
  });
  const result = await service.createConversation(
    { question: 'Latest?', intent: 'recent_transactions' }, 'direct-question-operation'
  );
  expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body)).responseMode).toBe('stream');
  expect(request).toHaveBeenCalledTimes(2);
  expect(result.value.id).toBe(conversation.id);
  expect(result.completedReply).toEqual(show
    ? { id: id(3), blocks: [{ key: 'Recent expenses', label: 'fact', values: {} }] }
    : undefined);
});

it('sends canonical quick-question intent without a broad client-selected context scope', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(conversation, 201))
    .mockResolvedValueOnce(json({ id: id(2), status: 'completed' }, 202))
    .mockResolvedValueOnce(json(messages()));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });

  await service.createConversation(
    { question: 'Spend?', intent: 'spending_summary' },
    'quick-question-operation'
  );

  expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toEqual({
    content: 'Spend?',
    intent: 'spending_summary',
    responseMode: 'async'
  });
});

it('uses authoritative owner availability and shared rolling-quota values', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(
      json({
        status: 'available',
        limit: 5,
        used: 2,
        remaining: 3,
        resetsAt: '2026-09-04T00:00:00.000Z'
      })
    );
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });

  await expect(service.getAvailability()).resolves.toEqual({
    status: 'available',
    remainingQuestions: 3,
    limit: 5,
    used: 2,
    resetsAt: '2026-09-04T00:00:00.000Z'
  });
  expect(request.mock.calls[0]?.[0]).toBe(
    'https://api.test/api/v1/assistant/availability'
  );
});

it('maps authoritative proactive insights without inventing financial values', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(
      json({
        items: [
          {
            id: id(10),
            signalKey: `budget:${id(11)}:85`,
            kind: 'budget_threshold',
            payload: {
              budgetName: 'Restaurants',
              currency: 'SAR',
              budgetMinor: '100000',
              spentMinor: '85000',
              remainingMinor: '15000',
              utilizationBps: 8500
            },
            sourceVersion: 12,
            status: 'active',
            expiresAt: '2026-09-17T00:00:00.000Z',
            createdAt: at
          }
        ]
      })
    );
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });

  await expect(service.listInsights()).resolves.toEqual([
    expect.objectContaining({
      id: id(10),
      budgetName: 'Restaurants',
      budgetMinor: 100000,
      spentMinor: 85000,
      remainingMinor: 15000,
      utilizationBps: 8500
    })
  ]);
});

it('retrieves a response on a cold service and preserves exact evidence versions', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(messages()));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });

  await expect(service.getResponse(id(3))).resolves.toMatchObject({
    id: id(3),
    conversationId: id(1),
    question: 'Spend?',
    blocks: [{ key: 'Safe answer' }],
    snapshot: { sources: [{ kind: 'budget', id: 'BUDGET-1', version: 8 }] }
  });
});

it('retrieves and strictly maps a cold action preview while exposing edit as unavailable', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(messages(preview())));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });

  const value = await service.getActionPreview(id(5));
  expect(value).toMatchObject({
    id: id(5),
    responseId: id(3),
    kind: 'create_goal',
    input: { amountMinor: 50_000, currency: 'SAR' },
    sourceVersions: [{ id: 'BUDGET-1', version: 8 }],
    status: 'ready',
    version: 3
  });
  await expect(
    service.updateActionPreview(id(5), value.input, 3)
  ).rejects.toMatchObject({ code: 'assistant_disabled' });
  expect(request).toHaveBeenCalledTimes(1);
});

it('does not return a cached preview after the authoritative owner lookup stops containing it', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(messages(preview())))
    .mockResolvedValueOnce(json(messages()));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });

  await expect(service.getActionPreview(id(5))).resolves.toMatchObject({
    id: id(5)
  });
  await expect(service.getActionPreview(id(5))).rejects.toMatchObject({
    code: 'not_found'
  });
  expect(request).toHaveBeenCalledTimes(2);
});

it('sends the expected consent version and returns the authoritative next version', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(
      json({
        policyVersion: 'assistant-privacy-v1',
        granted: true,
        grantedAt: at,
        revokedAt: null,
        version: 4
      })
    );
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });

  await expect(
    service.setConsent(true, 3, 'consent-operation')
  ).resolves.toMatchObject({
    value: { status: 'enabled', version: 4 }
  });
  expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toEqual({
    policyVersion: 'assistant-privacy-v1',
    accepted: true,
    expectedVersion: 3
  });
});

it('re-reads the authoritative preview after confirmation instead of incrementing a cached version', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(messages(preview())))
    .mockResolvedValueOnce(json(messages(preview())))
    .mockResolvedValueOnce(
      json({
        sourceId: id(5),
        actionType: 'savings_goal.create',
        resourceId: id(6),
        status: 'executed',
        replayed: false
      })
    )
    .mockResolvedValueOnce(json(messages(preview('executed', 6))));
  const service = createLiveAssistantApiService({
    now: () => Date.parse('2026-09-03T00:00:02Z'),
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });
  await service.getActionPreview(id(5));

  await expect(
    service.confirmAction(id(5), 3, 'confirm-operation')
  ).resolves.toMatchObject({
    value: {
      id: id(5),
      status: 'succeeded',
      operationId: id(7),
      resultReference: id(6),
      version: 6
    }
  });
  expect(JSON.parse(String(request.mock.calls[2]?.[1]?.body))).toEqual({
    expectedVersion: 3
  });
  expect(request.mock.calls[2]?.[1]?.headers).toEqual(
    expect.objectContaining({ 'Idempotency-Key': 'confirm-operation' })
  );
});

it('fails explicitly on unknown owner states and maps supported transaction updates', async () => {
  const unknownConversation = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(
      json({ items: [{ ...conversation, status: 'future' }], nextCursor: null })
    );
  await expect(
    createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request: unknownConversation
    }).listConversations({})
  ).rejects.toMatchObject({ code: 'representative_failure' });

  const unsupportedPreview = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(
      json(
        messages({
          ...preview(),
          actionType: 'transaction.update',
          payload: {
            transactionId: id(8),
            expectedVersion: 1,
            reason: 'Update'
          }
        })
      )
    );
  await expect(
    createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request: unsupportedPreview
    }).getActionPreview(id(5))
  ).resolves.toMatchObject({
    kind: 'update_transaction',
    affectedDestination: { kind: 'transactions' }
  });
});

it.each([
  [
    'transaction.create',
    { amountMinor: '1250', currency: 'SAR' },
    'create_transaction'
  ],
  [
    'transaction.update',
    { transactionId: id(8), expectedVersion: 1, reason: 'Update' },
    'update_transaction'
  ],
  [
    'budget.update',
    { budgetId: id(8), expectedVersion: 1, patch: { totalMinor: '100000' } },
    'update_budget'
  ],
  [
    'savings_goal.create',
    { name: 'Buffer', targetMinor: '50000', currencyCode: 'SAR' },
    'create_goal'
  ],
  [
    'obligation.payment.record',
    { obligationId: id(8), transactionId: id(9), expectedVersion: 1 },
    'record_obligation_payment'
  ],
  [
    'tracking.review.resolve',
    { reviewId: id(8), decision: 'accept', expectedVersion: 1, edit: {} },
    'resolve_tracking_review'
  ]
] as const)(
  'maps backend action %s safely',
  async (actionType, payload, kind) => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(
        json(messages({ ...preview(), actionType, payload }))
      );

    await expect(
      createLiveAssistantApiService({
        baseUrl: 'https://api.test',
        token: async () => 'owner',
        request
      }).getActionPreview(id(5))
    ).resolves.toMatchObject({ kind });
  }
);

it('stops immediately on a failed accepted user message without scanning history', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json({ id: id(2), status: 'queued' }, 202))
    .mockResolvedValueOnce(
      json({
        id: id(2),
        conversationId: id(1),
        status: 'failed',
        failureCode: 'AI_QUOTA_EXCEEDED',
        request: messages().items[1],
        response: null
      })
    );
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request,
    sleep: async () => {}
  });
  await expect(
    service.ask(id(1), 'Spend?', 'stable-question-operation')
  ).rejects.toMatchObject({ code: 'limit_reached' });
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.[0]).toContain(`/messages/${id(2)}/result`);
});

it('requests bounded server-side completion with the saved message identity and no extra phone polling', async () => {
  const rows = messages();
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json({ id: id(2), status: 'queued' }, 202))
    .mockResolvedValueOnce(
      json({
        id: id(2),
        conversationId: id(1),
        status: 'completed',
        failureCode: null,
        request: rows.items[1],
        response: rows.items[0]
      })
    );
  const journal = createMemoryAssistantJournal();
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request,
    journal
  });
  await expect(
    service.ask(id(1), 'Spend?', 'bounded-result-question-key')
  ).resolves.toMatchObject({ value: { id: id(3) } });
  expect(request.mock.calls[1]?.[0]).toBe(
    `https://api.test/api/v1/assistant/conversations/${id(1)}/messages/${id(2)}/result?waitMs=8000`
  );
  expect(request.mock.calls).toHaveLength(2);
  expect(await journal.read('inert-adapter-owner', 'question')).toMatchObject({
    phase: 'completed',
    messageId: id(2),
    operationId: 'bounded-result-question-key'
  });
});

it('returns the acknowledged conversation before waiting for its answer', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(conversation, 201))
    .mockResolvedValueOnce(json({ id: id(2), status: 'queued' }, 202));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });
  await expect(
    service.createConversation(
      { question: 'Spend?' },
      'stable-create-operation'
    )
  ).resolves.toMatchObject({ value: { id: id(1), lastResponseId: null } });
  expect(request).toHaveBeenCalledTimes(2);
});

it('preserves aggregate ledger evidence and its authoritative as-of time', async () => {
  const rows = messages();
  rows.items[0]!.snapshot!.evidenceRefs = [
    { kind: 'ledger', alias: 'EVIDENCE-1', version: 12, asOf: at }
  ] as never;
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(rows));
  await expect(
    createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    }).getResponse(id(3))
  ).resolves.toMatchObject({
    dataAsOf: Date.parse(at),
    snapshot: { sources: [{ kind: 'ledger', asOf: at }] }
  });
});

it('rejects invalid evidence identifiers rather than accepting an unsupported source', async () => {
  const rows = messages();
  rows.items[0]!.snapshot!.evidenceRefs[0]!.alias =
    'https://example.test/source';
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(rows));
  await expect(
    createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    }).getResponse(id(3))
  ).rejects.toMatchObject({ code: 'representative_failure' });
});

it('keeps multiple off-page reply relationships with a single message-page read', async () => {
  const [answer, parent] = messages().items;
  const questions = Array.from({ length: 10 }, (_, i) => ({
    ...parent,
    id: id(20 + i),
    content: `Question ${i}`
  }));
  const items = questions.map((question, i) => ({
    ...answer,
    id: id(40 + i),
    replyToMessageId: question.id
  }));
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(conversation))
    .mockResolvedValueOnce(
      json({ items, questions, nextCursor: 'older-page' })
    );
  await expect(
    createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    }).getConversation(id(1))
  ).resolves.toMatchObject({
    responses: {
      items: questions.map((q) => ({
        question: q.content,
        requestMessageId: q.id
      })),
      nextCursor: 'older-page'
    }
  });
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.[0]).toContain('includeQuestions=true');
});

it('preserves complete effect fields for a validated goal', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(messages(preview())));
  await expect(
    createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    }).getActionPreview(id(5))
  ).resolves.toMatchObject({
    effect: { name: 'Buffer', targetMinor: '50000', currencyCode: 'SAR' },
    confirmationAllowed: true
  });
});

it('blocks confirmation of an incomplete transaction effect before a write', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(
      json(
        messages({
          ...preview(),
          actionType: 'transaction.create',
          payload: { amountMinor: '1250', currency: 'SAR' }
        })
      )
    );
  await expect(
    createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    }).confirmAction(id(5), 3, 'confirm-operation-0001')
  ).rejects.toMatchObject({ code: 'conflict' });
  expect(request).toHaveBeenCalledTimes(1);
});

it('reuses the first-create identity after losing its response', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockRejectedValueOnce(new Error('connection lost'))
    .mockResolvedValueOnce(json(conversation, 201))
    .mockResolvedValueOnce(json({ id: id(2), status: 'queued' }, 202));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });
  await expect(
    service.createConversation(
      { question: 'Spend?' },
      'original-create-key-0001'
    )
  ).rejects.toMatchObject({ code: 'outcome_unknown' });
  await service.createConversation(
    { question: 'Spend?' },
    'replacement-key-0002'
  );
  expect(request.mock.calls[1]?.[1]?.headers).toEqual(
    expect.objectContaining({ 'Idempotency-Key': 'original-create-key-0001' })
  );
});

it('checks acceptance after a lost message response rather than submitting another message', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(conversation, 201))
    .mockRejectedValueOnce(new Error('lost acceptance'))
    .mockResolvedValueOnce(json(conversation))
    .mockResolvedValueOnce(json({ id: id(2), status: 'processing' }));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });
  await expect(
    service.createConversation(
      { question: 'Spend?' },
      'original-create-key-0001'
    )
  ).rejects.toMatchObject({ code: 'outcome_unknown' });
  await service.createConversation(
    { question: 'Spend?' },
    'replacement-key-0002'
  );
  expect(request.mock.calls.map((call) => call[1]?.method)).toEqual([
    'POST',
    'POST',
    'GET',
    'GET'
  ]);
  expect(request.mock.calls[3]?.[0]).toContain('/messages/acceptance');
});

it('maps estimate, period and financial values from versioned answer metadata', async () => {
  const rows = messages();
  Object.assign(rows.items[1]!, {
    metadata: {
      schemaVersion: 1,
      locale: 'en',
      timezone: 'Asia/Riyadh',
      startDate: '2026-09-01',
      endDate: '2026-09-30',
      currencies: ['SAR'],
      responseType: 'estimate',
      generatedAt: at,
      values: [
        {
          key: 'expense',
          minor: '235000',
          currency: 'SAR',
          status: 'available'
        }
      ],
      reasons: ['liquidity_incomplete']
    }
  });
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(rows));
  await expect(
    createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    }).getResponse(id(3))
  ).resolves.toMatchObject({
    blocks: [{ label: 'estimate' }],
    period: '2026-09-01/2026-09-30',
    snapshot: {
      values: [{ minor: 235000, exactMinor: '235000', currency: 'SAR' }]
    },
    limitations: expect.arrayContaining(['liquidity_incomplete'])
  });
});

it('reconciles accepted work outside the current history page with a direct read after restart', async () => {
  const journal = createMemoryAssistantJournal();
  const key = 'original-question-key-0001';
  await journal.reserve(
    'inert-adapter-owner',
    'question',
    { conversationId: id(1), question: 'Spend?' },
    key
  );
  await journal.update('inert-adapter-owner', 'question', key, {
    phase: 'accepted',
    messageId: id(2)
  });
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(conversation))
    .mockResolvedValueOnce(json({ items: [], nextCursor: null }))
    .mockResolvedValueOnce(json(messages().items[1]));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request,
    journal
  });
  await service.getConversation(id(1));
  expect((await service.readQuestionOperation!())?.phase).toBe('completed');
  expect(request.mock.calls.map((call) => call[1]?.method)).toEqual([
    'GET',
    'GET',
    'GET'
  ]);
  expect(request.mock.calls[2]?.[0]).toContain(`/messages/${id(2)}`);
});

it('resumes a lost acceptance through reads only with its saved identity', async () => {
  const journal = createMemoryAssistantJournal();
  const key = 'original-create-key-0001';
  await journal.reserve(
    'inert-adapter-owner',
    'question',
    { conversationId: null, question: 'Spend?' },
    key
  );
  await journal.update('inert-adapter-owner', 'question', key, {
    phase: 'created',
    conversationId: id(1)
  });
  const rows = messages();
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json({ id: id(2), status: 'completed' }))
    .mockResolvedValueOnce(
      json({
        id: id(2),
        conversationId: id(1),
        status: 'completed',
        failureCode: null,
        request: rows.items[1],
        response: rows.items[0]
      })
    );
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request,
    journal
  });
  await expect(service.resumeQuestion!()).resolves.toMatchObject({
    value: { id: id(3) }
  });
  expect(request.mock.calls.map((call) => call[1]?.method)).toEqual([
    'GET',
    'GET'
  ]);
  expect(request.mock.calls[0]?.[1]?.headers).toEqual(
    expect.objectContaining({ 'Idempotency-Key': `${key}-message` })
  );
});

it.each(['failed', 'cancelled'])(
  'unlocks recovered terminal %s work without replay',
  async (status) => {
    const journal = createMemoryAssistantJournal();
    const key = 'original-create-key-0001';
    await journal.reserve(
      'inert-adapter-owner',
      'question',
      { conversationId: null, question: 'Spend?' },
      key
    );
    await journal.update('inert-adapter-owner', 'question', key, {
      phase: 'created',
      conversationId: id(1)
    });
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(json({ id: id(2), status }))
      .mockResolvedValueOnce(
        json({
          id: id(2),
          conversationId: id(1),
          status,
          failureCode: 'AI_FAILED',
          request: messages().items[1],
          response: null
        })
      );
    const service = createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request,
      journal
    });
    await expect(service.resumeQuestion!()).rejects.toMatchObject({
      code: 'assistant_disabled'
    });
    expect(await service.readQuestionOperation!()).toMatchObject({
      phase: 'failed',
      messageId: id(2)
    });
    await expect(
      journal.reserve(
        'inert-adapter-owner',
        'question',
        { conversationId: id(1), question: 'Income?' },
        'new-question-key-0002'
      )
    ).resolves.toMatchObject({ phase: 'prepared' });
    expect(request.mock.calls.map((call) => call[1]?.method)).toEqual([
      'GET',
      'GET'
    ]);
  }
);

it('retries a known rejection using the acknowledged empty conversation rather than creating another', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(conversation, 201))
    .mockResolvedValueOnce(json({ code: 'AI_QUOTA_EXCEEDED' }, 429))
    .mockResolvedValueOnce(json(conversation))
    .mockResolvedValueOnce(json({ code: 'AI_MESSAGE_NOT_FOUND' }, 404))
    .mockResolvedValueOnce(json({ id: id(2), status: 'queued' }, 202));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });
  await expect(
    service.createConversation(
      { question: 'Spend?' },
      'original-create-key-0001'
    )
  ).rejects.toMatchObject({ code: 'limit_reached' });
  await expect(
    service.createConversation({ question: 'Income?' }, 'new-question-key-0002')
  ).resolves.toMatchObject({ value: { id: id(1) } });
  expect(
    request.mock.calls.filter(
      (call) =>
        String(call[0]).endsWith('/conversations') && call[1]?.method === 'POST'
    )
  ).toHaveLength(1);
});

it('reconciles a lost confirmation response with its original version and identity', async () => {
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(messages(preview())))
    .mockRejectedValueOnce(new Error('lost commit response'))
    .mockResolvedValueOnce(json(messages(preview('confirmed', 4))))
    .mockResolvedValueOnce(
      json({
        sourceId: id(5),
        actionType: 'savings_goal.create',
        resourceId: id(6),
        status: 'executed',
        replayed: true
      })
    )
    .mockResolvedValueOnce(json(messages(preview('executed', 6))));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request,
    now: () => Date.parse(at)
  });
  await expect(
    service.confirmAction(id(5), 3, 'original-confirm-key-0001')
  ).rejects.toMatchObject({ code: 'outcome_unknown' });
  await expect(
    service.confirmAction(id(5), 4, 'replacement-confirm-key-0002')
  ).resolves.toMatchObject({ value: { status: 'succeeded', version: 6 } });
  expect(request.mock.calls[3]?.[1]?.headers).toEqual(
    expect.objectContaining({ 'Idempotency-Key': 'original-confirm-key-0001' })
  );
  expect(JSON.parse(String(request.mock.calls[3]?.[1]?.body))).toEqual({
    expectedVersion: 3
  });
});

it.each([
  [
    'https://api.staging.masarifiratibi.com',
    'com.masarifi.mobile.dev',
    true,
    'staging-development'
  ],
  [
    'https://api.staging.masarifiratibi.com/',
    'com.masarifi.mobile.dev',
    true,
    'staging-development'
  ],
  [
    'https://api.staging.masarifiratibi.com',
    'com.masarifi.mobile',
    true,
    undefined
  ],
  [
    'https://api.staging.masarifiratibi.com',
    'com.masarifi.mobile.dev',
    false,
    undefined
  ],
  [
    'https://api.masarifiratibi.com',
    'com.masarifi.mobile.dev',
    true,
    undefined
  ],
  [
    'https://api.staging.masarifiratibi.com.evil.test',
    'com.masarifi.mobile.dev',
    true,
    undefined
  ]
])(
  'routes assistant requests only for the exact DEV staging runtime (%s, %s, %s)',
  async (baseUrl, packageName, development, expectedVariant) => {
    const previousDev = __DEV__;
    const previousPackage = Constants.expoConfig!.android!.package;
    try {
      (globalThis as unknown as { __DEV__: boolean }).__DEV__ = development;
      Constants.expoConfig!.android!.package = packageName;
      const request = jest.fn<
        ReturnType<typeof fetch>,
        Parameters<typeof fetch>
      >(async () =>
        json({
          policyVersion: 'v1',
          granted: false,
          grantedAt: null,
          revokedAt: null,
          version: 1
        })
      );
      await createLiveAssistantApiService({
        baseUrl,
        token: async () => 'owner',
        request
      }).getConsent();
      const headers = request.mock.calls[0]?.[1]?.headers as Record<
        string,
        string
      >;
      expect(headers).toMatchObject({ Authorization: 'Bearer owner' });
      expect(headers['X-Masarifi-Client-Variant']).toBe(expectedVariant);
    } finally {
      (globalThis as unknown as { __DEV__: boolean }).__DEV__ = previousDev;
      Constants.expoConfig!.android!.package = previousPackage;
    }
  }
);

it('starts conversation detail and message reads together while preserving the owner boundary', async () => {
  let release!: (response: Response) => void;
  const detail = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const request = jest.fn(async (input: RequestInfo | URL) =>
    String(input).includes('/messages?') ? json(messages()) : detail
  );
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });
  const pending = service.getConversation(id(1));
  for (let step = 0; step < 20; step++) await Promise.resolve();
  const urls = request.mock.calls.map(([input]) => String(input));
  release(json(conversation));
  await expect(pending).resolves.toMatchObject({
    responses: { items: [{ id: id(3) }] }
  });
  expect(urls).toHaveLength(2);
  expect(urls[1]).toContain('/messages?limit=99');
});

it('refreshes a known response by ID in one request', async () => {
  const urls: string[] = [];
  const request = jest.fn(async (input: RequestInfo | URL) => {
    const path = String(input);
    urls.push(path);
    return json(path.includes('/messages') ? messages() : conversation);
  });
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  });
  await service.getConversation(id(1));
  urls.length = 0;
  await expect(service.getResponse(id(3))).resolves.toMatchObject({
    id: id(3),
    conversationId: id(1)
  });
  expect(urls).toEqual([`https://api.test/api/v1/assistant/messages/${id(3)}`]);
});

it('does not reuse a known response reference across owners', async () => {
  let owner = 'owner-a';
  const urls: string[] = [];
  const request = jest.fn(async (input: RequestInfo | URL) => {
    const path = String(input);
    urls.push(path);
    return json(
      owner === 'owner-b'
        ? { items: [], nextCursor: null }
        : path.includes('/messages?')
          ? messages()
          : conversation
    );
  });
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    request,
    identity: async () => {
      const captured = owner;
      return {
        userId: captured,
        token: captured,
        assertCurrent: async () => {
          if (owner !== captured) throw new Error('session_expired');
        }
      };
    }
  });
  await service.getConversation(id(1));
  owner = 'owner-b';
  urls.length = 0;
  await expect(service.getResponse(id(3))).rejects.toMatchObject({
    code: 'not_found'
  });
  expect(urls).toEqual([`https://api.test/api/v1/assistant/messages/${id(3)}`]);
});

it.each([
  [undefined, '2026-09-01/2026-09-30'],
  ['selected_period', '2026-09-01/2026-09-30'],
  ['all_history', null],
  ['multiple_periods', null],
  ['current_state', null]
])(
  'labels the answer period from metadata scope %s',
  async (scope, expectedPeriod) => {
    const rows = messages();
    Object.assign(rows.items[1]!, {
      metadata: {
        schemaVersion: 1,
        locale: 'en',
        timezone: 'Asia/Riyadh',
        startDate: '2026-09-01',
        endDate: '2026-09-30',
        currencies: ['SAR'],
        responseType: 'fact',
        generatedAt: at,
        ...(scope === undefined ? {} : { scope })
      }
    });
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(json(rows));
    await expect(
      createLiveAssistantApiService({
        baseUrl: 'https://api.test',
        token: async () => 'owner',
        request
      }).getResponse(id(3))
    ).resolves.toMatchObject({
      period: expectedPeriod,
      blocks: [{ key: 'Safe answer' }]
    });
  }
);

const backendAgentMetadataFixture = {
  schemaVersion: 1,
  promptSha256:
    'aa1e2b96ce075d8c740011a3e560b47a588d2cfbece338f3a2827c75633abc23',
  locale: 'en',
  timezone: 'Asia/Riyadh',
  scope: 'all_history',
  startDate: '2026-10-16',
  endDate: '2026-10-16',
  currencies: [],
  responseType: 'fact',
  generatedAt: '2026-10-16T09:00:00.000Z',
  values: [],
  reasons: []
};

it('restores stored line separators to organized prose without changing amounts (QA08)', async () => {
  const rows = messages();
  const reply = rows.items[0];
  if (!reply) throw Error('Expected response fixture');
  reply.content =
    'مصروف — متجر 24 — 2.5 ريال\u2028مصروف — متجر — -12.345 KWD\u2028مصروف — كتب — 1,000 JPY';
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(rows));
  const response = await createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  }).getResponse(id(3));
  expect(response.blocks[0]?.key).toBe(
    'مصروف — متجر 24 — 2.5 ريال\nمصروف — متجر — -12.345 KWD\nمصروف — كتب — 1,000 JPY'
  );
});

it.each([1, 2])(
  'maps a supported spending presentation and safely retains text for unknown version %s',
  async (version) => {
    const rows = messages();
    Object.assign(rows.items[1]!, {
      metadata: {
        ...backendAgentMetadataFixture,
        spendingSummary: { ...spendingPresentationFixture, version }
      }
    });
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(json(rows));
    const response = await createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    }).getResponse(id(3));
    expect(response.blocks[0]?.key).toBe('Safe answer');
    expect(
      Reflect.get(assistantResponseSchema.parse(response), 'spendingSummary')
    ).toEqual(version === 1 ? spendingPresentationFixture : undefined);
  }
);

it('maps a scope refusal as a notice without a financial period or confirmed-fact label', async () => {
  const rows = messages();
  Object.assign(rows.items[1]!, {
    metadata: {
      ...backendAgentMetadataFixture,
      responseType: 'redirect',
      scope: 'current_state',
      reasons: ['outside_financial_scope']
    }
  });
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(rows));
  await expect(
    createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    })
      .getResponse(id(3))
      .then((response) => assistantResponseSchema.parse(response))
  ).resolves.toMatchObject({
    responseType: 'safe_redirect',
    period: null,
    limitations: [],
    blocks: [{ label: 'scope', key: 'Safe answer' }]
  });
});

it('labels a missing-information clarification without claiming a confirmed fact', async () => {
  const rows = messages();
  Object.assign(rows.items[1]!, {
    metadata: {
      ...backendAgentMetadataFixture,
      responseType: 'missing',
      scope: 'current_state'
    }
  });
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(rows));
  const response = await createLiveAssistantApiService({
    baseUrl: 'https://api.test',
    token: async () => 'owner',
    request
  }).getResponse(id(3));
  expect(assistantResponseSchema.parse(response)).toMatchObject({
    responseType: 'insufficient_data',
    blocks: [{ label: 'clarification', key: 'Safe answer' }]
  });
});

it('accepts backend agent metadata with a validated prompt hash without losing the answer', async () => {
  const rows = messages();
  Object.assign(rows.items[1]!, { metadata: backendAgentMetadataFixture });
  const request = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(json(rows));
  await expect(
    createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    }).getResponse(id(3))
  ).resolves.toMatchObject({
    period: null,
    blocks: [{ key: 'Safe answer' }],
    conversationId: id(1)
  });
});

it.each(['a'.repeat(63), 'g'.repeat(64), null])(
  'rejects malformed backend agent prompt hash %s',
  async (promptSha256) => {
    const rows = messages();
    Object.assign(rows.items[1]!, {
      metadata: { ...backendAgentMetadataFixture, promptSha256 }
    });
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(json(rows));
    await expect(
      createLiveAssistantApiService({
        baseUrl: 'https://api.test',
        token: async () => 'owner',
        request
      }).getResponse(id(3))
    ).rejects.toMatchObject({ code: 'representative_failure' });
  }
);

it('exposes an identity-only assistant adapter as available before global token registration', () => {
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.staging.masarifiratibi.com',
    identity: async () => ({
      userId: 'inert-owner',
      token: 'inert-token',
      assertCurrent: async () => undefined
    })
  });
  expect(service.metadata).toMatchObject({
    id: 'phase09-assistant-http',
    availability: 'available'
  });
});

it('selects the live assistant module before a Clerk bridge registers its global token provider', () => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    EXPO_PUBLIC_CLIENT_MODE: process.env.EXPO_PUBLIC_CLIENT_MODE,
    EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
    EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:
      process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY
  };
  try {
    process.env.NODE_ENV = 'development';
    process.env.EXPO_PUBLIC_CLIENT_MODE = 'live';
    process.env.EXPO_PUBLIC_API_URL = 'https://api.staging.masarifiratibi.com';
    process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY =
      'pk_live_nonfunctionalfixture';
    jest.isolateModules(() => {
      const selected = jest.requireActual<
        typeof import('../assistant-service')
      >('../assistant-service');
      expect(selected.assistantService.metadata).toMatchObject({
        id: 'phase09-assistant-http',
        availability: 'available'
      });
    });
  } finally {
    for (const key of Object.keys(previous) as (keyof typeof previous)[]) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
it.each([
  ['response', id(3), `/api/v1/assistant/messages/${id(3)}`],
  ['preview', id(5), `/api/v1/assistant/previews/${id(5)}`]
] as const)(
  'loads %s by ID with one request regardless of conversation count',
  async (kind, targetId, path) => {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue(json(messages(preview())));
    const service = createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    });
    const result =
      kind === 'response'
        ? await service.getResponse(targetId)
        : await service.getActionPreview(targetId);
    expect(result.id).toBe(targetId);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0]).toBe(`https://api.test${path}`);
  }
);

it('does not scan conversations when a direct response lookup is missing or forbidden', async () => {
  for (const status of [404, 403]) {
    const request = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue(
        json(
          {
            code: status === 404 ? 'AI_MESSAGE_NOT_FOUND' : 'AI_OWNER_INACTIVE'
          },
          status
        )
      );
    const service = createLiveAssistantApiService({
      baseUrl: 'https://api.test',
      token: async () => 'owner',
      request
    });
    await expect(service.getResponse(id(3))).rejects.toMatchObject({
      code: status === 404 ? 'not_found' : 'forbidden'
    });
    expect(request).toHaveBeenCalledTimes(1);
  }
});

it.each([
  { status: 404, phase: 'failed' },
  { status: 403, phase: 'created' },
  { status: 503, phase: 'created' },
  { status: 200, phase: 'accepted' }
])('reconciles a masked read conflict by original key after a $status check', async ({ status, phase }) => {
  const journal = createMemoryAssistantJournal();
  const key = 'sample-read-conflict-001';
  const request = jest.fn()
    .mockResolvedValueOnce(json(conversation))
    .mockResolvedValueOnce(json({ code: 'INTERNAL_ERROR' }, 409))
    .mockResolvedValueOnce(json(status === 200 ? { id: id(2), status: 'queued' } : { code: 'NOT_FOUND' }, status));
  const service = createLiveAssistantApiService({
    baseUrl: 'https://api.test', token: async () => 'owner', journal, request
  });
  const run = service.createConversation({ question: 'Budget?', intent: 'budget_status' }, key);
  if (status === 200) await expect(run).resolves.toMatchObject({ value: { id: id(1) } });
  else if (status === 404) await expect(run).rejects.toMatchObject({ code: 'question_rejected' });
  else await expect(run).rejects.toBeTruthy();
  expect(request.mock.calls.map((call) => call[1].method)).toEqual(['POST', 'POST', 'GET']);
  expect(request.mock.calls[2][1].headers['Idempotency-Key']).toBe(key + '-message');
  expect(await service.readQuestionOperation!()).toMatchObject({ phase, operationId: key });
});

it('reconciles a legacy read-only follow-up without an intent by its exact id', async () => {
  const request = jest.fn().mockResolvedValueOnce(json({code:'INTERNAL_ERROR'},409)).mockResolvedValueOnce(json({code:'NOT_FOUND'},404));
  const service=createLiveAssistantApiService({baseUrl:'https://api.test',token:async ()=>'owner',request});
  const key='sample-follow-up-read-001';
  await expect(service.ask(id(1),'وين يروح راتبي؟',key)).rejects.toMatchObject({code:'question_rejected'});
  expect(request.mock.calls[1][1].headers['Idempotency-Key']).toBe(key);
  expect(await service.readQuestionOperation!()).toMatchObject({phase:'failed',operationId:key});
});

it('does not reconcile a free-form command as a suggested read', async () => {
  const request=jest.fn().mockResolvedValueOnce(json({code:'INTERNAL_ERROR'},409));
  const service=createLiveAssistantApiService({baseUrl:'https://api.test',token:async ()=>'owner',request});
  await expect(service.ask(id(1),'عدل ميزانية المطاعم','sample-command-001')).rejects.toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
});

it('scopes direct reads to the original owner and validates the month', async () => {
  const request=jest.fn().mockResolvedValueOnce(json({ok:true}));
  const service=createLiveAssistantApiService({baseUrl:'https://api.test',token:async ()=>'owner',request});
  await expect(service.readFacts!('budget_status','other','2026-12')).rejects.toMatchObject({code:'session_expired'});
  await expect(service.readFacts!('budget_status','inert-adapter-owner','2026-13')).resolves.toBeNull();
  expect(request).not.toHaveBeenCalled();
  await service.readFacts!('recent_transactions','inert-adapter-owner','2026-12');
  expect(request.mock.calls[0][0]).toBe('https://api.test/api/v1/transactions?limit=10&status=confirmed');
});
