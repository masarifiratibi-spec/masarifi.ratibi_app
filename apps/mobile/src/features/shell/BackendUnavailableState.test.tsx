import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { changeLocale, translate } from '@/localization/i18n';
import { renderWithProviders } from '@/test-utils/render';
import { BackendUnavailableState } from './BackendUnavailableState';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn() }
}));

it.each(['ar', 'en'] as const)('allows leaving unavailable billing in %s', locale => {
  jest.clearAllMocks();
  changeLocale(locale);
  const title = translate('subscriptions.backendUnavailable');
  renderWithProviders(<BackendUnavailableState title={title} />);
  expect(screen.getByText(title)).toBeOnTheScreen();
  const button = screen.getByRole('button', { name: translate('common.back') });
  jest.mocked(router.canGoBack).mockReturnValueOnce(true);
  fireEvent.press(button);
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
  jest.mocked(router.canGoBack).mockReturnValueOnce(false);
  fireEvent.press(button);
  expect(router.replace).toHaveBeenCalledWith('/(tabs)/home');
});
