import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';
import { router } from 'expo-router';
import IosShortcutScreen from './IosShortcutScreen.ios';
import { resolveTheme } from '@/design-system/theme';
import { changeLocale, translate } from '@/localization/i18n';
import {
  completeBankSmsSetup,
  disableBankSms,
  enableBankSms,
  readBankSmsSetup,
  refreshEnabledBankSms
} from '@/services/platform/bank-sms-setup.ios';
import { scheduleBankSmsRefresh } from '@/services/platform/bank-sms-refresh.ios';
import { phoneNotificationService } from '@/services/platform/phone-notification-service';
import { usePreferenceStore } from '@/state/preferences';
import { renderWithProviders } from '@/test-utils/render';

let mockFocus: () => void;
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useFocusEffect: (callback: () => void) => {
    const React = jest.requireActual<typeof import('react')>('react');
    React.useEffect(() => {
      mockFocus = callback;
      callback();
    }, [callback]);
  }
}));

jest.mock('@/services/platform/bank-sms-setup.ios', () => ({
  completeBankSmsSetup: jest.fn(),
  disableBankSms: jest.fn(),
  enableBankSms: jest.fn(),
  refreshEnabledBankSms: jest.fn(),
  readBankSmsSetup: jest.fn()
}));
const eligible = {
  id: 'bank', name: 'QA Bank', kind: 'account', type: 'bank',
  currency: 'SAR', automaticRouting: true
};
const readStatus = jest.mocked(readBankSmsSetup);
const enable = jest.mocked(enableBankSms);
const disable = jest.mocked(disableBankSms);

beforeEach(() => {
  jest.mocked(completeBankSmsSetup).mockReset().mockResolvedValue(undefined);
  readStatus
    .mockReset()
    .mockResolvedValue({ enabled: false, pending: 0, setupCompleted: false });
  enable.mockReset().mockResolvedValue(undefined);
  disable.mockReset().mockResolvedValue(undefined);
  jest.replaceProperty(Platform, 'OS', 'ios');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue('27.2');
  jest
    .spyOn(phoneNotificationService, 'getPermission')
    .mockResolvedValue('not_requested');
  changeLocale('en');
  usePreferenceStore.setState({ theme: 'light' });
});
afterEach(() => {
  jest.restoreAllMocks();
  changeLocale('ar');
  usePreferenceStore.setState({ theme: 'system' });
});

it('requests notifications independently of recording and keeps the complete Shortcuts guide on the second screen', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  const done = jest
    .spyOn(router, 'replace')
    .mockImplementation(() => undefined);
  const allowAlerts = jest
    .spyOn(phoneNotificationService, 'requestPermission')
    .mockResolvedValue('granted');
  renderWithProviders(<IosShortcutScreen />);
  fireEvent.press(
    await screen.findByRole('button', { name: 'Enable notifications' })
  );
  await screen.findByRole('button', { name: 'Notifications are on.' });
  expect(enable).not.toHaveBeenCalled();
  expect(allowAlerts).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  readStatus.mockResolvedValue({
    enabled: true, accounts: [eligible],
    pending: 0,
    setupCompleted: false
  });
  fireEvent.press(screen.getByRole('switch', { name: /Record transactions/ }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()
  );
  fireEvent.press(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() =>
    expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({
      min: 1,
      max: 2,
      now: 2
    })
  );
  expect(screen.getByText('Choose Message.')).toBeOnTheScreen();
  const example = screen.getByRole('button', {
    name: 'Can’t find your bank?'
  });
  expect(example).toHaveAccessibilityState({ expanded: false });
  fireEvent.press(example);
  expect(screen.getByText(/match both/)).toBeOnTheScreen();
  fireEvent.press(example);
  expect(screen.queryByText(/match both/)).toBeNull();
  expect(screen.queryByText('Shortcut Input')).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: /Connect to Masarifi/ }));
  expect(screen.queryByText('Choose Message.')).toBeNull();
  expect(screen.getByText(/Tap SMS Text/)).toBeOnTheScreen();
  expect(screen.getByText('Shortcut Input')).toBeOnTheScreen();
  expect(screen.getByText('Content')).toBeOnTheScreen();
  fireEvent.press(
    screen.getByRole('button', { name: /Save and return to Masarifi/ })
  );
  expect(screen.getByText(/Confirm Before Run/)).toBeOnTheScreen();
  expect(
    screen.getByText(/Waiting for the first transaction/)
  ).toBeOnTheScreen();
  expect(
    screen.queryByText('A transaction from Shortcuts was saved.')
  ).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Open Shortcuts' }));
  expect(openURL).toHaveBeenCalledWith('shortcuts://');
  expect(completeBankSmsSetup).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({
    min: 1,
    max: 2,
    now: 1
  });
  fireEvent.press(screen.getByRole('button', { name: 'Next' }));
  await screen.findByRole('button', { name: 'Open Shortcuts' });
  readStatus.mockResolvedValueOnce({
    enabled: true, accounts: [eligible],
    setupCompleted: false,
    pending: 0,
    outcome: 'saved'
  });
  fireEvent.press(screen.getByRole('button', { name: 'Check status' }));
  await screen.findByText('A transaction from Shortcuts was saved.');
  expect(screen.queryByText('Choose Message.')).toBeNull();
  fireEvent.press(
    screen.getByRole('button', { name: 'Review setup instructions' })
  );
  expect(screen.getByText(/Confirm Before Run/)).toBeOnTheScreen();
  fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(done).toHaveBeenCalledWith('/(tabs)/home'));
  expect(completeBankSmsSetup).toHaveBeenCalledTimes(1);
});

