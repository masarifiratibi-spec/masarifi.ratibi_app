import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ActionSheetIOS, AppState, Keyboard, Linking, Platform } from 'react-native';
import { router } from 'expo-router';
import IosShortcutScreen from './IosShortcutScreen.ios';
import { resolveTheme } from '@/design-system/theme';
import { changeLocale, translate } from '@/localization/i18n';
import {
  copyBankSmsWord,
  explainBankSms,
  setBankSmsTest,
  forgetBankSmsWord,
  resolveBankSmsItem,
  updateBankSmsItem,
  completeBankSmsSetup,
  disableBankSms,
  enableBankSms,
  readBankSmsSetup,
  refreshEnabledBankSms,
  subscribeBankSmsOutcome,
  subscribeBankSmsVerification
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
  copyBankSmsWord: jest.fn(),
  updateBankSmsItem: jest.fn(),
  resolveBankSmsItem: jest.fn(),
  forgetBankSmsWord: jest.fn(),
  explainBankSms: jest.fn(),
  setBankSmsTest: jest.fn(),
  completeBankSmsSetup: jest.fn(),
  disableBankSms: jest.fn(),
  enableBankSms: jest.fn(),
  refreshEnabledBankSms: jest.fn(),
  subscribeBankSmsOutcome: jest.fn(),
  subscribeBankSmsVerification: jest.fn(),
  readBankSmsSetup: jest.fn()
}));
const eligible = {
  id: 'bank', name: 'QA Bank', kind: 'account', type: 'bank',
  currency: 'SAR', automaticRouting: true
};
const readStatus = jest.mocked(readBankSmsSetup);
const enable = jest.mocked(enableBankSms);
const disable = jest.mocked(disableBankSms);

it('selects the purchase account by name once without entering card digits', async () => {
  readStatus.mockResolvedValue({
    enabled: true, pending: 0, setupCompleted: false,
    accounts: [eligible, { ...eligible, id: 'second', name: 'Second bank' }]
  });
  const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions')
    .mockImplementationOnce((options, select) => {
      expect(options.options.slice(0, 2)).toEqual(['QA Bank', 'Second bank']);
      select(1);
    });
  renderWithProviders(<IosShortcutScreen />);
  const field = await screen.findByRole('button', { name: /Default purchase account/ });
  // Two accounts in one currency: a purchase would have no destination yet.
  expect(screen.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
  expect(screen.getByText(/Choose the account for SAR purchases/)).toBeOnTheScreen();
  expect(screen.getByText(translate('tracking.bankSms.choosePurchaseAccount'))).toBeOnTheScreen();
  fireEvent.press(field);
  expect(screen.queryByText(/Choose the account for SAR purchases/)).toBeNull();
  expect(screen.getByRole('button', { name: /Default purchase account.*Second bank/ })).toBeOnTheScreen();
  fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));
  await waitFor(() => expect(enable).toHaveBeenCalledWith(expect.objectContaining({
    purchaseAccounts: { SAR: 'second' }
  })));
  sheet.mockRestore();
});

it.each([
  ['the app default account', { defaultAccountId: 'second' }, true],
  ['a purchase account that is no longer tracked', { purchaseAccounts: { SAR: 'gone' } }, false]
])('accepts %s only when it can receive purchases', async (_, preferences, ready) => {
  readStatus.mockResolvedValue({
    enabled: true, pending: 0, setupCompleted: false, preferences,
    accounts: [eligible, { ...eligible, id: 'second', name: 'Second bank' }]
  });
  renderWithProviders(<IosShortcutScreen />);
  await screen.findByRole('button', { name: /Default purchase account/ });
  const next = screen.getByRole('button', { name: 'Save and continue' });
  if (ready) expect(next).toBeEnabled();
  else expect(next).toBeDisabled();
});

