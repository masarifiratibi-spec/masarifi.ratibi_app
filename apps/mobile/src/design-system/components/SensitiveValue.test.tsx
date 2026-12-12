import React from 'react';
import { fireEvent } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';
import { changeLocale } from '@/localization/i18n';
import { SensitiveValue } from './SensitiveValue';

describe('SensitiveValue', () => {
  it.each([
    { locale: 'ar', hidden: 'القيمة مخفية', reveal: 'إظهار القيمة', hide: 'إخفاء القيمة' },
    { locale: 'en', hidden: 'Value hidden', reveal: 'Reveal value', hide: 'Hide value' }
  ] as const)('masks the value and localizes both privacy actions in $locale', ({
    locale, hidden, reveal, hide
  }) => {
    changeLocale(locale);
    const props = { value: '4,200 EGP', onReveal: jest.fn(), onHide: jest.fn() };
    const screen = renderWithProviders(<SensitiveValue {...props} revealed={false} />);
    expect(screen.getByText('****')).toBeTruthy();
    expect(screen.getByLabelText(hidden)).toBeTruthy();
    expect(screen.queryByLabelText(props.value)).toBeNull();
    fireEvent.press(screen.getByLabelText(reveal));
    expect(props.onReveal).toHaveBeenCalledTimes(1);
    screen.unmount();

    const revealed = renderWithProviders(<SensitiveValue {...props} revealed />);
    expect(revealed.getByText(props.value)).toBeTruthy();
    expect(revealed.getByLabelText(props.value)).toBeTruthy();
    fireEvent.press(revealed.getByLabelText(hide));
    expect(props.onHide).toHaveBeenCalledTimes(1);
  });
});