it('identifies a partial account suffix before submitting settings', async () => {
  readStatus.mockResolvedValue({
    enabled: true,
    pending: 0,
    setupCompleted: false,
    accounts: [
      {
        id: 'bank',
        name: 'QA Bank',
        kind: 'account',
        type: 'bank',
        currency: 'SAR',
        automaticRouting: true
      }
    ]
  });
  renderWithProviders(<IosShortcutScreen />);
  fireEvent.press(
    await screen.findByRole('button', { name: /Account or card/ })
  );
  expect(screen.queryByTestId('app-sheet-modal')).toBeNull();
  const field = screen.getByLabelText(
    'Last four bank account digits (optional)'
  );
  fireEvent.changeText(field, '١٢٣');
  expect(
    screen.getByText(
      'Enter the last four account digits or leave this field empty.'
    )
  ).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  expect(enable).not.toHaveBeenCalled();
  expect(
    screen.queryByText(translate('tracking.bankSms.readyHint'))
  ).toBeNull();
  fireEvent.changeText(field, '١٢٣٤');
  expect(screen.getByText(translate('tracking.bankSms.readyHint'))).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
});

it('opens Settings after permanent denial without blocking capture setup', async () => {
  readStatus.mockResolvedValue({
    enabled: true, accounts: [eligible],
    pending: 0,
    setupCompleted: false
  });
  jest
    .mocked(phoneNotificationService.getPermission)
    .mockResolvedValue('permanently_denied');
  const openSettings = jest
    .spyOn(Linking, 'openSettings')
    .mockResolvedValue(undefined);
  renderWithProviders(<IosShortcutScreen />);
  fireEvent.press(
    await screen.findByRole('button', { name: 'Notification settings' })
  );
  await waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
});

it('starts from stage one for returning users and keeps consent reversible there', async () => {
  readStatus.mockResolvedValue({
    enabled: true, accounts: [eligible],
    pending: 0,
    setupCompleted: false,
    lastSaved: Date.UTC(2026, 10, 17),
    outcome: 'saved'
  });
  renderWithProviders(<IosShortcutScreen />);
  await waitFor(() =>
    expect(screen.getByRole('switch')).toHaveAccessibilityState({
      checked: true
    })
  );
  expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({
    now: 1,
    max: 2
  });
  expect(
    screen.queryByText('A transaction from Shortcuts was saved.')
  ).toBeNull();
  readStatus.mockResolvedValue({
    enabled: false,
    pending: 0,
    setupCompleted: false
  });
  fireEvent.press(screen.getByRole('switch'));
  await waitFor(() =>
    expect(screen.getByRole('switch')).toHaveAccessibilityState({
      checked: false
    })
  );
  expect(disable).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
});

it('retries a failed setup read without hiding the notification button or granting consent', async () => {
  readStatus
    .mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValue({ enabled: true, accounts: [eligible], pending: 0, setupCompleted: false });
  renderWithProviders(<IosShortcutScreen />);
  const retry = await screen.findByRole('button', { name: 'Try again' });
  expect(
    screen.getByRole('button', { name: 'Enable notifications' })
  ).toBeOnTheScreen();
  fireEvent.press(retry);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()
  );
  expect(
    screen.getByRole('button', { name: 'Enable notifications' })
  ).toBeOnTheScreen();
  expect(enable).not.toHaveBeenCalled();
});