it('copies the currency word of each tracked account and accepts two spellings as two rules', async () => {
  jest.mocked(copyBankSmsWord).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('unavailable'));
  readStatus.mockResolvedValue({
    enabled: true, pending: 0, setupCompleted: false,
    accounts: [eligible, { ...eligible, id: 'uae', currency: 'AED' }, { ...eligible, id: 'kwd', currency: 'KWD' }]
  });
  renderWithProviders(<IosShortcutScreen />);
  const next = await screen.findByRole('button', { name: 'Save and continue' });
  await waitFor(() => expect(next).toBeEnabled());
  fireEvent.press(next);
  await screen.findByText(translate('tracking.bankSms.currencyWords'));
  for (const word of ['SAR', 'ر.س', 'ريال', 'SR', 'AED', 'د.إ', 'درهم', 'KWD'])
    expect(screen.getByRole('button', { name: `Copy ${word}` })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Copy EGP' })).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Copy ر.س' }));
  expect(copyBankSmsWord).toHaveBeenCalledWith('ر.س');
  await screen.findByText('Copied');
  fireEvent.press(screen.getByRole('button', { name: 'Copy SR' }));
  await screen.findByText(translate('tracking.bankSms.copyFailed'));

  fireEvent.changeText(screen.getByLabelText('Message Contains'), 'SAR');
  fireEvent.press(screen.getByRole('button', { name: 'Add another bank or phrase' }));
  const second = () => screen.getAllByLabelText('Message Contains')[1];
  fireEvent.changeText(second(), 'ريال');
  expect(screen.queryByText(/both run/)).toBeNull();
  for (const phrase of ['SAR', 'شراء SAR', 'POS']) {
    fireEvent.changeText(second(), phrase);
    expect(screen.getByText(/both run/)).toBeOnTheScreen();
  }
});

it('separates pending retries from unresolved items without replaying any input', async () => {
  readStatus.mockResolvedValue({ enabled:true, accounts:[eligible], pending:1, setupCompleted:true,
    localItems:[{id:'one',created:12345678,reason:'queued',pending:true},
      {id:'two',created:12345679,reason:'amount',pending:false}] });
  renderWithProviders(<IosShortcutScreen />);
  await screen.findByText('Unclear amount');
  fireEvent.press(screen.getByRole('button',{name:translate('designSystem.action.retry')}));
  await waitFor(() => expect(updateBankSmsItem).toHaveBeenCalledWith('one',false));
  await waitFor(() => expect(screen.getByRole('button',{name:'Reviewed, dismiss notice'})).toBeEnabled());
  fireEvent.press(screen.getByRole('button',{name:'Reviewed, dismiss notice'}));
  await waitFor(() => expect(updateBankSmsItem).toHaveBeenCalledWith('two',true));
});

it('asks what a held payment was and remembers only the bank phrase', async () => {
  const held = { id:'ask', created:12345678, reason:'uncertain', pending:false, amountMinor:4550, currency:'SAR', phrase:'تم خصم' };
  readStatus.mockResolvedValue({ enabled:true, accounts:[eligible], pending:0, setupCompleted:true,
    localItems:[held, {id:'known',created:12345679,reason:'counterparty',pending:false}],
    learned:[{phrase:'pos transaction',meaning:'withdrawal'}] });
  renderWithProviders(<IosShortcutScreen />);
  await screen.findByText(/45\.50/);
  expect(screen.getByText(/will remember “تم خصم”/)).toBeOnTheScreen();
  expect(screen.getAllByRole('button', { name: 'Expense' })).toHaveLength(1);
  // A known transfer keeps the manual flow and is never guessed from a tap.
  expect(screen.getAllByRole('button', { name: 'Add manually after checking the ledger' })).toHaveLength(1);

  let finish!: () => void;
  jest.mocked(resolveBankSmsItem).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  fireEvent.press(screen.getByRole('button', { name: 'Expense' }));
  fireEvent.press(screen.getByRole('button', { name: 'Expense' }));
  fireEvent.press(screen.getByRole('button', { name: 'Cash withdrawal' }));
  expect(resolveBankSmsItem).toHaveBeenCalledTimes(1);
  expect(resolveBankSmsItem).toHaveBeenCalledWith('ask', 'expense');
  finish();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cash withdrawal' })).toBeEnabled());
  jest.mocked(resolveBankSmsItem).mockRejectedValueOnce(new Error('no account'));
  fireEvent.press(screen.getByRole('button', { name: 'Cash withdrawal' }));
  await screen.findByText(translate('tracking.local.choiceFailed'));
  fireEvent.press(screen.getByRole('button', { name: 'Ignore messages like this' }));
  await waitFor(() => expect(resolveBankSmsItem).toHaveBeenLastCalledWith('ask', 'ignore'));

  fireEvent.press(screen.getByRole('button', { name: 'Transfer between my accounts' }));
  expect(router.push).toHaveBeenCalledWith('/(tabs)/add');
  expect(resolveBankSmsItem).toHaveBeenCalledTimes(3);
  fireEvent.press(screen.getByRole('button', { name: 'Remove “pos transaction”' }));
  await waitFor(() => expect(forgetBankSmsWord).toHaveBeenCalledWith('pos transaction'));
});

