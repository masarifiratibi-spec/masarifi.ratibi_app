import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { renderWithProviders } from '@/test-utils/render';
import { translate } from '@/localization/i18n';
import { TransactionDetailScreen } from './TransactionDetailScreen';
import DetailRoute from '../../../app/transactions/[id]';

jest.mock('expo-router', () => ({
  useLocalSearchParams: jest.fn(),
  router: { back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn() }
}));
jest.mock('./TransactionDetailScreen', () => ({
  TransactionDetailScreen: jest.fn(() => null)
}));

it.each([
  [undefined, true],
  ['card-statement', true],
  [undefined, false]
] as const)('shows a usable Back button from %s with history %s', (origin, history) => {
  jest.mocked(useLocalSearchParams).mockReturnValue(origin ? { id: 'row', origin } : { id: 'row' });
  jest.mocked(router.canGoBack).mockReturnValue(history);
  renderWithProviders(<DetailRoute />);
  expect(jest.mocked(TransactionDetailScreen).mock.calls.at(-1)?.[0]).toMatchObject({
    id: 'row', fromCardStatement: origin === 'card-statement'
  });
  fireEvent.press(screen.getByRole('button', { name: translate('appShell.navigation.back') }));
  if (history) expect(router.back).toHaveBeenCalled();
  else expect(router.replace).toHaveBeenCalledWith('/(tabs)/transactions');
});

it('exports the protected transaction detail route', () => {
  expect(typeof DetailRoute).toBe('function');
});
