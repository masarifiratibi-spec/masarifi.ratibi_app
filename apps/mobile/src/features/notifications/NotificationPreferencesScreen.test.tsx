import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createNotificationPreferences } from '@/domain/notifications';
import { renderWithProviders } from '@/test-utils/render';
import { changeLocale, translate } from '@/localization/i18n';
import { useAppShellStore } from '@/state/app-shell';

import { NotificationPreferencesScreen } from './NotificationPreferencesScreen';
import { NotificationOtherPreferencesScreen } from './NotificationOtherPreferencesScreen';
import { PREFERENCE_SAVE_DELAY_MS } from './use-notification-preference-editor';

const mockPreferences = jest.fn();
const mockSave = {
  mutateAsync: jest.fn(),
  mutate: jest.fn(),
  isPending: false
};
const mockRequest = { mutate: jest.fn(), isPending: false };
const mockOpenSettings = { mutate: jest.fn(), isPending: false };
const mockDeviceRefetch = jest.fn();
let mockDevice: string | undefined = 'registered';

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    navigate: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true)
  }
}));

jest.mock('./notification-preferences-queries', () => ({
  useNotificationPreferences: () => mockPreferences(),
  useSaveNotificationPreferences: () => mockSave,
  useRequestNotificationPermission: () => mockRequest,
  useOpenNotificationSettings: () => mockOpenSettings,
  useDeviceNotificationStatus: () => ({
    data: mockDevice,
    isFetching: false,
    refetch: mockDeviceRefetch
  })
}));

const preferences = {
  ...createNotificationPreferences(1),
  version: 7,
  phoneEnabled: true,
  groupEnabled: {
    budget: true,
    installments: true,
    card_due: false,
    weekly_summary: true
  },
  emailCopyEnabled: false
};

function loaded(data = preferences, refetch = jest.fn()) {
  mockPreferences.mockReturnValue({
    data,
    isLoading: false,
    isPending: false,
    isError: false,
    refetch
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockDevice = 'registered';
  changeLocale('en');
  loaded();
  mockSave.mutateAsync.mockResolvedValue({
    value: preferences,
    affectedScopes: []
  });
});

afterEach(() => {
  jest.useRealTimers();
});

it.each(['ar', 'en'] as const)('opens the inbox without changing preferences in %s', locale => {
  changeLocale(locale);
  renderWithProviders(<NotificationPreferencesScreen />);
  fireEvent.press(screen.getByRole('button', {
    name: translate('notifications.preferences.openCenter')
  }));
  expect(router.navigate).toHaveBeenCalledWith('/notifications');
  expect(mockSave.mutateAsync).not.toHaveBeenCalled();
  expect(mockRequest.mutate).not.toHaveBeenCalled();
});

const switchState = (label: string) =>
  screen.getByRole('switch', { name: new RegExp(`^${label}`) }).props
    .accessibilityState.checked;

async function waitForSave() {
  await act(async () => {
    jest.advanceTimersByTime(PREFERENCE_SAVE_DELAY_MS);
  });
}

it('drains later switches after leaving during an in-flight save', async () => {
  let finish!: (result: {
    value: typeof preferences;
    affectedScopes: string[];
  }) => void;
  mockSave.mutateAsync.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = renderWithProviders(<NotificationPreferencesScreen />);
  fireEvent.press(screen.getByRole('switch', { name: /^Budget alerts/ }));
  await waitForSave();
  fireEvent.press(screen.getByRole('switch', { name: /^Weekly summary/ }));
  view.unmount();
  await act(async () => {
    finish({
      value: {
        ...preferences,
        version: 8,
        groupEnabled: { ...preferences.groupEnabled, budget: false }
      },
      affectedScopes: []
    });
  });
  await waitForSave();
  expect(mockSave.mutateAsync).toHaveBeenCalledTimes(2);
  expect(mockSave.mutateAsync).toHaveBeenLastCalledWith(
    expect.objectContaining({
      expectedVersion: 8,
      input: expect.objectContaining({
        groupEnabled: expect.objectContaining({
          budget: false,
          weekly_summary: false
        })
      })
    })
  );
});

it('discards queued edits when the account changes before the delay ends', async () => {
  const originalSession = useAppShellStore.getState().session;
  useAppShellStore.setState({
    session: { status: 'authenticated', userId: 'owner-a' } as never
  });
  try {
    const view = renderWithProviders(<NotificationPreferencesScreen />);
    fireEvent.press(screen.getByRole('switch', { name: /^Budget alerts/ }));
    useAppShellStore.setState({
      session: { status: 'authenticated', userId: 'owner-b' } as never
    });
    view.unmount();
    await waitForSave();
    expect(mockSave.mutateAsync).not.toHaveBeenCalled();
  } finally {
    useAppShellStore.setState({ session: originalSession });
  }
});

it('shows the four choices, the email copy and the rows to quiet hours and other notifications', () => {
  renderWithProviders(<NotificationPreferencesScreen />);

  expect(screen.getByText('What reaches you?')).toBeTruthy();
  expect(switchState('Budget alerts')).toBe(true);
  expect(switchState('Installment reminders')).toBe(true);
  expect(switchState('Card payment due')).toBe(false);
  expect(switchState('Weekly summary')).toBe(true);
  expect(switchState('Email copy')).toBe(false);
  expect(screen.queryByText('Soon')).toBeNull();
  expect(
    screen.getByRole('switch', { name: /^Installment reminders,/ })
  ).toBeTruthy();
  expect(screen.getByText('By email')).toBeTruthy();
  expect(screen.getByText('Timing and other types')).toBeTruthy();
  expect(screen.queryByText('Save notification preferences')).toBeNull();

  fireEvent.press(
    screen.getByLabelText('Quiet hours, Off · every alert arrives right away')
  );
  expect(router.push).toHaveBeenCalledWith('/notifications/quiet-hours');
  fireEvent.press(screen.getByLabelText(/^Other notifications/));
  expect(router.push).toHaveBeenCalledWith('/notifications/other');
});

it('saves quick switch changes together without waiting for a save button', async () => {
  renderWithProviders(<NotificationPreferencesScreen />);

  fireEvent.press(screen.getByRole('switch', { name: /^Card payment due/ }));
  fireEvent.press(screen.getByRole('switch', { name: /^Email copy/ }));
  expect(switchState('Card payment due')).toBe(true);
  expect(mockSave.mutateAsync).not.toHaveBeenCalled();

  await waitForSave();

  expect(mockSave.mutateAsync).toHaveBeenCalledTimes(1);
  expect(mockSave.mutateAsync).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedVersion: 7,
      input: expect.objectContaining({
        emailCopyEnabled: true,
        groupEnabled: expect.objectContaining({ card_due: true, budget: true })
      })
    })
  );
});