it('hides held amounts with balances and offers no learning without a safe phrase', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  try {
    readStatus.mockResolvedValue({ enabled:true, accounts:[eligible], pending:0, setupCompleted:true,
      localItems:[{ id:'ask', created:12345678, reason:'uncertain', pending:false, amountMinor:4550, currency:'SAR' }] });
    renderWithProviders(<IosShortcutScreen />);
    await screen.findByRole('button', { name: 'Expense' });
    expect(screen.queryByText(/45\.50/)).toBeNull();
    expect(screen.queryByText(/will remember/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ignore messages like this' })).toBeNull();
  } finally {
    usePreferenceStore.setState({ hideBalances: false });
  }
});

it('reads a pasted message on the device and offers its currency word', async () => {
  readStatus.mockResolvedValue({ enabled:true, accounts:[eligible], pending:0, setupCompleted:false,
    categories:[{ id:'other', name:'Other', kind:'expense' }] });
  jest.mocked(explainBankSms).mockResolvedValueOnce({ outcome:'saved', kind:'expense', amountMinor:4550, currency:'SAR',
    accountId:'bank', categoryId:'other', currencyWord:'ر.س' })
    .mockResolvedValueOnce({ outcome:'skipped', why:'excluded' }).mockRejectedValueOnce(new Error('unavailable'));
  renderWithProviders(<IosShortcutScreen />);
  const next = await screen.findByRole('button', { name: 'Save and continue' });
  await waitFor(() => expect(next).toBeEnabled());
  fireEvent.press(next);
  const input = await screen.findByLabelText('Paste a purchase message');
  const check = screen.getByRole('button', { name: 'See the result' });
  expect(check).toBeDisabled();
  fireEvent.changeText(input, 'شراء 45.50 ر.س لدى QA SHOP');
  fireEvent.press(check);
  await screen.findByText(/Saved as an expense/);
  expect(explainBankSms).toHaveBeenCalledWith('شراء 45.50 ر.س لدى QA SHOP');
  expect(screen.getByText('QA Bank · Other')).toBeOnTheScreen();
  expect(screen.getAllByRole('button', { name: 'Copy ر.س' })).toHaveLength(2);
  // Editing removes the previous answer instead of leaving it beside other text.
  fireEvent.changeText(input, 'code');
  expect(screen.queryByText(/Saved as an expense/)).toBeNull();
  fireEvent.press(check);
  await screen.findByText(translate('tracking.explain.excluded'));
  fireEvent.press(check);
  await screen.findByText(translate('tracking.explain.failed'));
});

it('tests receiving for one message and shows the native result without claiming a save', async () => {
  const base = { enabled:true, accounts:[eligible], pending:0, setupCompleted:false };
  readStatus.mockResolvedValue(base);
  renderWithProviders(<IosShortcutScreen />);
  const next = await screen.findByRole('button', { name: 'Save and continue' });
  await waitFor(() => expect(next).toBeEnabled());
  fireEvent.press(next);
  await openGuide();
  const toggle = () => screen.getByRole('switch', { name: 'Test receiving' });
  readStatus.mockResolvedValue({ ...base, test: { until: Date.now() + 600_000 } });
  fireEvent(toggle(), 'valueChange', true);
  await screen.findByText('Waiting for the first message from Shortcuts.');
  expect(setBankSmsTest).toHaveBeenCalledWith(true);
  // Time runs out: the switch follows the native state without another tap.
  readStatus.mockResolvedValue({ ...base, test: { received: 1, outcome: 'held', detail: { outcome: 'held', why: 'uncertain', amountMinor: 4550, currency: 'SAR' } } });
  const previousState = AppState.currentState;
  AppState.currentState = 'active';
  try { act(() => { jest.mocked(subscribeBankSmsOutcome).mock.lastCall?.[0](); }); }
  finally { AppState.currentState = previousState; }
  await screen.findByText('It arrived');
  expect(toggle().props.value ?? toggle().props.accessibilityState?.checked).toBe(false);
  expect(screen.getByText(/Waits for your review · 45\.50/)).toBeOnTheScreen();
  expect(screen.getByText(translate('tracking.test.notSaved'))).toBeOnTheScreen();
  expect(completeBankSmsSetup).not.toHaveBeenCalled();
});

async function openGuide() {
  fireEvent.press(await screen.findByRole('button', { name: translate('tracking.bankSms.toAutomation') }));
}

beforeEach(() => {
  jest.mocked(refreshEnabledBankSms).mockReset().mockResolvedValue(undefined);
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

it('requests notifications independently of recording and separates bank keywords from the Shortcuts guide', async () => {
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
  const start = screen.getByRole('button', { name: 'Enable recording' });
  expect(start).toBeEnabled();
  readStatus.mockResolvedValue({
    enabled: true, accounts: [eligible],
    pending: 0,
    setupCompleted: false
  });
  fireEvent.press(start);
  expect(enable).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save and continue' })).toBeEnabled()
  );
  fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));
  await waitFor(() =>
    expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({
      min: 1,
      max: 3,
      now: 2
    })
  );
  expect(screen.queryByText('Choose Message.')).toBeNull();
  expect(screen.getByText(/match both/)).toBeOnTheScreen();
  fireEvent.press(screen.getByRole('button', { name: 'SAR' }));
  expect(screen.getByText(/including non-bank texts/)).toBeOnTheScreen();
  fireEvent.changeText(screen.getByLabelText('Sender'), 'alinma');
  fireEvent.press(screen.getByRole('button', { name: 'Add another bank or phrase' }));
  fireEvent.changeText(screen.getAllByLabelText('Message Contains')[1], 'POS');
  expect(screen.getByText(/both run/)).toBeOnTheScreen();
  fireEvent.changeText(screen.getAllByLabelText('Sender')[1], 'Other Bank');
  expect(screen.queryByText(/both run/)).toBeNull();
  await openGuide();
  expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({ min: 1, max: 3, now: 3 });
  expect(screen.getByText('Choose Message.')).toBeOnTheScreen();
  expect(screen.getByText(/Other Bank/)).toBeOnTheScreen();
  expect(screen.queryByText('Shortcut Input')).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Next instruction' }));
  expect(screen.getByRole('button', { name: /Connect to Masarifi/ }))
    .toHaveAccessibilityState({ expanded: true });
  expect(screen.queryByText('Choose Message.')).toBeNull();
  expect(screen.getByText(/Tap SMS Text/)).toBeOnTheScreen();
  expect(screen.getByText('Select Variable (if shown)')).toBeOnTheScreen();
  expect(screen.getByText(/Process Bank SMS with Masarifi/)).toBeOnTheScreen();
  expect(screen.queryByText('Shortcut Input')).toBeNull();
  expect(screen.getByText('Message')).toBeOnTheScreen();
  expect(screen.getByText('Content')).toBeOnTheScreen();
  fireEvent.press(screen.getByRole('button', { name: 'Next instruction' }));
  expect(screen.queryByRole('button', { name: 'Next instruction' })).toBeNull();
  expect(screen.getByText(/Confirm Before Run/)).toBeOnTheScreen();
  expect(screen.getByText(/Allow Running When Locked/)).toBeOnTheScreen();
  expect(
    screen.getByText(/Waiting for a new transaction/)
  ).toBeOnTheScreen();
  expect(
    screen.queryByText('Transaction recorded')
  ).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Open Shortcuts' }));
  expect(openURL).toHaveBeenCalledWith('shortcuts://');
  expect(completeBankSmsSetup).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByDisplayValue('alinma')).toBeOnTheScreen();
  fireEvent.press(screen.getAllByRole('button', { name: 'Remove rule' })[1]);
  expect(screen.queryByDisplayValue('Other Bank')).toBeNull();
  expect(screen.getByDisplayValue('alinma')).toBeOnTheScreen();
  fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({
    min: 1,
    max: 3,
    now: 1
  });
  fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));
  await openGuide();
  await screen.findByRole('button', { name: 'Open Shortcuts' });
  readStatus.mockResolvedValueOnce({
    enabled: true, accounts: [eligible],
    setupCompleted: false,
    pending: 0,
    outcome: 'saved'
  });
  fireEvent.press(screen.getByRole('button', { name: 'Check status' }));
  await screen.findByText('Transaction recorded');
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
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  fireEvent.changeText(field, '١٢٣');
  expect(dismiss).not.toHaveBeenCalled();
  expect(
    screen.getByText(
      'Enter the last four account digits or leave this field empty.'
    )
  ).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
  expect(enable).not.toHaveBeenCalled();
  expect(
    screen.queryByText(translate('tracking.bankSms.readyHint'))
  ).toBeNull();
  fireEvent.changeText(field, '١٢٣٤');
  expect(dismiss).toHaveBeenCalledTimes(1);
  expect(screen.getByText(translate('tracking.bankSms.readyHint'))).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Save and continue' })).toBeEnabled();
});

