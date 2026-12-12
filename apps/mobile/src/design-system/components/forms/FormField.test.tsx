import React, { useState } from 'react';
import { fireEvent } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';
import { lightThemeColors, radius } from '@/design-system/tokens';
import { changeLocale } from '@/localization/i18n';
import { FormField } from './FormField';

describe('FormField', () => {
  it('lets the amount field shrink without squeezing out its currency', () => {
    const view = renderWithProviders(
      <FormField label="Amount" variant="amount" suffix="SAR" value="123456789.00" onChangeText={jest.fn()} />
    );
    expect(view.getByLabelText('Amount')).toHaveStyle({ flex: 1, minWidth: 0 });
    expect(view.getByText('SAR')).toHaveStyle({ flexShrink: 0 });
  });

  it('renders visible label, helper, validation, keyboard type, and preserves value', () => {
    function Harness() {
      const [value, setValue] = useState('120');
      return (
        <FormField
          label="Amount"
          value={value}
          onChangeText={setValue}
          variant="amount"
          helperText="Enter the transaction amount"
          errorText="Amount is required"
        />
      );
    }

    const screen = renderWithProviders(<Harness />);
    const input = screen.getByLabelText('Amount');

    expect(screen.getByText('Amount')).toBeTruthy();
    expect(screen.getByText('Enter the transaction amount')).toBeTruthy();
    expect(screen.getByText('Amount is required')).toBeTruthy();
    expect(input.props.keyboardType).toBe('decimal-pad');
    expect(input.props.placeholderTextColor).toBeTruthy();
    expect(input).toHaveStyle({
      backgroundColor: lightThemeColors.surfaces.card,
      borderColor: lightThemeColors.borders.error,
      borderRadius: radius.control,
      textAlign: 'right'
    });
    fireEvent.changeText(input, '250');
    expect(input.props.value).toBe('250');
  });

  it.each([
    ['ar', 'rtl'],
    ['en', 'ltr']
  ] as const)(
    'keeps numeric values LTR and localized text %s in %s',
    (locale, direction) => {
      changeLocale(locale);
      const screen = renderWithProviders(
        <>
          <FormField
            label="Amount"
            value="1,250.00"
            onChangeText={jest.fn()}
            variant="amount"
          />
          <FormField
            label="Name"
            value="Sample"
            onChangeText={jest.fn()}
          />
        </>
      );

      expect(screen.getByLabelText('Amount')).toHaveStyle({
        writingDirection: 'ltr'
      });
      expect(screen.getByLabelText('Name')).toHaveStyle({
        writingDirection: direction
      });
    }
  );
});
