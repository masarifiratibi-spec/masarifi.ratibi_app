import React from 'react';
import { fireEvent, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { Category } from '@/domain/core-finance';
import type { SalaryCycle } from '@/domain/financial-planning';
import { changeLocale, translate } from '@/localization/i18n';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { financialPlanningService as planning } from '@/services/financial-planning-service';
import { usePreferenceStore } from '@/state/preferences';
import { renderWithProviders } from '@/test-utils/render';

import { CanAffordScreen } from './CanAffordScreen';

jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() }
}));

const money = (minorUnits: number) => ({
  status: 'available' as const,
  value: { minorUnits, currencyCode: 'AED', scale: 2 },
  estimated: false,
  asOf: null
});

const cycle = {
  profileId: 'salary',
  startReceiptId: 'receipt',
  startDate: '2026-11-25',
  projectedNextSalaryDate: '2026-12-20',
  daysRemaining: 10,
  income: money(1_000_000),
  expenses: money(500_000),
  reservedObligations: money(200_000),
  remaining: money(300_000),
  suggestedDaily: money(30_000),
  previousCycleComparison: {
    status: 'unavailable',
    reason: 'insufficient_history'
  },
  salaryState: 'on_time',
  dataState: 'ready'
} as SalaryCycle;

beforeEach(() => {
  changeLocale('en');
  usePreferenceStore.setState({
    locale: 'en',
    direction: 'ltr',
    timeZone: 'Asia/Dubai',
    hideBalances: false,
    baseCurrencyCode: 'AED'
  });
  jest.spyOn(planning, 'getSalaryOverview').mockResolvedValue(cycle);
});
afterEach(() => jest.restoreAllMocks());

it('says a small purchase is fine and records nothing (T47)', async () => {
  const create = jest.spyOn(coreFinanceService, 'createTransaction');
  renderWithProviders(<CanAffordScreen />);
  fireEvent.changeText(await screen.findByLabelText('Amount'), '50');
  fireEvent.press(screen.getByRole('button', { name: 'Check' }));
  expect(await screen.findByText('You can')).toBeTruthy();
  expect(screen.queryByTestId('can-afford-suggestion')).toBeNull();
  expect(create).not.toHaveBeenCalled();
});

it('suggests waiting until payday when it eats into obligations money', async () => {
  renderWithProviders(<CanAffordScreen />);
  fireEvent.changeText(await screen.findByLabelText('Amount'), '3500');
  fireEvent.press(screen.getByRole('button', { name: 'Check' }));
  expect(await screen.findByText('Better to wait')).toBeTruthy();
  expect(screen.getByTestId('can-afford-suggestion').props.children).toContain(
    '300'
  );
});

it('"I bought it" opens the add screen filled in', async () => {
  renderWithProviders(<CanAffordScreen />);
  fireEvent.changeText(await screen.findByLabelText('Amount'), '120.5');
  fireEvent.changeText(
    screen.getByLabelText('What do you want to buy? (optional)'),
    'Headphones'
  );
  fireEvent.press(screen.getByRole('button', { name: 'Check' }));
  fireEvent.press(
    await screen.findByRole('button', { name: 'I bought it, record it' })
  );
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/(tabs)/add',
    params: { prefillId: expect.any(String), type: 'expense', amount: '120.5', title: 'Headphones' }
  });
});

it('masks salary amounts in the result and postponement suggestion when balances are hidden', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  renderWithProviders(<CanAffordScreen />);
  fireEvent.changeText(await screen.findByLabelText('Amount'), '3500');
  fireEvent.press(screen.getByRole('button', { name: 'Check' }));
  expect(await screen.findByText('Better to wait')).toBeTruthy();
  expect(screen.getByTestId('can-afford-suggestion').props.children).toContain(
    translate('planning.state.hidden')
  );
  const result = within(screen.getByTestId('can-afford-result'));
  expect(result.getByText(translate('planning.state.hidden'))).toBeTruthy();
  expect(result.queryByText(/AED/)).toBeNull();
});


it('finds expenses beyond the first eight and clears a selection without saving', async () => {
  const categories: Category[] = Array.from({ length: 11 }, (_, index) => ({
    id: String(index),
    labelEn: index === 8 ? 'Weekend travel' : 'Option ' + index,
    labelAr: 'تصنيف ' + index,
    financialType: index === 9 ? 'income' : 'expense',
    status: index === 10 ? 'archived' : 'active',
    kind: 'custom',
    isFavorite: false,
    parentId: null,
    iconKey: null,
    colorKey: null,
    mergedIntoId: null,
    createdAt: 0,
    updatedAt: 0
  }));
  jest.spyOn(coreFinanceService, 'listCategories').mockResolvedValue(categories);
  renderWithProviders(<CanAffordScreen />);
  fireEvent.press(await screen.findByText('Category (optional)'));
  expect(screen.queryByText('Option 9')).toBeNull();
  expect(screen.queryByText('Option 10')).toBeNull();
  fireEvent.changeText(screen.getByLabelText('Search categories'), 'travel');
  expect(screen.queryByText('Option 1')).toBeNull();
  fireEvent.press(await screen.findByText('Weekend travel'));
  expect(screen.queryByLabelText('Search categories')).toBeNull();
  expect(screen.getByText('Weekend travel')).toBeTruthy();
  fireEvent.press(screen.getByText('Category (optional)'));
  fireEvent.press(screen.getByText('Uncategorized'));
  expect(screen.queryByText('Weekend travel')).toBeNull();
});