it('returns from card setup with fresh card digits and preserves the account draft', async () => {
  const open = jest.spyOn(router, 'push').mockImplementation(() => undefined);
  const status = { enabled: true, pending: 0, setupCompleted: false };
  readStatus.mockResolvedValue({ ...status, accounts: [eligible] });
  renderWithProviders(<IosShortcutScreen />);
  fireEvent.press(await screen.findByRole('button', { name: 'Account or card, QA Bank, SAR' }));
  fireEvent.changeText(screen.getByLabelText('Last four bank account digits (optional)'), '2727');
  fireEvent.press(screen.getByRole('button', { name: 'Add card digits in Accounts' }));
  expect(open).toHaveBeenCalledWith('/accounts');
  readStatus.mockResolvedValue({ ...status, accounts: [{ ...eligible, lastFour: '4242' }] });
  act(() => mockFocus());
  await screen.findByText(/4242/);
  expect(screen.getByDisplayValue('2727')).toBeOnTheScreen();
  expect(screen.queryByText('Add card digits in Accounts')).toBeNull();
  expect(enable).not.toHaveBeenCalled();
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
  expect(screen.getByRole('button', { name: 'Save and continue' })).toBeEnabled();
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
    max: 3
  });
  expect(
    screen.queryByText('Transaction recorded')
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
  expect(screen.getByRole('button', { name: 'Enable recording' })).toBeEnabled();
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
    expect(screen.getByRole('button', { name: 'Save and continue' })).toBeEnabled()
  );
  expect(
    screen.getByRole('button', { name: 'Enable notifications' })
  ).toBeOnTheScreen();
  expect(enable).not.toHaveBeenCalled();
});

