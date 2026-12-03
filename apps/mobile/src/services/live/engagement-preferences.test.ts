import { createNotificationPreferences } from '@/domain/notifications';
import type { NotificationPreferences } from '@/domain/notifications';
import { useAppShellStore } from '@/state/app-shell';

import { createLiveNotificationService } from './engagement-service';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn()
}));
jest.mock('@/config/mobile-automation', () => ({
  isMobileAutomationEnabled: jest.fn(() => false)
}));

const quiet = {
  enabled: false,
  start: '22:00',
  end: '07:00',
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  timeZone: 'Asia/Riyadh'
};

function response(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function row(eventType: string, enabled: boolean, channel = 'push') {
  return { channel, eventType, enabled, quietHours: quiet, version: 3 };
}

/** Behaves like the SQLite repository: versions must advance by exactly one. */
function versionedLocalStore() {
  const rows = new Map<string, NotificationPreferences>();
  return {
    rows,
    getNotificationPreferences: jest.fn(async (owner?: string | null) => {
      const value = rows.get(owner ?? 'singleton');
      if (!value) throw new Error('not_found');
      return value;
    }),
    saveNotificationPreferences: jest.fn(
      async (
        value: NotificationPreferences,
        expected: number | null,
        owner?: string | null
      ) => {
        const current = rows.get(owner ?? 'singleton')?.version ?? null;
        if (current !== expected || value.version !== (current ?? 0) + 1)
          throw new Error('conflict');
        rows.set(owner ?? 'singleton', value);
        return value;
      }
    )
  };
}

function savedItems(request: jest.Mock, call = 1) {
  return (
    JSON.parse(String((request.mock.calls[call]?.[1] as RequestInit).body)) as {
      items: { channel: string; eventType: string; enabled: boolean }[];
    }
  ).items;
}

function service(request: jest.Mock, store = versionedLocalStore()) {
  return createLiveNotificationService({
    baseUrl: 'https://api.example.test',
    token: async () => 'token',
    request: request as unknown as typeof fetch,
    preferences: store
  } as never);
}

const originalSession = useAppShellStore.getState().session;
afterEach(() => useAppShellStore.setState({ session: originalSession }));

it('preserves mixed email opt-outs when only quiet hours change', async () => {
  const items = [
    row('planning.budget_category_exceeded.v1', false, 'email'),
    row('account.credit_card_payment_due', true, 'email')
  ];
  const request = jest
    .fn()
    .mockResolvedValueOnce(response({ items, version: 2 }))
    .mockImplementationOnce(async (_url: string, init: RequestInit) =>
      response({ items: JSON.parse(String(init.body)).items.map((item: object) => ({ ...item, version: 3 })), version: 3 })
    );
  const live = service(request);
  const loaded = await live.getPreferences();
  await live.savePreferences(
    { ...loaded, quietHours: { ...loaded.quietHours, enabled: true } },
    2,
    'quiet-only'
  );
  expect(savedItems(request)[0]).not.toHaveProperty('version');
  expect(
    savedItems(request).filter((item) => item.channel === 'email')
  ).toEqual([
    expect.objectContaining({
      eventType: 'planning.budget_category_exceeded.v1',
      enabled: false
    }),
    expect.objectContaining({
      eventType: 'account.credit_card_payment_due',
      enabled: true
    })
  ]);
});

it('does not publish a delayed save into the next account local row', async () => {
  useAppShellStore.setState({
    session: { status: 'authenticated', userId: 'owner-a' } as never
  });
  const store = versionedLocalStore();
  let finish!: (value: Response) => void;
  const request = jest
    .fn()
    .mockResolvedValueOnce(response({ items: [], version: 2 }))
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        })
    );
  const live = service(request, store);
  const loaded = await live.getPreferences();
  const pending = live.savePreferences(
    { ...loaded, hideAmountsOnLockScreen: false },
    2,
    'owner-a-save'
  );
  const rejection = expect(pending).rejects.toBeDefined();
  for (let tick = 0; tick < 20 && !finish; tick += 1) await Promise.resolve();
  expect(finish).toBeDefined();
  useAppShellStore.setState({
    session: { status: 'authenticated', userId: 'owner-b' } as never
  });
  finish(response({ items: [], version: 3 }));
  await rejection;
  expect(store.rows.has('owner-b')).toBe(false);
});

