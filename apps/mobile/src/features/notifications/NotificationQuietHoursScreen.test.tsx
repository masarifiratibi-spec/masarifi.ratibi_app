import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';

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

it('keeps an explicit save for quiet hours and keeps every other choice unchanged', () => {
  mockSave.mutate.mockImplementation((_input, options) => options?.onSuccess?.());
  renderWithProviders(<NotificationQuietHoursScreen />);

  fireEvent.press(screen.getByRole('switch', { name: /^Quiet hours/ }));
  fireEvent.changeText(screen.getByLabelText('Quiet timezone'), 'Asia/Dubai');
  fireEvent.press(screen.getByText('Quiet Friday'));
  expect(mockSave.mutate).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('Save quiet hours'));

  expect(mockSave.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedVersion: 4,
      input: expect.objectContaining({
        groupEnabled: mockData.groupEnabled,
        quietHours: expect.objectContaining({
          enabled: true,
          timeZone: 'Asia/Dubai',
          weekdays: expect.not.arrayContaining([5])
        })
      })
    }),
    expect.any(Object)
  );
  expect(screen.getByText('Quiet hours saved')).toBeTruthy();
});

it('keeps the edited values and says so when the save fails', () => {
  mockSave.mutate.mockImplementation((_input, options) => options?.onError?.(new Error('offline')));
  renderWithProviders(<NotificationQuietHoursScreen />);

  fireEvent.changeText(screen.getByLabelText('Quiet timezone'), 'Asia/Dubai');
  fireEvent.press(screen.getByLabelText('Save quiet hours'));

  expect(screen.getByText('Could not save preferences')).toBeTruthy();
  expect(screen.getByDisplayValue('Asia/Dubai')).toBeTruthy();
});