it('keeps the older iOS Automation-tab instructions and Run Immediately option', async () => {
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue('18.0');
  readStatus.mockResolvedValue({
    enabled: true, accounts: [
      { ...eligible, currency: 'EGP' },
      { ...eligible, id: 'other', currency: 'EGP' },
      { ...eligible, id: 'cash', type: 'cash', automaticRouting: false }
    ],
    preferences: { purchaseAccounts: { EGP: 'bank' } },
    pending: 0,
    setupCompleted: false
  });
  renderWithProviders(<IosShortcutScreen />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save and continue' })).toBeEnabled()
  );
  fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));
  await screen.findByText('تم خصم');
  expect(screen.queryByText('شراء SAR')).toBeNull();
  await openGuide();
  await screen.findByText('In Shortcuts, open the Automation tab and tap +.');
  expect(
    screen.getByText('Choose Run Immediately, then tap Next.')
  ).toBeOnTheScreen();
  expect(screen.queryByText(/Confirm Before Run/)).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Next instruction' }));
  expect(screen.getByText('Shortcut Input')).toBeOnTheScreen();
  expect(screen.queryByText('Message')).toBeNull();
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
      name: locale === 'ar' ? 'الخطوة 1 من 3' : 'Step 1 of 3'
    });
    await screen.findByRole('button', {
      name: locale === 'ar' ? 'تفعيل الإشعارات' : 'Enable notifications'
    });
    expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({
      now: 1,
      max: 3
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
    salaryId: 'pay',
    purchaseAccounts: { SAR: 'bank' }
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
  fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));
  await waitFor(() =>
    expect(enable).toHaveBeenCalledWith({
      links: expect.objectContaining({
        card: expect.objectContaining({ accountEnding: '1234' })
      })
    })
  );
});

