import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';
import { changeLocale, translateDynamic as t } from '@/localization/i18n';
import { ProfilePhoneScreen } from './ProfilePhoneScreen';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));
jest.mock('./settings-queries', () => ({
  useSettingsProfile: jest.fn(),
  useSaveSettingsProfile: jest.fn()
}));

const mockQueries = jest.requireMock('./settings-queries') as {
  useSettingsProfile: jest.Mock;
  useSaveSettingsProfile: jest.Mock;
};

beforeEach(() => {
  jest.clearAllMocks();
  changeLocale('en');
  mockQueries.useSettingsProfile.mockReturnValue({
    data: {
      name: 'Dana',
      avatar: 'default',
      phone: '+966500000000',
      googleAccount: null,
      email: 'dana@example.com',
      country: 'SA',
      currency: 'SAR',
      timeZone: 'Asia/Riyadh',
      completion: [],
      version: 1
    },
    isLoading: false,
    isError: false
  });
  mockQueries.useSaveSettingsProfile.mockReturnValue({
    mutate: jest.fn(),
    isPending: false
  });
});

test('clears an invalid phone error when the user edits without saving', () => {
  const save = jest.fn();
  mockQueries.useSaveSettingsProfile.mockReturnValue({ mutate: save, isPending: false });
  renderWithProviders(<ProfilePhoneScreen />);
  const input = screen.getByLabelText(t('appShell.auth.phone.number'));
  fireEvent.changeText(input, '12');
  fireEvent.press(screen.getByText(t('settings.profile.phone.save')));
  expect(screen.getByText(t('appShell.auth.phone.invalid'))).toBeTruthy();
  fireEvent.changeText(input, '555123456');
  expect(screen.queryByText(t('appShell.auth.phone.invalid'))).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

test('ProfilePhoneScreen displays current phone and saves updated phone number', () => {
  const save = jest.fn();
  mockQueries.useSaveSettingsProfile.mockReturnValue({
    mutate: save,
    isPending: false
  });

  renderWithProviders(<ProfilePhoneScreen />);

  expect(screen.getAllByText(t('settings.profile.phone.title')).length).toBeGreaterThan(0);
  expect(screen.getByText('+966500000000')).toBeTruthy();

  fireEvent.changeText(
    screen.getByLabelText(t('appShell.auth.phone.number')),
    '555123456'
  );
  fireEvent.press(screen.getByText(t('settings.profile.phone.save')));

  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      input: expect.objectContaining({ phone: '+966555123456' }),
      expectedVersion: 1
    }),
    expect.any(Object)
  );
});

test('selects Egypt by its calling code and saves Arabic local digits without its trunk prefix', () => {
  const save = jest.fn();
  mockQueries.useSaveSettingsProfile.mockReturnValue({ mutate: save, isPending: false });
  renderWithProviders(<ProfilePhoneScreen />);
  fireEvent.press(screen.getByRole('button', { name: t('appShell.auth.phone.countryCode') }));
  fireEvent.changeText(screen.getByLabelText(t('common.search')), '+999999');
  expect(screen.getByText(t('common.noSearchMatches'))).toBeTruthy();
  fireEvent.press(screen.getByLabelText(t('common.clearSearch')));
  expect(screen.queryByText(t('common.noSearchMatches'))).toBeNull();
  fireEvent.changeText(screen.getByLabelText(t('common.search')), '+٢٠');
  expect(screen.getByText('+20')).toBeTruthy();
  expect(screen.getByText('🇪🇬')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: /Egypt.*\+20/ }));
  expect(screen.getByText('🇪🇬')).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText(t('appShell.auth.phone.number')), '٠١٠٠١٢٣٤٥٦٧');
  fireEvent.press(screen.getByText(t('settings.profile.phone.save')));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({
    input: expect.objectContaining({ phone: '+201001234567' })
  }), expect.any(Object));
});
