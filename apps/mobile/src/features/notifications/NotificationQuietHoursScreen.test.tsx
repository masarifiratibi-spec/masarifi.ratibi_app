import React from 'react';
import { Platform } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { createNotificationPreferences } from '@/domain/notifications';
import { changeLocale } from '@/localization/i18n';
import { renderWithProviders } from '@/test-utils/render';

import { NotificationQuietHoursScreen } from './NotificationQuietHoursScreen';

const mockSave = { mutate: jest.fn(), isPending: false };
const mockData = {
  ...createNotificationPreferences(1),
  version: 4,
  groupEnabled: { budget: false, installments: true, card_due: true, weekly_summary: false }
};

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }
}));
jest.mock('./notification-preferences-queries', () => ({
  useNotificationPreferences: () => ({
    data: mockData,
    isLoading: false,
    isPending: false,
    isError: false,
    refetch: jest.fn()
  }),
  useSaveNotificationPreferences: () => mockSave
}));

beforeEach(() => {
  jest.clearAllMocks();
  changeLocale('en');
});

jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() }
}));

it('keeps an explicit save for quiet hours and keeps every other choice unchanged', () => {
  mockSave.mutate.mockImplementation((_input, options) => options?.onSuccess?.());
  renderWithProviders(<NotificationQuietHoursScreen />);

  // Nothing changed yet, so there is nothing to save.
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  expect(screen.getByText(/When you turn it on, it uses the last setting/)).toBeTruthy();

  fireEvent.press(screen.getByRole('switch', { name: /^Quiet hours/ }));
  expect(
    screen.getByRole('switch', { name: 'Quiet hours, From 10 PM to 7 AM · Every day' })
  ).toBeTruthy();
  expect(screen.getByLabelText('Ends, 7 AM, Next day')).toBeTruthy();
  fireEvent.press(screen.getByRole('checkbox', { name: 'Friday' }));
  fireEvent.press(screen.getByRole('checkbox', { name: 'Saturday' }));
  expect(screen.getByRole('radio', { name: 'Workdays' }).props.accessibilityState.selected).toBe(true);
  expect(mockSave.mutate).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole('button', { name: 'Save' }));

  expect(mockSave.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedVersion: 4,
      input: expect.objectContaining({
        groupEnabled: mockData.groupEnabled,
        quietHours: expect.objectContaining({
          enabled: true,
          timeZone: expect.any(String),
          weekdays: [0, 1, 2, 3, 4]
        })
      })
    }),
    expect.any(Object)
  );
  expect(screen.getByText('Quiet hours saved')).toBeTruthy();
});

it('picks times with the phone time picker', () => {
  const { DateTimePickerAndroid } = jest.requireMock('@react-native-community/datetimepicker');
  jest.replaceProperty(Platform, 'OS', 'android');
  renderWithProviders(<NotificationQuietHoursScreen />);
  fireEvent.press(screen.getByRole('switch', { name: /^Quiet hours/ }));
  fireEvent.press(screen.getByLabelText('Starts, 10 PM, Night'));
  const call = DateTimePickerAndroid.open.mock.calls[0][0];
  expect(call.mode).toBe('time');
  act(() => call.onChange({ type: 'set' }, new Date(2000, 0, 1, 23, 30)));
  expect(screen.getByLabelText('Starts, 11:30 PM, Night')).toBeTruthy();
});

it('shows a refreshed saved schedule without treating it as a user edit', () => {
  const previous = mockData.quietHours;
  let refresh!: () => void;
  function Host() {
    const [, render] = React.useReducer((value: number) => value + 1, 0);
    refresh = render;
    return <NotificationQuietHoursScreen />;
  }
  const view = renderWithProviders(<Host />);
  try {
    mockData.quietHours = { ...previous, enabled: true, start: '23:30' };
    act(refresh);
    expect(screen.getByLabelText('Starts, 11:30 PM, Night')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  } finally {
    mockData.quietHours = previous;
    view.unmount();
  }
});

it('keeps the edited values and says so when the save fails', () => {
  mockSave.mutate.mockImplementation((_input, options) => options?.onError?.(new Error('offline')));
  renderWithProviders(<NotificationQuietHoursScreen />);

  fireEvent.press(screen.getByRole('switch', { name: /^Quiet hours/ }));
  fireEvent.press(screen.getByRole('button', { name: 'Save' }));

  expect(screen.getByText('Could not save preferences')).toBeTruthy();
  expect(screen.getByRole('switch', { name: /^Quiet hours/ }).props.accessibilityState.checked).toBe(true);
});