it('recovers a stale account list once on entry without changing consent', async () => {
  const status = { enabled: true, pending: 0, setupCompleted: false };
  readStatus.mockResolvedValue({ ...status, accounts: [] });
  jest.mocked(refreshEnabledBankSms).mockImplementationOnce(async () => {
    readStatus.mockResolvedValue({ ...status, accounts: [eligible] });
  });
  renderWithProviders(<IosShortcutScreen />);
  await screen.findByText('QA Bank');
  expect(refreshEnabledBankSms).toHaveBeenCalledTimes(1);
  expect(enable).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save and continue' })).toBeEnabled();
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
  expect(screen.queryByRole('button', { name: 'Save and continue' })).toBeNull();
  expect(screen.queryByText(translate('tracking.bankSms.readyHint'))).toBeNull();
  readStatus.mockResolvedValue({ enabled: true, accounts: [eligible], pending: 0, setupCompleted: false });
  act(() => mockFocus());
  await screen.findByText('QA Bank');
  expect(screen.getByText(translate('tracking.bankSms.readyHint'))).toBeOnTheScreen();
  expect(screen.getByText(translate('tracking.bankSms.addMatchingDigits'))).toBeOnTheScreen();
  expect(refreshEnabledBankSms).toHaveBeenCalledTimes(2);
  expect(enable).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save and continue' })).toBeEnabled();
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
  await screen.findByText(translate('tracking.bankSms.setupFailed'));
  expect(screen.getByText(translate('tracking.bankSms.cashOnly'))).toBeOnTheScreen();
  const next = { name: translate('tracking.bankSms.next') };
  expect(screen.queryByRole('button', next)).toBeNull();
  expect(screen.getByRole('button', { name: translate('tracking.bankSms.manageAccounts') })).toBeEnabled();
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
  fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));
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
    fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));
    await openGuide();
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
  await openGuide();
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
  expect(screen.getByText('Message')).toBeOnTheScreen();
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
  const next = () => screen.getByRole('button', { name: 'Save and continue' });
  await waitFor(() => expect(next()).toBeEnabled());
  fireEvent.press(next());
  await openGuide();
  const check = await screen.findByRole('button', { name: 'Check status' });
  expect(screen.queryByText('Review message setup')).toBeNull();
  expect(screen.getByRole('button', { name: 'Return home' })).toBeOnTheScreen();
  fireEvent.press(check);
  await screen.findByText(translate('tracking.bankSms.checkedWaiting'));
  fireEvent.press(screen.getByRole('button', { name: 'Review message setup' }));
  expect(screen.getByText('Message')).toBeOnTheScreen();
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

