import { defaultSnapshot } from '@masarifi/transaction-parser';
import { changeLocale } from '@/localization/i18n';
import { completeBankSmsSetup, disableBankSms, enableBankSms, readBankSmsSetup, refreshEnabledBankSms, verifyPendingBankSms } from './bank-sms-setup.ios';
import { synchronizeBankSmsNotificationLocale } from './bank-sms-notice-locale.ios';

import { requestRecentAuthentication } from '../live/http-client';

const mockExtraCategories: {id:string; status:string; financialType:string; labelAr:string; labelEn:string}[] = [];
const mockAssertActor = jest.fn(async () => undefined);
jest.mock('../live/http-client', () => ({
  requestRecentAuthentication: jest.fn()
}));

let setup: Record<string, unknown>;
let notificationLocale: string | undefined;
let mockCompleted = false;
const mockNative = {
  resumeSession: jest.fn(async () => undefined),
  retryVerified: jest.fn(async () => undefined),
  status: jest.fn(async () => ({ enabled: true, pending: 0 })),
  revision: async () => 0,
  enable: async (json: string) => {
    setup = JSON.parse(json);
  },
  updateNotificationLocale: async (
    _owner: string,
    _session: string,
    locale: string
  ) => {
    notificationLocale = locale;
  }
};
let mockSession = { status: 'authenticated', userId: 'owner' };

jest.mock('@/storage/voice-category-preference-repository', () => ({
  VoiceCategoryPreferenceRepository: class {
    async listActiveForOwner() {
      return [{ merchantKey: 'qa shop', categoryId: 'category' }];
    }
  }
}));

jest.mock('@/storage/app-shell-storage', () => ({
  createAppShellStorage: () => ({
    loadTrackingHomeCardDismissed: async () => mockCompleted,
    saveTrackingHomeCardDismissed: async (completed: boolean) => { mockCompleted = completed; }
  })
}));

jest.mock('./bank-sms-bridge.ios', () => ({
  bankSmsNative: () => mockNative,
  disableBankSmsForOwner: async () => undefined
}));
jest.mock('@/config/client-runtime', () => ({
  isBenchmarkReadOnly: () => false,
  resolveClientRuntime: () => ({
    mode: 'live',
    apiUrl: 'https://api.masarifiratibi.com',
    clerkPublishableKey: 'pk_live_qa'
  })
}));
jest.mock('@/state/preferences', () => ({
  usePreferenceStore: { getState: () => ({ defaultAccountId: 'account' }) }
}));
jest.mock('@/state/app-shell', () => ({
  useAppShellStore: { getState: () => ({ session: mockSession }) }
}));
jest.mock('@/state/tracking-admission', () => ({
  captureTrackingAdmission: () => () => undefined
}));
jest.mock('../financial-generation', () => ({
  reconcileFinancialReset: async () => ({ generation: 0 })
}));
jest.mock('../live/auth-service', () => ({
  readLogoutSessionAnchor: async () => 'session',
  captureLiveClerkIdentity: async () => ({
    userId: 'owner',
    sessionId: 'session',
    assertCurrent: mockAssertActor
  })
}));
jest.mock('../live/account-service', () => ({
  createLiveAccountService: () => ({
    listAccounts: async () => [
      { id: 'account', name: 'QA Bank', status: 'active', currencyCode: 'KWD', type: 'bank', automaticTrackingEnabled: true, institution: 'QA', lastFour: '0123' }
    ]
  })
}));
const mockRules = jest.fn();
jest.mock('../live/automatic-tracking-service', () => ({
  createLiveAutomaticTrackingService: () => ({ getRuleConfiguration: mockRules })
}));
jest.mock('../live/category-lifecycle-service', () => ({
  createLiveCategoryLifecycleService: () => ({
    listCategories: async () => [
      {
        id: 'category',
        status: 'active',
        financialType: 'expense',
        labelAr: 'التسوق',
        labelEn: 'Shopping'
      }, ...mockExtraCategories
    ],
    serverCategoryId: (id:string) => 'server-' + id
  })
}));

beforeEach(() => {
  mockRules.mockReset().mockRejectedValue(new Error('offline'));
  mockExtraCategories.length = 0;
  mockCompleted = false;
  jest.mocked(requestRecentAuthentication).mockReset();
  mockNative.retryVerified.mockClear();
  mockAssertActor.mockReset().mockResolvedValue(undefined);
  mockNative.status.mockReset().mockResolvedValue({ enabled: true, pending: 0 });
  changeLocale('ar');
  notificationLocale = undefined;
  mockSession = { status: 'authenticated', userId: 'owner' };
});

it('persists completion only after finishing the enabled guide and clears it on disabling', async () => {
  await enableBankSms();
  expect((await readBankSmsSetup()).setupCompleted).toBe(false);
  mockNative.status.mockResolvedValue({ enabled: true, pending: 0, accounts: [{ automaticRouting: true }] } as Awaited<ReturnType<typeof mockNative.status>>);
  await completeBankSmsSetup();
  expect((await readBankSmsSetup()).setupCompleted).toBe(true);
  await disableBankSms();
  expect((await readBankSmsSetup()).setupCompleted).toBe(false);
});