it('loads preferences that name an event type this build does not know, and saves that row unchanged', async () => {
  const items = [
    row('transaction.created', true),
    row('future.feature_ready.v1', false),
    row('dev.reminder.app_inactive.3d', true)
  ];
  const request = jest
    .fn()
    .mockResolvedValueOnce(response({ items, version: 4 }))
    .mockImplementationOnce(async (_url: string, init: RequestInit) =>
      response({ items: JSON.parse(String(init.body)).items.map((item: object) => ({ ...item, version: 3 })), version: 5 })
    );
  const live = service(request);

  const loaded = await live.getPreferences();
  expect(loaded.categoryEnabled.transaction).toBe(true);

  await live.savePreferences(
    {
      ...loaded,
      categoryEnabled: { ...loaded.categoryEnabled, transaction: false }
    },
    4,
    'op-1'
  );
  const sent = savedItems(request);
  expect(
    sent.find((item) => item.eventType === 'future.feature_ready.v1')
  ).toMatchObject({ enabled: false });
  expect(
    sent.find((item) => item.eventType === 'dev.reminder.app_inactive.3d')
  ).toMatchObject({ enabled: true });
  expect(
    sent.find((item) => item.eventType === 'transaction.created')
  ).toMatchObject({ enabled: false });
});

it('turns one group back on after every push notification was turned off', async () => {
  const allOff = [
    row('ai.budget_threshold.v1', false),
    row('planning.obligation_overdue', false),
    row('account.credit_card_payment_due', false),
    row('transaction.created', false)
  ];
  const request = jest
    .fn()
    .mockResolvedValueOnce(response({ items: allOff, version: 9 }))
    .mockImplementationOnce(async (_url: string, init: RequestInit) =>
      response({ items: JSON.parse(String(init.body)).items.map((item: object) => ({ ...item, version: 3 })), version: 10 })
    );
  const live = service(request);

  const loaded = await live.getPreferences();
  expect(loaded.phoneEnabled).toBe(false);
  expect(loaded.groupEnabled).toMatchObject({
    budget: false,
    installments: false,
    card_due: false
  });

  const saved = await live.savePreferences(
    { ...loaded, groupEnabled: { ...loaded.groupEnabled, budget: true } },
    9,
    'op-2'
  );
  const sent = savedItems(request);
  const enabled = (eventType: string) =>
    sent.find((item) => item.channel === 'push' && item.eventType === eventType)
      ?.enabled;
  expect(enabled('ai.budget_threshold.v1')).toBe(true);
  expect(enabled('planning.budget_category_threshold.v1')).toBe(true);
  expect(enabled('planning.obligation_overdue')).toBe(false);
  expect(enabled('account.credit_card_payment_due')).toBe(false);
  expect(enabled('transaction.created')).toBe(false);
  expect(saved.value.phoneEnabled).toBe(true);
});

it('adds rows for groups the account has no rows for, and copies only important types to email', async () => {
  const items = [
    row('account.credit_card_payment_due', true),
    row('account.credit_card_payment_due', true, 'email'),
    row('report.ready', true, 'email')
  ];
  const request = jest
    .fn()
    .mockResolvedValueOnce(response({ items, version: 2 }))
    .mockImplementationOnce(async (_url: string, init: RequestInit) =>
      response({ items: JSON.parse(String(init.body)).items.map((item: object) => ({ ...item, version: 3 })), version: 3 })
    );
  const live = service(request);

  const loaded = await live.getPreferences();
  expect(loaded.emailCopyEnabled).toBe(true);
  expect(loaded.groupEnabled.weekly_summary).toBe(true);

  await live.savePreferences(
    {
      ...loaded,
      emailCopyEnabled: false,
      groupEnabled: { ...loaded.groupEnabled, weekly_summary: false }
    },
    2,
    'op-3'
  );
  const sent = savedItems(request);
  const find = (channel: string, eventType: string) =>
    sent.filter(
      (item) => item.channel === channel && item.eventType === eventType
    );
  expect(find('push', 'report.weekly_summary.v1')).toEqual([
    expect.objectContaining({ enabled: false })
  ]);
  expect(find('email', 'account.credit_card_payment_due')).toEqual([
    expect.objectContaining({ enabled: false })
  ]);
  expect(find('email', 'planning.obligation_due_soon.v1')).toEqual([
    expect.objectContaining({ enabled: false })
  ]);
  // Report emails are not part of the email copy and stay as they were.
  expect(find('email', 'report.ready')).toEqual([
    expect.objectContaining({ enabled: true })
  ]);
  expect(
    new Set(sent.map((item) => `${item.channel}:${item.eventType}`)).size
  ).toBe(sent.length);
});

