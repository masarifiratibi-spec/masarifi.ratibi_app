import React from 'react';
import { screen } from '@testing-library/react-native';

import AddRoute from '../../../app/(tabs)/add';
import { translate } from '@/localization/i18n';
import { renderWithProviders } from '@/test-utils/render';

const mockParams: {
  from?: string;
  type?: string;
  accountId?: string;
  destinationAccountId?: string;
  originalTransactionId?: string;
} = {
  type: 'transfer',
  accountId: 'account-1',
  originalTransactionId: undefined
};
const mockTransactionForm = jest.fn((_props: unknown) => null);
const mockRedirect = jest.fn((_props: unknown) => null);

jest.mock('expo-router', () => ({
  Redirect: (props: unknown) => mockRedirect(props),
  useLocalSearchParams: () => mockParams
}));

jest.mock('@/features/transactions/TransactionForm', () => ({
  TransactionForm: (props: unknown) => mockTransactionForm(props)
}));

beforeEach(() => {
  jest.clearAllMocks();
  delete mockParams.from;
  delete mockParams.destinationAccountId;
  Object.assign(mockParams, {
    type: 'transfer',
    accountId: 'account-1',
    originalTransactionId: undefined
  });
});

it('exports the add tab route', () => {
  expect(typeof AddRoute).toBe('function');
});

it('opens older card payment links in the standalone account screen', () => {
  Object.assign(mockParams, {
    destinationAccountId: 'card-1',
    from: '/accounts/card-1'
  });
  renderWithProviders(<AddRoute />);
  expect(mockRedirect).toHaveBeenCalledWith({
    href: { pathname: '/accounts/[id]/repayment', params: { id: 'card-1' } }
  });
  expect(mockTransactionForm).not.toHaveBeenCalled();
});

it('renders only the manual transaction form and preserves supported prefills', () => {
  renderWithProviders(<AddRoute />);

  expect(screen.queryByText(translate('voice.mode.voice'))).toBeNull();
  expect(mockTransactionForm).toHaveBeenCalledWith({
    reviewSalaryIncome: false,
    initialAccountId: 'account-1',
    initialType: 'transfer'
  });
});

it('falls back to expense for transaction types hidden from Add', () => {
  Object.assign(mockParams, { type: 'obligation_payment' });

  renderWithProviders(<AddRoute />);

  expect(mockTransactionForm).toHaveBeenCalledWith({
    reviewSalaryIncome: false,
    initialAccountId: 'account-1',
    initialType: 'expense'
  });
});

it('accepts refund only when an original transaction id is present', () => {
  Object.assign(mockParams, {
    type: 'refund',
    originalTransactionId: 'transaction-1'
  });

  renderWithProviders(<AddRoute />);

  expect(mockTransactionForm).toHaveBeenCalledWith({
    reviewSalaryIncome: false,
    initialAccountId: 'account-1',
    initialType: 'refund',
    originalTransactionId: 'transaction-1'
  });
});

it('falls back to expense when refund is missing its original transaction id', () => {
  Object.assign(mockParams, {
    type: 'refund',
    originalTransactionId: undefined
  });

  renderWithProviders(<AddRoute />);

  expect(mockTransactionForm).toHaveBeenCalledWith({
    reviewSalaryIncome: false,
    initialAccountId: 'account-1',
    initialType: 'expense',
    originalTransactionId: undefined
  });
});
it('reviews income added from the salary screen', () => {
  Object.assign(mockParams, { type: 'income', from: 'salary' });
  renderWithProviders(<AddRoute />);
  expect(mockTransactionForm).toHaveBeenCalledWith(
    expect.objectContaining({
      initialType: 'income',
      reviewSalaryIncome: true
    })
  );
});