it('keeps the home prompt when enabled without a destination', async () => {
  await expect(completeBankSmsSetup()).rejects.toThrow('bank_sms_unavailable');
  expect(mockCompleted).toBe(false);
});

it('requires capture consent before recording guide completion', async () => {
  mockNative.status.mockResolvedValue({ enabled: false, pending: 0 });
  await expect(completeBankSmsSetup()).rejects.toThrow('bank_sms_unavailable');
  expect(mockCompleted).toBe(false);
});

it('publishes the app locale, both category labels and the currency scale for native save notices', async () => {
  await enableBankSms();
  expect(setup).toMatchObject({
    notificationLocale: 'ar',
    preferences: { defaultAccountId: 'account', expenseId: 'server-category', merchants: { 'qa shop': 'server-category' } },
    accounts: [
      { id: 'account', name: 'QA Bank', currency: 'KWD', minorUnitScale: 3, automaticRouting: true, lastFour: '0123', institution: 'QA' }
    ],
    categories: [
      {
        id: 'server-category',
        name: 'التسوق',
        nameAr: 'التسوق',
        nameEn: 'Shopping'
      }
    ]
  });
});

it('renews an expired owner session before refreshing pending work', async () => {
  mockNative.status.mockResolvedValueOnce({ enabled:false, pending:0, canResume:true } as Awaited<ReturnType<typeof mockNative.status>>)
    .mockResolvedValue({ enabled:true, pending:1 });
  await refreshEnabledBankSms();
  expect(mockNative.resumeSession).toHaveBeenCalledWith('owner', 'session', 0);
  expect(setup).toMatchObject({ refreshOnly:true, owner:'owner' });
});

it('prefers Other over a legacy shopping default without changing merchant rules', async () => {
  mockExtraCategories.push({id:'other-expense',financialType:'expense',status:'active',labelAr:'أخرى',labelEn:'Other'},
    {id:'shopping',financialType:'expense',status:'active',labelAr:'التسوق',labelEn:'Shopping'});
  await enableBankSms({expenseId:'server-shopping'});
  expect(setup).toMatchObject({preferences:{expenseId:'server-other-expense',merchants:{'qa shop':'server-category'}}});
});

it('publishes the cash withdrawal category only once the server has it', async () => {
  await enableBankSms();
  expect((setup.preferences as Record<string, unknown>).withdrawalId).toBeUndefined();
  mockExtraCategories.push({id:'cash-withdrawal',financialType:'expense',status:'active',labelAr:'سحب نقدي',labelEn:'Cash withdrawal'});
  mockNative.status.mockResolvedValue({ enabled: true, pending: 0, preferences: { expenseId: 'server-category' } } as Awaited<ReturnType<typeof mockNative.status>>);
  await refreshEnabledBankSms();
  expect(setup).toMatchObject({ preferences: { withdrawalId: 'server-cash-withdrawal', expenseId: 'server-category' } });
});

it('publishes server words for Shortcut texts and never lets them block setup', async () => {
  const words = { ...defaultSnapshot, rules: [...defaultSnapshot.rules,
    { ruleKey: 'action.user_words', family: 'action' as const, enabled: false, priority: 1, any: ['learned'], effects: {} }] };
  mockRules.mockResolvedValue({ snapshot: words });
  await enableBankSms();
  const rules = JSON.parse(setup.rules as string) as { ruleKey: string; enabled: boolean }[];
  expect(rules).toContainEqual(expect.objectContaining({ ruleKey: 'action.user_words', enabled: false }));
  expect(rules.some((rule) => rule.ruleKey === 'exclude.otp')).toBe(true);
  // Android wallet notifications never reach a Shortcut.
  expect(rules.some((rule) => rule.ruleKey.includes('samsung'))).toBe(false);

  mockRules.mockRejectedValue(new Error('offline'));
  await enableBankSms();
  expect(setup.rules).toBeUndefined();
  mockRules.mockResolvedValue({ snapshot: { ...words, rules: words.rules.map((rule) => ({ ...rule, any: Array(64).fill('ك'.repeat(160)) })) } });
  await enableBankSms();
  expect(setup.rules).toBeUndefined();
});

it('does not wait for a server that never answers', async () => {
  jest.useFakeTimers();
  try {
    mockRules.mockReturnValue(new Promise(() => undefined));
    const enabling = enableBankSms();
    await jest.advanceTimersByTimeAsync(5000);
    await enabling;
    expect(setup.rules).toBeUndefined();
  } finally {
    jest.useRealTimers();
  }
});

it('updates notice language without enabling capture again', async () => {
  changeLocale('en');
  await synchronizeBankSmsNotificationLocale('en');
  expect(notificationLocale).toBe('en');
});

it('does not let a stale locale refresh overwrite the current app language', async () => {
  changeLocale('en');
  await synchronizeBankSmsNotificationLocale('ar');
  expect(notificationLocale).toBeUndefined();
});

