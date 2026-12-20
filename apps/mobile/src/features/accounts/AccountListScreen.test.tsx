import React from 'react';
import { Dimensions, SectionList, StyleSheet } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';

import { darkThemeColors, lightThemeColors } from '@/design-system/tokens';
import { coreFinanceKeys } from '@/features/core-finance/core-finance-queries';
import { changeLocale, translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { fixtureAccounts } from '@/test-utils/core-finance-fixtures';
import { renderWithQueryData } from '@/test-utils/render';
import { renderWithProviders } from '@/test-utils/render';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { AccountListScreen } from './AccountListScreen';

it('shows account controls before the first read without invented totals or an empty result', () => {
  const accounts = jest
    .spyOn(coreFinanceService, 'listAccounts')
    .mockImplementation(() => new Promise(() => {}));
  const balances = jest
    .spyOn(coreFinanceService, 'listAccountBalances')
    .mockImplementation(() => new Promise(() => {}));
  const view = renderWithProviders(<AccountListScreen />);
  try {
    expect(view.getByTestId('accounts-screen-masthead')).toBeOnTheScreen();
    expect(view.getByRole('button', {
      name: translate('appShell.navigation.back')
    })).toBeEnabled();
    expect(view.getByTestId('accounts-list-search')).toBeEnabled();
    expect(
      view.getByLabelText(translate('coreFinance.accounts.add'))
    ).toBeEnabled();
    expect(
      view.queryByText(translate('coreFinance.accounts.empty'))
    ).toBeNull();
    expect(view.queryByText(/0\.00/)).toBeNull();
  } finally {
    view.unmount();
    accounts.mockRestore();
    balances.mockRestore();
  }
});

it('shows received account names while balances are pending without a partial total', () => {
  const balances = jest
    .spyOn(coreFinanceService, 'listAccountBalances')
    .mockImplementation(() => new Promise(() => {}));
  const view = renderWithQueryData(<AccountListScreen />, [
    [coreFinanceKeys.accounts(true), fixtureAccounts]
  ]);
  try {
    expect(view.getByText(fixtureAccounts[0].name)).toBeOnTheScreen();
    expect(view.queryByText(/0\.00/)).toBeNull();
    expect(view.getByTestId('accounts-total-card')).toBeOnTheScreen();
  } finally {
    view.unmount();
    balances.mockRestore();
  }
});

it('uses the dark page surface around account cards and section headings', () => {
  usePreferenceStore.setState({ theme: 'dark' });
  const view = renderWithQueryData(<AccountListScreen />, [
    [coreFinanceKeys.accounts(true), fixtureAccounts],
    [coreFinanceKeys.accountBalances(true), []]
  ]);
  try {
    expect(
      StyleSheet.flatten(
        view.UNSAFE_getByType(SectionList).props.contentContainerStyle
      ).backgroundColor
    ).toBe(darkThemeColors.surfaces.page);
  } finally {
    view.unmount();
    usePreferenceStore.setState({ theme: 'system' });
  }
});

it('groups active accounts by type and switches between archived and closed accounts', () => {
  changeLocale('en');
  const closed = {
    ...fixtureAccounts[0],
    id: 'closed',
    name: 'Closed account',
    status: 'closed' as const
  };
  const archived = {
    ...fixtureAccounts[0],
    id: 'old',
    name: 'Archived account',
    status: 'archived' as const
  };
  const primary = { ...fixtureAccounts[0], openingBalanceMinor: 100_00 };
  const credit = {
    ...primary,
    id: 'credit',
    name: 'Everyday card',
    type: 'credit_card' as const,
    openingBalanceMinor: -25_01,
    isDefault: false,
    lastFour: '4382'
  };
  const accounts = [primary, credit, archived, closed];
  renderWithQueryData(<AccountListScreen />, [
    [coreFinanceKeys.accounts(true), accounts],
    [
      coreFinanceKeys.accountBalances(true),
      accounts.map((account) => ({
        accountId: account.id,
        balanceMinor: account.openingBalanceMinor,
        currencyCode: account.currencyCode
      }))
    ]
  ]);

  expect(
    screen.getByRole('header', { name: 'Bank accounts' })
  ).toBeOnTheScreen();
  expect(
    screen.getByRole('header', { name: 'Credit cards' })
  ).toBeOnTheScreen();
  expect(screen.getByLabelText('74.99 SAR')).toBeOnTheScreen();
  expect(screen.getByText('2 active accounts')).toBeOnTheScreen();
  expect(screen.getAllByTestId('account-row')[0]).toHaveStyle({
    minHeight: 74,
    borderRadius: 14,
    marginBottom: 8
  });
  expect(
    screen.getByTestId('account-type-icon-bank', {
      includeHiddenElements: true
    })
  ).toBeTruthy();
  expect(
    screen.getByTestId('account-type-icon-credit_card', {
      includeHiddenElements: true
    })
  ).toBeTruthy();
  expect(screen.queryByText(closed.name)).toBeNull();
  expect(screen.queryByText(archived.name)).toBeNull();

  fireEvent.changeText(screen.getByTestId('accounts-list-search'), '4382');
  expect(screen.queryByText(primary.name)).toBeNull();
  expect(screen.getByText(credit.name)).toBeOnTheScreen();
  expect(screen.getByLabelText('74.99 SAR')).toBeOnTheScreen();
  fireEvent.press(screen.getByLabelText(translate('common.clearSearch')));
  fireEvent.press(screen.getByRole('tab', { name: 'Archived' }));
  expect(screen.getByText(archived.name)).toBeOnTheScreen();
  expect(screen.queryByText(primary.name)).toBeNull();
  fireEvent.press(screen.getByRole('tab', { name: 'Closed' }));
  expect(screen.getByText(closed.name)).toBeOnTheScreen();
  expect(screen.queryByText(archived.name)).toBeNull();
  expect(screen.getByText('2 active accounts')).toBeOnTheScreen();
});

it('distinguishes cards with the same name and searches by card type in Arabic', () => {
  changeLocale('ar');
  const cards = [
    { ...fixtureAccounts[0], name: 'Visa', id: 'd', type: 'debit_card', isDefault: true },
    { ...fixtureAccounts[0], name: 'Visa', id: 'c', type: 'credit_card', isDefault: false }
  ];
  const view = renderWithQueryData(<AccountListScreen />, [
    [coreFinanceKeys.accounts(true), cards],
    [coreFinanceKeys.accountBalances(true), []]
  ]);
  try {
    expect(screen.getByText('Credit')).toBeOnTheScreen();
    expect(screen.getByText('Debit')).toBeOnTheScreen();
    expect(screen.getByText(translate('coreFinance.accounts.default'))).toBeOnTheScreen();
    fireEvent.changeText(screen.getByTestId('accounts-list-search'), 'debit');
    expect(screen.getByText('Debit')).toBeOnTheScreen();
    expect(screen.queryByText('Credit')).toBeNull();
    fireEvent.changeText(screen.getByTestId('accounts-list-search'), 'ائتمان');
    expect(screen.getByText('Credit')).toBeOnTheScreen();
    expect(screen.queryByText('Debit')).toBeNull();
  } finally {
    view.unmount();
    changeLocale('en');
  }
});

it('conceals signed balances in both the row and the total', () => {
  changeLocale('en');
  usePreferenceStore.setState({ hideBalances: true });
  const account = fixtureAccounts[0];
  const view = renderWithQueryData(<AccountListScreen />, [
    [coreFinanceKeys.accounts(true), [account]],
    [
      coreFinanceKeys.accountBalances(true),
      [{ accountId: account.id, currencyCode: 'SAR', balanceMinor: -123_45 }]
    ]
  ]);
  try {
    expect(screen.queryByText(/123.45/)).toBeNull();
    expect(screen.queryByLabelText(/123.45/)).toBeNull();
    expect(
      screen.getByRole('button', { name: /Value hidden/i })
    ).toBeOnTheScreen();
  } finally {
    view.unmount();
    usePreferenceStore.setState({ hideBalances: false });
  }
});

it('aligns account search input for Arabic RTL', () => {
  changeLocale('ar');
  usePreferenceStore.setState({ direction: 'rtl', locale: 'ar' });
  const rendered = renderWithQueryData(<AccountListScreen />, [
    [coreFinanceKeys.accounts(true), fixtureAccounts],
    [coreFinanceKeys.accountBalances(true), []]
  ]);

  expect(screen.getByTestId('accounts-list-search')).toHaveStyle({
    textAlign: 'right',
    writingDirection: 'rtl'
  });

  rendered.unmount();
  usePreferenceStore.setState({ direction: 'ltr', locale: 'en' });
});

it('keeps the total and search controls above the active account cards', () => {
  changeLocale('en');
  usePreferenceStore.setState({
    baseCurrencyCode: 'SAR',
    direction: 'ltr',
    locale: 'en'
  });
  renderWithQueryData(<AccountListScreen />, [
    [coreFinanceKeys.accounts(true), fixtureAccounts],
    [coreFinanceKeys.accountBalances(true), []],
    [
      coreFinanceKeys.home('SAR'),
      {
        totalBalanceMinor: 4_146_924,
        currencyCode: 'SAR',
        isEstimated: false,
        components: [],
        excludedAccountIds: [],
        periodIncomeMinor: 0,
        periodExpenseMinor: 0,
        activeAccountCount: 3,
        recentTransactions: [],
        reviewCount: 0,
        pendingSyncCount: 0,
        dataState: 'ready'
      }
    ]
  ]);

  expect(screen.getByTestId('accounts-total-card')).toHaveStyle({
    backgroundColor: lightThemeColors.surfaces.financialHero,
    borderRadius: 18,
    minHeight: 118
  });
  expect(screen.getByText('Total balances')).toBeTruthy();
  expect(screen.getByText('Other currencies are not included')).toBeTruthy();
  expect(screen.getByTestId('accounts-list-search')).toHaveStyle({
    minHeight: 48
  });
});

it('keeps add account available for an empty list and empty search result', () => {
  const empty = renderWithQueryData(<AccountListScreen />, [
    [coreFinanceKeys.accounts(true), []],
    [coreFinanceKeys.accountBalances(true), []]
  ]);

  expect(
    screen.getByLabelText(translate('coreFinance.accounts.add'))
  ).toBeTruthy();
  empty.unmount();

  renderWithQueryData(<AccountListScreen />, [
    [coreFinanceKeys.accounts(true), fixtureAccounts],
    [coreFinanceKeys.accountBalances(true), []]
  ]);
  fireEvent.changeText(screen.getByTestId('accounts-list-search'), 'missing');

  expect(
    screen.getByText(translate('coreFinance.accounts.noSearchResults'))
  ).toBeTruthy();
  expect(
    screen.getByLabelText(translate('coreFinance.accounts.add'))
  ).toBeTruthy();
});

it('clears account search without manual text deletion', () => {
  renderWithQueryData(<AccountListScreen />, [
    [coreFinanceKeys.accounts(true), fixtureAccounts],
    [coreFinanceKeys.accountBalances(true), []]
  ]);
  fireEvent.changeText(screen.getByTestId('accounts-list-search'), 'missing');

  fireEvent.press(screen.getByLabelText(translate('common.clearSearch')));

  expect(screen.getByText(fixtureAccounts[0].name)).toBeTruthy();
});

it('stacks the total card at large text sizes', () => {
  const original = Dimensions.get('window');
  const dimensions = jest
    .spyOn(Dimensions, 'get')
    .mockReturnValue({ ...original, fontScale: 2 });
  renderWithQueryData(<AccountListScreen />, [
    [coreFinanceKeys.accounts(true), fixtureAccounts],
    [coreFinanceKeys.accountBalances(true), []]
  ]);

  expect(screen.getByTestId('accounts-total-heading')).toHaveStyle({
    flexDirection: 'column'
  });
  dimensions.mockRestore();
});