it('keeps the older iOS Automation-tab instructions and Run Immediately option', async () => {
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue('18.0');
  readStatus.mockResolvedValue({
    enabled: true, accounts: [eligible],
    pending: 0,
    setupCompleted: false
  });
  renderWithProviders(<IosShortcutScreen />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()
  );
  fireEvent.press(screen.getByRole('button', { name: 'Next' }));
  await screen.findByText('In Shortcuts, open the Automation tab and tap +.');
  expect(
    screen.getByText('Choose Run Immediately, then tap Next.')
  ).toBeOnTheScreen();
  expect(screen.queryByText(/Confirm Before Run/)).toBeNull();
});

it.each([
  ['ar', 'light'],
  ['ar', 'dark'],
  ['en', 'light'],
  ['en', 'dark']
] as const)(
  'supports the %s notification button on the %s surface',
  async (locale, theme) => {
    changeLocale(locale);
    usePreferenceStore.setState({ theme });
    renderWithProviders(<IosShortcutScreen />);
    expect(screen.getByTestId('shortcut-setup')).toHaveStyle({
      backgroundColor: resolveTheme(theme).colors.surfaces.page
    });
    await screen.findByRole('progressbar', {
      name: locale === 'ar' ? 'الخطوة 1 من 2' : 'Step 1 of 2'
    });
    await screen.findByRole('button', {
      name: locale === 'ar' ? 'تفعيل الإشعارات' : 'Enable notifications'
    });
    expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({
      now: 1,
      max: 2
    });
    fireEvent.press(
      screen.getByRole('link', {
        name: locale === 'ar' ? 'كيف يعمل التتبّع؟' : 'How does tracking work?'
      })
    );
    fireEvent.press(
      await screen.findByRole('button', {
        name: locale === 'ar' ? 'فهمت' : 'Got it'
      })
    );
    expect(screen.queryByTestId('app-sheet-modal')).toBeNull();
  }
);

it('lists only eligible destinations, cancels without changing the draft and preserves routing defaults', async () => {
  const preferences = {
    expenseId: 'personal-expense',
    incomeId: 'personal-income',
    feeId: 'fee',
    salaryId: 'pay'
  };
  const bank = {
    id: 'bank',
    name: 'My bank',
    kind: 'account',
    type: 'bank',
    currency: 'SAR',
    automaticRouting: true
  };
  readStatus.mockResolvedValue({
    enabled: true,
    pending: 0,
    setupCompleted: false,
    preferences,
    accounts: [
      bank,
      {
        ...bank,
        id: 'card',
        name: 'My card',
        type: 'credit_card',
        lastFour: '8765'
      },
      {
        ...bank,
        id: 'cash',
        name: 'My cash',
        type: 'cash',
        automaticRouting: false
      }
    ]
  });
  renderWithProviders(<IosShortcutScreen />);
  const open = () =>
    fireEvent.press(screen.getByRole('button', { name: /^Account or card/ }));
  await screen.findByRole('button', { name: /^Account or card/ });
  open();
  expect(screen.queryByRole('button', { name: /My cash/ })).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(
    screen.queryByLabelText('Last four bank account digits (optional)')
  ).toBeNull();
  open();
  fireEvent.press(screen.getByRole('button', { name: 'My card, SAR' }));
  expect(screen.getByText(/8765/)).toBeOnTheScreen();
  expect(
    screen.getByRole('button', { name: /Cash account for withdrawals/ })
  ).toBeEnabled();
  fireEvent.changeText(
    screen.getByLabelText('Last four bank account digits (optional)'),
    '1234'
  );
  open();
  fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByDisplayValue('1234')).toBeOnTheScreen();
  for (const label of [
    'Expense category for unknown merchants',
    'Income category',
    'Fee category',
    'Salary category'
  ])
    expect(screen.queryByText(label)).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() =>
    expect(enable).toHaveBeenCalledWith({
      links: expect.objectContaining({
        card: expect.objectContaining({ accountEnding: '1234' })
      })
    })
  );
});