it('drops presentation work when the owner changes during the session-anchor read', async () => {
  const updating = synchronizeBankSmsNotificationLocale('ar');
  mockSession = { status: 'authenticated', userId: 'other-owner' };
  await updating;
  expect(notificationLocale).toBeUndefined();
});

it('saves explicit account bindings and preserves completed setup during refresh', async () => {
  mockCompleted = true;
  mockNative.status.mockResolvedValue({
    enabled: true,
    pending: 0,
    accounts: [{ id: 'account', accountEnding: '0789', issuer: 'QA' }]
  } as Awaited<ReturnType<typeof mockNative.status>>);
  await enableBankSms({
    expenseId: 'server-category',
    links: { account: { accountEnding: ' ١٢٣٤ ', issuer: ' QABANK ' } }
  });
  expect(setup).toMatchObject({
    accounts: [{ id: 'account', accountEnding: '1234', issuer: 'QABANK' }],
    preferences: { expenseId: 'server-category' }
  });
  await refreshEnabledBankSms();
  expect(setup).toMatchObject({
    refreshOnly: true,
    accounts: [{ id: 'account', accountEnding: '0789', issuer: 'QA' }]
  });
  expect((await readBankSmsSetup()).setupCompleted).toBe(true);
});

it('serializes explicit account settings behind an in-flight background refresh', async () => {
  let finishRefresh!: () => void;
  const refreshReply = new Promise<void>(resolve => { finishRefresh = resolve; });
  let started!: () => void;
  const refreshStarted = new Promise<void>(resolve => { started = resolve; });
  const nativeEnable = jest.spyOn(mockNative, 'enable')
    .mockImplementationOnce(async () => { started(); await refreshReply; });
  try {
    const refresh = refreshEnabledBankSms();
    await refreshStarted;
    const save = enableBankSms({ links: { account: { accountEnding: '1234' } } });
    expect(nativeEnable).toHaveBeenCalledTimes(1);
    finishRefresh();
    await Promise.all([refresh, save]);
    expect(nativeEnable).toHaveBeenCalledTimes(2);
    expect(setup).toMatchObject({
      refreshOnly: false,
      accounts: [{ id: 'account', accountEnding: '1234' }]
    });
  } finally {
    finishRefresh();
    nativeEnable.mockRestore();
  }
});

it('drops queued setup writes when the user turns capture off', async () => {
  let finishRefresh!: () => void;
  const refreshReply = new Promise<void>(resolve => { finishRefresh = resolve; });
  let started!: () => void;
  const refreshStarted = new Promise<void>(resolve => { started = resolve; });
  const nativeEnable = jest.spyOn(mockNative, 'enable')
    .mockImplementationOnce(async () => { started(); await refreshReply; });
  try {
    const refresh = refreshEnabledBankSms();
    await refreshStarted;
    const save = expect(enableBankSms()).rejects.toThrow('bank_sms_disabled');
    await disableBankSms();
    finishRefresh();
    await Promise.all([refresh, save]);
    expect(nativeEnable).toHaveBeenCalledTimes(1);
  } finally {
    finishRefresh();
    nativeEnable.mockRestore();
  }
});

it('retries a verified command only within its captured Clerk session and enrollment', async () => {
  mockNative.status.mockResolvedValue({ enabled: true, pending: 1, verificationEpoch: 'epoch' } as Awaited<ReturnType<typeof mockNative.status>>);
  jest.mocked(requestRecentAuthentication).mockResolvedValueOnce(null).mockResolvedValue('verified');
  await verifyPendingBankSms('retired');
  expect(requestRecentAuthentication).not.toHaveBeenCalled();
  await verifyPendingBankSms('epoch');
  expect(mockNative.retryVerified).not.toHaveBeenCalled();
  mockAssertActor.mockRejectedValueOnce(new Error('changed'));
  await expect(verifyPendingBankSms('epoch')).rejects.toThrow('changed');
  expect(mockNative.retryVerified).not.toHaveBeenCalled();
  await verifyPendingBankSms('epoch');
  expect(mockNative.retryVerified).toHaveBeenCalledTimes(1);
  expect(mockNative.retryVerified).toHaveBeenCalledWith('owner', 'session', 'epoch');
});


it('keeps the latest stored category preferences when the setup form saves only a link', async () => {
  for (const [id, financialType] of [['custom-expense', 'expense'], ['fee', 'expense'], ['ordinary', 'income'], ['custom-income', 'income'], ['salary-choice', 'income']]) {
    mockExtraCategories.push({id, financialType, status:'active', labelAr:id, labelEn:id});
  }
  const preferences = { expenseId:'server-custom-expense', feeId:'server-fee', incomeId:'server-custom-income', salaryId:'server-salary-choice' };
  mockNative.status.mockResolvedValue({enabled:true,pending:0,preferences} as Awaited<ReturnType<typeof mockNative.status>>);
  await enableBankSms({ links: {account: {issuer:'NEW'}} });
  expect(setup).toMatchObject({ preferences:{...preferences, merchants:{'qa shop':'server-category'}}, accounts:[{issuer:'NEW'}] });
});
