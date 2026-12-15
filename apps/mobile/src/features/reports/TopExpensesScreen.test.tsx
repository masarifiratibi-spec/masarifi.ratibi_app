import React from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { Transaction } from '@/domain/core-finance';
import { translate } from '@/localization/i18n';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { usePreferenceStore } from '@/state/preferences';
import { renderWithProviders } from '@/test-utils/render';

import { cycleBounds, TopExpensesScreen } from './TopExpensesScreen';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() }
}));

const NOW = Date.UTC(2026, 11, 10, 8);
const tx = (patch: Partial<Transaction>) =>
  ({
    type: 'expense',
    currencyCode: 'AED',
    accountId: 'a1',
    destinationAccountId: null,
    feeMinor: 0,
    categoryId: null,
    merchant: null,
    paymentMethod: null,
    occurredAt: NOW - 1000,
    source: 'manual',
    status: 'posted',
    reviewStatus: 'none',
    syncStatus: 'synced',
    originalTransactionId: null,
    obligationId: null,
    notes: null,
    version: 1,
    adjustmentSign: 1,
    deletedAt: null,
    undoExpiresAt: null,
    createdAt: 1,
    updatedAt: 1,
    ...patch
  }) as Transaction;

beforeEach(() => {
  usePreferenceStore.setState({
    baseCurrencyCode: 'AED',
    timeZone: 'Asia/Dubai',
    monthStartDay: 1,
    hideBalances: false
  });
});
afterEach(() => jest.restoreAllMocks());

it('reports loading and can retry a failed expense lookup for the selected cycle', async () => {
  const list = jest.spyOn(coreFinanceService, 'listTransactions')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ items: [], nextCursor: null });
  renderWithProviders(<TopExpensesScreen now={NOW} />);
  expect(screen.getByText(translate('designSystem.state.loading'))).toBeTruthy();
  await screen.findByText(translate('reports.topExpenses.error'));
  fireEvent.press(screen.getByRole('button', { name: translate('coreFinance.action.retry') }));
  await screen.findByText(translate('reports.topExpenses.empty'));
  expect(list).toHaveBeenCalledTimes(2);
  expect(list.mock.calls[0]).toEqual(list.mock.calls[1]);
});

it('lists single expenses after refunds without card payments and opens details', async () => {
  jest.spyOn(coreFinanceService, 'listTransactions').mockResolvedValue({
    items: [
      tx({ id: 'tv', title: 'TV', amountMinor: 300_000 }),
      tx({
        id: 'tv-refund',
        type: 'refund',
        title: 'TV refund',
        amountMinor: 100_000,
        originalTransactionId: 'tv'
      }),
      tx({ id: 'coffee', title: 'Coffee', amountMinor: 2_000 })
    ],
    nextCursor: null
  });
  renderWithProviders(<TopExpensesScreen now={NOW} />);

  await waitFor(() =>
    expect(screen.getByTestId('top-expense-tv')).toBeTruthy()
  );
  expect(screen.getByText('TV')).toBeTruthy();
  expect(screen.queryByTestId('top-expense-tv-refund')).toBeNull();
  expect(coreFinanceService.listTransactions).toHaveBeenCalledWith(
    expect.objectContaining({
      types: expect.not.arrayContaining(['transfer'])
    }),
    null,
    100
  );

  fireEvent.press(screen.getByTestId('top-expense-tv'));
  expect(router.push).toHaveBeenCalledWith('/transactions/tv');
});

it('switches to the previous salary cycle', async () => {
  const spy = jest
    .spyOn(coreFinanceService, 'listTransactions')
    .mockResolvedValue({ items: [], nextCursor: null });
  renderWithProviders(<TopExpensesScreen now={NOW} />);
  await waitFor(() =>
    expect(
      screen.getByText(translate('reports.topExpenses.empty'))
    ).toBeTruthy()
  );
  fireEvent.press(screen.getByText(translate('reports.topExpenses.previous')));
  const previous = cycleBounds('previous', NOW, 'Asia/Dubai', 1);
  await waitFor(() =>
    expect(spy).toHaveBeenLastCalledWith(
      expect.objectContaining({ periodStart: previous.start }),
      null,
      100
    )
  );
  // December 2026 cycle -> November 2026 starts at 00:00 Dubai time.
  expect(previous.start).toBe(Date.UTC(2026, 10, 1) - 4 * 60 * 60 * 1000);
});

it('keeps masked amounts private even in accessibility labels', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  jest.spyOn(coreFinanceService, 'listTransactions').mockResolvedValue({
    items: [tx({ id: 'private', title: 'Private', amountMinor: 123456 })],
    nextCursor: null
  });
  renderWithProviders(<TopExpensesScreen now={NOW} />);
  const row = within(await screen.findByTestId('top-expense-private'));
  expect(row.getByText('••••')).toBeOnTheScreen();
  expect(row.getByLabelText(translate('designSystem.privacy.hidden'))).toBeTruthy();
  expect(row.queryByText(/1,?234/)).toBeNull();
});