it('explains how to add an eligible destination when none can be selected', async () => {
  readStatus.mockResolvedValue({
    enabled: true,
    pending: 0,
    setupCompleted: false,
    accounts: []
  });
  renderWithProviders(<IosShortcutScreen />);
  await screen.findByText(
    translate('tracking.bankSms.noTrackingAccounts')
  );
  expect(screen.queryByRole('button', { name: /^Account or card/ })).toBeNull();
  const open = jest.spyOn(router, 'push').mockImplementation(() => undefined);
  fireEvent.press(screen.getByRole('button', { name: 'Open Accounts' }));
  expect(open).toHaveBeenCalledWith('/accounts');
  expect(enable).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  expect(screen.queryByText(translate('tracking.bankSms.readyHint'))).toBeNull();
  readStatus.mockResolvedValue({ enabled: true, accounts: [eligible], pending: 0, setupCompleted: false });
  act(() => mockFocus());
  await screen.findByText('QA Bank');
  expect(screen.getByText(translate('tracking.bankSms.matchHint'))).toBeOnTheScreen();
  expect(screen.getByText(translate('tracking.bankSms.addMatchingDigits'))).toBeOnTheScreen();
  expect(refreshEnabledBankSms).toHaveBeenCalled();
  expect(enable).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
});

it('retries a failed account refresh in Arabic without changing consent', async () => {
  changeLocale('ar');
  usePreferenceStore.setState({ theme: 'dark' });
  const status = { enabled: true, pending: 0, setupCompleted: true };
  readStatus.mockResolvedValue({
    ...status,
    accounts: [{ ...eligible, type: 'cash', automaticRouting: false }]
  });
  jest.mocked(refreshEnabledBankSms).mockRejectedValueOnce(new Error('offline'));
  renderWithProviders(<IosShortcutScreen />);
  const retry = { name: translate('tracking.bankSms.refreshAccounts') };
  fireEvent.press(await screen.findByRole('button', retry));
  await screen.findByText(translate('tracking.bankSms.setupFailed'));
  const next = { name: translate('tracking.bankSms.next') };
  expect(screen.getByRole('button', next)).toBeDisabled();
  readStatus.mockResolvedValue({ ...status, accounts: [eligible] });
  fireEvent.press(screen.getByRole('button', retry));
  await screen.findByText('QA Bank');
  expect(screen.getByRole('button', next)).toBeEnabled();
  expect(enable).not.toHaveBeenCalled();
  expect(disable).not.toHaveBeenCalled();
});

it('stays on setup if automatic routing is lost while saving', async () => {
  const status = { enabled: true, pending: 0, setupCompleted: false };
  readStatus.mockResolvedValue({ ...status, accounts: [eligible] });
  renderWithProviders(<IosShortcutScreen />);
  await screen.findByText('QA Bank');
  readStatus.mockResolvedValue({ ...status, accounts: [{ ...eligible, automaticRouting: false }] });
  fireEvent.press(screen.getByRole('button', { name: 'Next' }));
  await screen.findByText(translate('tracking.bankSms.needsAccount'));
  expect(screen.queryByRole('button', { name: 'Open Shortcuts' })).toBeNull();
  expect(completeBankSmsSetup).not.toHaveBeenCalled();
});

it.each([
  [{ pending: 1 }, 'tracking.bankSms.pending'],
  [{ verificationEpoch: 'verify' }, 'tracking.bankSms.verifyPending'],
  [{ outcome: 'duplicate' }, 'tracking.bankSms.duplicateStatus'],
  [{ outcome: 'skipped' }, 'tracking.bankSms.notSavedStatus']
] as const)(
  'keeps the guide available when a previous save is followed by %j',
  async (latest, key) => {
    readStatus.mockResolvedValue({
      enabled: true, accounts: [eligible],
      pending: 0,
      setupCompleted: true,
      lastSaved: Date.UTC(2026, 10, 17),
      lastTransactionId: 'older-save',
      ...latest
    });
    renderWithProviders(<IosShortcutScreen />);
    await screen.findByText(translate(key));
    fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('button', { name: 'Open Shortcuts' });
    expect(
      screen.queryByText(translate('tracking.bankSms.confirmed'))
    ).toBeNull();
    expect(screen.getByText(translate(key))).toBeOnTheScreen();
    expect(screen.queryByText(/Last saved/)).toBeNull();
    expect(screen.queryByText(translate('tracking.bankSms.reviewSaved'))).toBeNull();
    expect(
      screen.queryByText(translate('tracking.bankSms.checkedWaiting'))
    ).toBeNull();
    expect(completeBankSmsSetup).not.toHaveBeenCalled();
  }
);