it('turns a choice back on after everything was off', async () => {
  loaded({
    ...preferences,
    phoneEnabled: false,
    groupEnabled: {
      budget: false,
      installments: false,
      card_due: false,
      weekly_summary: false
    }
  });
  renderWithProviders(<NotificationPreferencesScreen />);

  fireEvent.press(screen.getByRole('switch', { name: /^Budget alerts/ }));
  await waitForSave();

  expect(mockSave.mutateAsync).toHaveBeenCalledWith(
    expect.objectContaining({
      input: expect.objectContaining({
        groupEnabled: {
          budget: true,
          installments: false,
          card_due: false,
          weekly_summary: false
        }
      })
    })
  );
});

it('reverts a switch when its save fails and offers to try again', async () => {
  mockSave.mutateAsync.mockRejectedValueOnce(
    Object.assign(new Error('offline'), { code: 'offline' })
  );
  renderWithProviders(<NotificationPreferencesScreen />);

  fireEvent.press(screen.getByRole('switch', { name: /^Weekly summary/ }));
  expect(switchState('Weekly summary')).toBe(false);
  await waitForSave();

  expect(switchState('Weekly summary')).toBe(true);
  // The failure shows once, under the row that failed.
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByRole('alert').props.children).toBe(
    'Not saved. It is back to its previous setting.'
  );

  fireEvent.press(screen.getByLabelText('Try again'));
  expect(switchState('Weekly summary')).toBe(false);
  await waitForSave();
  expect(mockSave.mutateAsync).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('re-reads the server once after a version conflict and applies the same switch', async () => {
  const fresh = { ...preferences, version: 8 };
  const refetch = jest.fn().mockResolvedValue({ data: fresh });
  loaded(preferences, refetch);
  mockSave.mutateAsync
    .mockRejectedValueOnce(
      Object.assign(new Error('conflict'), { code: 'conflict' })
    )
    .mockResolvedValueOnce({ value: fresh, affectedScopes: [] });
  renderWithProviders(<NotificationPreferencesScreen />);

  fireEvent.press(screen.getByRole('switch', { name: /^Budget alerts/ }));
  await waitForSave();

  expect(refetch).toHaveBeenCalledTimes(1);
  expect(mockSave.mutateAsync).toHaveBeenLastCalledWith(
    expect.objectContaining({
      expectedVersion: 8,
      input: expect.objectContaining({
        groupEnabled: expect.objectContaining({ budget: false })
      })
    })
  );
  expect(screen.queryByRole('alert')).toBeNull();
});

it.each([
  ['not_requested', 'Allow notifications', 'request'],
  ['denied', 'Allow notifications', 'request'],
  ['permanently_denied', 'Open phone settings', 'settings'],
  ['registration_failed', 'Try again', 'retry']
] as const)(
  'offers the right fix when this phone is %s',
  (status, action, kind) => {
    mockDevice = status;
    renderWithProviders(<NotificationPreferencesScreen />);

    expect(
      screen.getByText(translate(`notifications.device.detail.${status}`))
    ).toBeTruthy();
    expect(
      screen.getByText('Saved · waiting for phone permission')
    ).toBeTruthy();
    fireEvent.press(screen.getByLabelText(action));
    expect(mockRequest.mutate).toHaveBeenCalledTimes(
      kind === 'request' ? 1 : 0
    );
    expect(mockOpenSettings.mutate).toHaveBeenCalledTimes(
      kind === 'settings' ? 1 : 0
    );
    expect(mockDeviceRefetch).toHaveBeenCalledTimes(kind === 'retry' ? 1 : 0);
    // The choices stay editable while the phone cannot receive them.
    expect(
      screen.getByRole('switch', { name: /^Budget alerts/ }).props
        .accessibilityState.disabled
    ).toBe(false);
  }
);

it('shows a registered phone without an action', () => {
  renderWithProviders(<NotificationPreferencesScreen />);
  expect(screen.getByText('Allowed and linked to your account.')).toBeTruthy();
  expect(screen.getByText('On')).toBeTruthy();
  expect(
    screen.getByText(
      'If you turn them off on the phone, alerts stay in the in-app notification center.'
    )
  ).toBeTruthy();
  expect(screen.queryByLabelText('Allow notifications')).toBeNull();
  expect(screen.queryByText('Saved · waiting for phone permission')).toBeNull();
});

it('shows no switches while loading and offers retry after a read failure', () => {
  mockPreferences.mockReturnValueOnce({
    data: undefined,
    isLoading: true,
    isPending: true,
    isError: false,
    refetch: jest.fn()
  });
  const loading = renderWithProviders(<NotificationPreferencesScreen />);
  expect(screen.getByText('Notification settings')).toBeTruthy();
  expect(screen.queryAllByRole('switch')).toHaveLength(0);
  loading.unmount();

  const refetch = jest.fn();
  mockPreferences.mockReturnValueOnce({
    data: undefined,
    isLoading: false,
    isPending: false,
    isError: true,
    error: new Error('Invalid preference payload'),
    refetch
  });
  renderWithProviders(<NotificationPreferencesScreen />);
  expect(
    screen.queryByText(translate('notifications.preferences.offline'))
  ).toBeNull();
  fireEvent.press(screen.getByLabelText('Retry'));
  expect(refetch).toHaveBeenCalledTimes(1);
});

it('renders in Arabic with the poster wording', () => {
  changeLocale('ar');
  renderWithProviders(<NotificationPreferencesScreen />);
  expect(screen.getByText('وش يوصلك؟')).toBeTruthy();
  expect(
    screen.getByRole('switch', { name: /^تنبيهات الميزانية/ })
  ).toBeTruthy();
  expect(screen.getByRole('switch', { name: /^نسخة بالإيميل/ })).toBeTruthy();
});

it('saves other notification categories from their own screen', async () => {
  renderWithProviders(<NotificationOtherPreferencesScreen />);

  expect(screen.queryByRole('switch', { name: /^Budgets/ })).toBeNull();
  fireEvent.press(
    screen.getByRole('switch', { name: /^App inactivity reminders/ })
  );
  await waitForSave();

  expect(mockSave.mutateAsync).toHaveBeenCalledWith(
    expect.objectContaining({
      input: expect.objectContaining({
        categoryEnabled: expect.objectContaining({
          app_inactivity: false,
          transaction: true
        })
      })
    })
  );
});