it('keeps the first save on a fresh phone when the server version is ahead of the local copy', async () => {
  useAppShellStore.setState({
    session: { status: 'authenticated', userId: 'owner-a' } as never
  });
  const store = versionedLocalStore();
  const request = jest
    .fn()
    .mockResolvedValueOnce(
      response({ items: [row('transaction.created', true)], version: 6 })
    )
    .mockImplementation(async (_url: string, init: RequestInit) =>
      response({ items: JSON.parse(String(init.body)).items.map((item: object) => ({ ...item, version: 3 })), version: 7 })
    );
  const live = service(request, store);

  const loaded = await live.getPreferences();
  const saved = await live.savePreferences(loaded, 6, 'op-4');
  expect(saved.value.version).toBe(7);
  expect(store.rows.get('owner-a')?.version).toBe(1);
  await live.savePreferences(saved.value, 7, 'op-5');
  expect(store.rows.get('owner-a')?.version).toBe(2);
  expect(store.rows.has('singleton')).toBe(false);
});

it('keeps device-only choices apart for each signed-in account', async () => {
  const store = versionedLocalStore();
  store.rows.set('owner-a', {
    ...createNotificationPreferences(1),
    hideAmountsOnLockScreen: false
  });
  const request = jest
    .fn()
    .mockImplementation(async () => response({ items: [], version: 1 }));
  const live = service(request, store);

  useAppShellStore.setState({
    session: { status: 'authenticated', userId: 'owner-a' } as never
  });
  expect((await live.getPreferences()).hideAmountsOnLockScreen).toBe(false);
  useAppShellStore.setState({
    session: { status: 'authenticated', userId: 'owner-b' } as never
  });
  expect((await live.getPreferences()).hideAmountsOnLockScreen).toBe(true);
});

it('reports a granted phone whose push registration failed as unavailable', async () => {
  const phone = {
    getPermission: jest.fn().mockResolvedValue('granted'),
    registerCategories: jest.fn().mockResolvedValue(undefined)
  };
  const live = createLiveNotificationService({
    baseUrl: 'https://api.example.test',
    token: async () => 'token',
    request: jest.fn() as unknown as typeof fetch,
    phone,
    pushRegistration: async () => null
  } as never);

  await expect(live.ensureDeviceRegistration?.()).resolves.toBe('unavailable');
});

it('shows the email copy on while any important email is still sent, and turns them all off together', async () => {
  // A new account: the budget email starts off, card due emails start on.
  const items = [
    row('planning.budget_category_exceeded.v1', false, 'email'),
    row('account.credit_card_payment_due', true, 'email')
  ];
  const request = jest
    .fn()
    .mockResolvedValueOnce(response({ items, version: 2 }))
    .mockImplementationOnce(async (_url: string, init: RequestInit) =>
      response({ items: JSON.parse(String(init.body)).items.map((item: object) => ({ ...item, version: 3 })), version: 3 })
    );
  const live = service(request);

  const loaded = await live.getPreferences();
  expect(loaded.emailCopyEnabled).toBe(true);

  await live.savePreferences({ ...loaded, emailCopyEnabled: false }, 2, 'op-6');
  const emails = savedItems(request).filter((item) => item.channel === 'email');
  expect(emails.length).toBeGreaterThan(0);
  expect(emails.every((item) => !item.enabled)).toBe(true);
});