it('keeps the selected instruction when opening Shortcuts and offers English labels without changing the app language', async () => {
  changeLocale('ar');
  readStatus.mockResolvedValue({
    enabled: true, accounts: [eligible],
    pending: 0,
    setupCompleted: false
  });
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  renderWithProviders(<IosShortcutScreen />);
  const next = () =>
    screen.getByRole('button', { name: translate('tracking.bankSms.next') });
  await waitFor(() => expect(next()).toBeEnabled());
  fireEvent.press(next());
  const connect = await screen.findByRole('button', {
    name: /اربط الرسالة بمصاريفي/
  });
  fireEvent.press(connect);
  expect(connect).toHaveAccessibilityState({ expanded: true });
  expect(screen.queryByText(/Process Bank SMS/)).toBeNull();
  const english = screen.getByRole('switch', {
    name: translate('tracking.bankSms.englishLabels')
  });
  fireEvent.press(english);
  expect(screen.getByText(/Process Bank SMS/)).toBeOnTheScreen();
  expect(screen.getByText('Shortcut Input')).toBeOnTheScreen();
  expect(screen.getByText('المحتوى')).toBeOnTheScreen();
  fireEvent.press(
    screen.getByRole('button', { name: translate('tracking.shortcut.open') })
  );
  expect(open).toHaveBeenCalledWith('shortcuts://');
  expect(connect).toHaveAccessibilityState({ expanded: true });
  expect(
    screen.getByText(translate('tracking.bankSms.actionInput'))
  ).toBeOnTheScreen();
  fireEvent.press(english);
  expect(screen.queryByText(/Process Bank SMS/)).toBeNull();
  expect(completeBankSmsSetup).not.toHaveBeenCalled();
});

it('shows a recovery route after an empty check without finishing setup or changing permissions', async () => {
  readStatus.mockResolvedValue({
    enabled: true, accounts: [eligible],
    pending: 0,
    setupCompleted: false
  });
  renderWithProviders(<IosShortcutScreen />);
  const next = () => screen.getByRole('button', { name: 'Next' });
  await waitFor(() => expect(next()).toBeEnabled());
  fireEvent.press(next());
  const check = await screen.findByRole('button', { name: 'Check status' });
  expect(screen.queryByText('Review message setup')).toBeNull();
  expect(screen.getByRole('button', { name: 'Return home' })).toBeOnTheScreen();
  fireEvent.press(check);
  await screen.findByText(translate('tracking.bankSms.checkedWaiting'));
  fireEvent.press(screen.getByRole('button', { name: 'Review message setup' }));
  expect(screen.getByText('Shortcut Input')).toBeOnTheScreen();
  expect(screen.getByText('Content')).toBeOnTheScreen();
  expect(completeBankSmsSetup).not.toHaveBeenCalled();
  expect(enable).toHaveBeenCalledTimes(1);
  expect(disable).not.toHaveBeenCalled();
  const lastSaved = Date.UTC(2026, 11, 12, 12, 45);
  readStatus.mockResolvedValueOnce({
    enabled: true, accounts: [eligible],
    pending: 0,
    setupCompleted: false,
    outcome: 'saved',
    lastSaved,
    lastTransactionId: 'qa-saved'
  });
  fireEvent.press(screen.getByRole('button', { name: 'Check status' }));
  await screen.findByText(/Last saved .*2026/);
  fireEvent.press(screen.getByRole('button', { name: translate('tracking.bankSms.reviewSaved') }));
  expect(router.push).toHaveBeenCalledWith('/transactions/qa-saved');
  expect(screen.queryByText('Review message setup')).toBeNull();
  expect(
    screen.queryByText(translate('tracking.bankSms.checkedWaiting'))
  ).toBeNull();
  expect(screen.getByRole('button', { name: 'Done' })).toBeOnTheScreen();
});

it('shows a newly published account after the initial empty read without a second tap', async () => {
  const status = { enabled: true, pending: 0, setupCompleted: false };
  readStatus.mockResolvedValue({ ...status, accounts: [] });
  renderWithProviders(<IosShortcutScreen />);
  await screen.findByText(translate('tracking.bankSms.needsAccount'));
  const cancel = scheduleBankSmsRefresh(async () => {
    readStatus.mockResolvedValue({ ...status, accounts: [eligible] });
  });
  try {
    await screen.findByText('QA Bank');
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    expect(enable).not.toHaveBeenCalled();
  } finally {
    cancel();
  }
});