it('replaces a live receipt on replay and removes status listeners on exit', async () => {
  const removeOutcome = jest.fn();
  const removeVerification = jest.fn();
  let changed!: () => void;
  jest.mocked(subscribeBankSmsOutcome).mockImplementationOnce((listener) => {
    changed = listener;
    return { remove: removeOutcome };
  });
  jest.mocked(subscribeBankSmsVerification).mockReturnValueOnce({ remove: removeVerification });
  const status = {
    enabled: true, accounts: [eligible], pending: 0, setupCompleted: true,
    lastSaved: Date.UTC(2026, 10, 17), lastTransactionId: 'qa-saved',
    savedTitle: 'Payment · 3.10 SAR', savedBody: 'Shopping\nQA27'
  };
  readStatus.mockResolvedValue({ ...status, outcome: 'saved' });
  const view = renderWithProviders(<IosShortcutScreen />);
  await screen.findByText(translate('tracking.bankSms.reviewSaved'));
  expect(screen.getByText('Payment · 3.10 SAR')).toBeOnTheScreen();
  expect(screen.getByText(/Shopping/)).toBeOnTheScreen();
  readStatus.mockResolvedValue({ ...status, outcome: 'duplicate' });
  const previousState = AppState.currentState;
  try {
    AppState.currentState = 'background';
    act(() => changed());
    expect(readStatus).toHaveBeenCalledTimes(1);
    AppState.currentState = 'active';
    act(() => changed());
  } finally {
    AppState.currentState = previousState;
  }
  await screen.findByText(translate('tracking.bankSms.duplicateStatus'));
  expect(screen.queryByText(translate('tracking.bankSms.reviewSaved'))).toBeNull();
  expect(enable).not.toHaveBeenCalled();
  expect(screen.queryByText('Payment · 3.10 SAR')).toBeNull();
  view.unmount();
  expect(removeOutcome).toHaveBeenCalledTimes(1);
  expect(removeVerification).toHaveBeenCalledTimes(1);
});

it('keeps setup resumable when returning home before a capture', async () => {
  const home = jest.spyOn(router, 'replace').mockImplementation(() => undefined);
  readStatus.mockResolvedValue({
    enabled: true, accounts: [eligible], pending: 0, setupCompleted: false
  });
  renderWithProviders(<IosShortcutScreen />);
  await screen.findByText('QA Bank');
  fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));
  await openGuide();
  fireEvent.press(await screen.findByRole('button', { name: 'Return home' }));
  expect(home).toHaveBeenCalledWith('/(tabs)/home');
  expect(completeBankSmsSetup).not.toHaveBeenCalled();
});

it('does not present a previous receipt as proof of a newly enabled link', async () => {
  readStatus.mockResolvedValue({
    enabled: true, accounts: [eligible], pending: 0, setupCompleted: true,
    outcome: 'enabled', lastSaved: Date.UTC(2026, 10, 17), lastTransactionId: 'previous'
  });
  renderWithProviders(<IosShortcutScreen />);
  await screen.findByText('QA Bank');
  fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));
  await openGuide();
  await screen.findByRole('button', { name: 'Open Shortcuts' });
  expect(screen.getByText(translate('tracking.bankSms.waiting'))).toBeOnTheScreen();
  expect(screen.queryByText(translate('tracking.bankSms.reviewSaved'))).toBeNull();
  expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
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
    expect(screen.getByRole('button', { name: 'Save and continue' })).toBeEnabled();
    expect(enable).not.toHaveBeenCalled();
  } finally {
    cancel();
  }
});
