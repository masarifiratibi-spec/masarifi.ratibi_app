import React from 'react';
import { router } from 'expo-router';
import { fireEvent } from '@testing-library/react-native';
import { translate } from '@/localization/i18n';
import { renderWithProviders } from '@/test-utils/render';
import { CategoryAppBar } from './CategoryAppBar';
import CategoryRoute from '../../../app/categories';
import CategoryNewRoute from '../../../app/categories/new';
import CategoryDetailRoute from '../../../app/categories/[id]';

jest.mock('expo-router', () => ({
  router: { canGoBack: jest.fn(), back: jest.fn(), replace: jest.fn() }
}));

it.each([[true, '/categories'], [false, '/(tabs)/more']] as const)(
  'backs out of categories with a fallback to %s when history is empty',
  (detail, fallback) => {
    const screen = renderWithProviders(<CategoryAppBar detail={detail} />);
    const back = screen.getByLabelText(translate('common.back'));
    jest.mocked(router.canGoBack).mockReturnValueOnce(false);
    fireEvent.press(back);
    expect(router.replace).toHaveBeenCalledWith(fallback);
    jest.mocked(router.canGoBack).mockReturnValueOnce(true);
    fireEvent.press(back);
    expect(router.back).toHaveBeenCalled();
  }
);

it('exports category list, create, and detail routes', () => {
  expect(
    [CategoryRoute, CategoryNewRoute, CategoryDetailRoute].every(
      (route) => typeof route === 'function'
    )
  ).toBe(true);
});
