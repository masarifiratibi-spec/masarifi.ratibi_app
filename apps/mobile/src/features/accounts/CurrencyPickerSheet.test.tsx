import React from 'react';
import { Button } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';

import { changeLocale, translate } from '@/localization/i18n';
import { renderWithProviders } from '@/test-utils/render';
import { CurrencyFlagIcon } from '@/design-system/components/currency/CurrencyFlagIcon';
import { CurrencyPickerSheet } from './CurrencyPickerSheet';

it('uses a complete currency logo for the authoritative zero-decimal JPY currency', () => {
  changeLocale('en');
  const onSelect = jest.fn();
  renderWithProviders(
    <CurrencyPickerSheet
      visible
      selectedCurrency="SAR"
      onSelect={onSelect}
      onClose={jest.fn()}
    />
  );

  expect(screen.queryByText('🇯🇵')).toBeNull();
  expect(screen.queryByText('JP')).toBeNull();
  expect(
    screen
      .UNSAFE_getAllByType(CurrencyFlagIcon)
      .some((flag) => flag.props.code === 'JPY')
  ).toBe(true);
  fireEvent.press(screen.getByLabelText(/JPY - Japanese Yen/));

  expect(onSelect).toHaveBeenCalledWith('JPY');
});

it('makes the currency picker a modal region', () => {
  renderWithProviders(
    <CurrencyPickerSheet
      visible
      selectedCurrency="SAR"
      onSelect={jest.fn()}
      onClose={jest.fn()}
    />
  );

  expect(screen.getByTestId('currency-picker-sheet')).toHaveProp(
    'accessibilityViewIsModal',
    true
  );
  expect(
    screen.UNSAFE_getByProps({ testID: 'currency-picker-backdrop' }).props
      .accessibilityElementsHidden
  ).toBe(true);
});

it('clears an empty currency search on dismissal without changing the selection', () => {
  const onClose = jest.fn();
  const onSelect = jest.fn();
  function Harness() {
    const [open, setOpen] = React.useState(true);
    return (
      <>
        <Button title="Open picker" onPress={() => setOpen(true)} />
        <CurrencyPickerSheet
          visible={open}
          selectedCurrency="SAR"
          onSelect={onSelect}
          onClose={() => {
            setOpen(false);
            onClose();
          }}
        />
      </>
    );
  }
  renderWithProviders(<Harness />);
  fireEvent.changeText(
    screen.getByLabelText(
      translate('coreFinance.accounts.setup.currencySearchPlaceholder')
    ),
    'xxx'
  );
  expect(screen.getByText(translate('common.noSearchMatches'))).toBeTruthy();
  fireEvent.press(
    screen.getByLabelText(translate('appShell.navigation.close'))
  );
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Open picker'));
  expect(screen.getByLabelText(/^SAR -/)).toHaveAccessibilityState({
    selected: true
  });
});
