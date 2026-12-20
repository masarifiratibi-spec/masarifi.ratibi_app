import React from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { changeLocale, currentLocale, translate } from '@/localization/i18n';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { fixtureAccounts } from '@/test-utils/core-finance-fixtures';
import { usePreferenceStore } from '@/state/preferences';
import { darkThemeColors, elevation } from '@/design-system/tokens';
import { renderWithProviders } from '@/test-utils/render';
import { AccountTypeSelectionScreen } from './AccountTypeSelectionScreen';
import NewAccountRoute from '../../../app/accounts/new';

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    push: jest.fn(),
    replace: jest.fn()
  },
  useLocalSearchParams: jest.fn(() => ({}))
}));

describe('AccountTypeSelectionScreen', () => {
  it.each([
    ['debit_card', 'بطاقة خصم', 'Debit Card'],
    ['credit_card', 'بطاقة ائتمانية', 'Credit Card']
  ])('identifies %s in Arabic before and after choosing it', (type, title, badge) => {
    const locale = currentLocale();
    changeLocale('ar');
    const view = renderWithProviders(<NewAccountRoute />);
    try {
      const card = screen.getByTestId('account-type-card-' + type);
      expect(within(card).getByText(title)).toBeTruthy();
      expect(within(card).getByText(badge)).toBeTruthy();
      expect(card.props.accessibilityLabel).toContain(title + ' (' + badge + ')');
      fireEvent.press(card);
      expect(screen.queryByTestId('account-type-card-' + type)).toBeNull();
      expect(screen.getByText(badge)).toBeTruthy();
    } finally {
      view.unmount();
      changeLocale(locale);
    }
  });

  it('shows each English card name just once', () => {
    const locale = currentLocale();
    changeLocale('en');
    const view = renderWithProviders(<AccountTypeSelectionScreen onSelectType={jest.fn()} />);
    try {
      expect(screen.getAllByText('Debit Card')).toHaveLength(1);
      expect(screen.getAllByText('Credit Card')).toHaveLength(1);
    } finally {
      view.unmount();
      changeLocale(locale);
    }
  });

  it('keeps the heading and account types readable in dark mode', () => {
    const { theme } = usePreferenceStore.getState();
    usePreferenceStore.setState({ theme: 'dark' });
    const view = renderWithProviders(<AccountTypeSelectionScreen onSelectType={jest.fn()} />);
    try {
      expect(screen.getByText(translate('coreFinance.accounts.typeSelect.title')))
        .toHaveStyle({ color: darkThemeColors.textPrimary });
      expect(screen.getByText(translate('coreFinance.accounts.typeSelect.bank')))
        .toHaveStyle({ color: darkThemeColors.textPrimary });
      expect(screen.getByText(translate('coreFinance.accounts.typeSelect.bank.desc')))
        .toHaveStyle({ color: darkThemeColors.content.secondary });
    } finally {
      view.unmount();
      usePreferenceStore.setState({ theme });
    }
  });

  it('renders all account type cards and triggers onSelectType', () => {
    const onSelectType = jest.fn();
    const onClose = jest.fn();

    renderWithProviders(
      <AccountTypeSelectionScreen
        onSelectType={onSelectType}
        onClose={onClose}
      />
    );

    expect(
      screen.getByText(translate('coreFinance.accounts.typeSelect.title'))
    ).toBeTruthy();
    expect(
      screen.getByText(translate('coreFinance.accounts.typeSelect.subtitle'))
    ).toBeTruthy();

    expect(
      screen.getByText(translate('coreFinance.accounts.typeSelect.bank'))
    ).toBeTruthy();
    expect(
      screen.getByText(translate('coreFinance.accounts.typeSelect.credit_card'))
    ).toBeTruthy();
    expect(
      screen.getByText(translate('coreFinance.accounts.typeSelect.cash'))
    ).toBeTruthy();
    expect(
      screen.queryByText(translate('coreFinance.accounts.typeSelect.wallet'))
    ).toBeNull();
    expect(
      screen.queryByText(translate('coreFinance.accounts.typeSelect.savings'))
    ).toBeNull();
    expect(screen.getByTestId('account-type-card-bank')).toHaveStyle({
      shadowOpacity: elevation.card.shadowOpacity
    });

    fireEvent.press(
      screen.getByText(translate('coreFinance.accounts.typeSelect.credit_card'))
    );
    expect(onSelectType).toHaveBeenCalledWith('credit_card');

    fireEvent.press(
      screen.getByLabelText(translate('common.close'))
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('creates a debit card with its selected type and last four digits', async () => {
    const create = jest.spyOn(coreFinanceService, 'createAccount').mockResolvedValue({
      value: { ...fixtureAccounts[0], type: 'debit_card' },
      affectedScopes: []
    });
    try {
      renderWithProviders(<NewAccountRoute />);
      fireEvent.press(screen.getByText(translate('coreFinance.accounts.typeSelect.debit_card')));
      expect(screen.getByText(translate('coreFinance.accounts.typeSelect.debit_card'))).toBeTruthy();
      fireEvent.changeText(screen.getByLabelText(translate('coreFinance.accounts.name')), 'Daily debit');
      fireEvent.changeText(screen.getByLabelText(translate('coreFinance.accounts.setup.lastFour')), '1234');
      fireEvent.press(screen.getByText(translate('coreFinance.accounts.addCard')));
      await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
        type: 'debit_card', lastFour: '1234'
      })));
    } finally {
      create.mockRestore();
    }
  });

  it('navigates from type selection to account form in NewAccountRoute', () => {
    renderWithProviders(<NewAccountRoute />);

    // Step 1: Account Type Selection is shown first
    expect(
      screen.getByText(translate('coreFinance.accounts.typeSelect.title'))
    ).toBeTruthy();
    expect(screen.queryByLabelText(translate('coreFinance.accounts.name'))).toBeNull();

    // Step 2: User taps 'Cash' card
    fireEvent.press(
      screen.getByText(translate('coreFinance.accounts.typeSelect.cash'))
    );

    // Form is now shown with Cash preselected
    expect(
      screen.getByLabelText(translate('coreFinance.accounts.name'))
    ).toBeTruthy();
    expect(
      screen.getByText(translate('coreFinance.accounts.create'))
    ).toBeTruthy();

    // User taps Back to go back to Type Selection
    fireEvent.press(screen.getByLabelText(translate('common.back')));
    expect(
      screen.getByText(translate('coreFinance.accounts.typeSelect.title'))
    ).toBeTruthy();
  });
});
