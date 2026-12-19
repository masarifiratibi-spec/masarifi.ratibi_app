import React from 'react';
import { Platform, View } from 'react-native';
import { fireEvent } from '@testing-library/react-native';

import { MenuLink } from './MenuLink';
import { renderWithProviders } from '@/test-utils/render';
import { changeLocale } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';

afterEach(() => {
  changeLocale('en');
  usePreferenceStore.setState({ direction: 'ltr', locale: 'en' });
});

describe('MenuLink', () => {
  it('keeps Android grouped links actionable with native feedback', () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    try {
      const onPress = jest.fn();
      const screen = renderWithProviders(<MenuLink label="Budgets" hideBorder onPress={onPress} />);
      const link = screen.getByRole('link');
      expect(link.props.pointerEvents).toBe('box-only');
      fireEvent.press(link);
      expect(onPress).toHaveBeenCalledTimes(1);
    } finally {
      platform.restore();
    }
  });


  it('forwards its native ref for Expo Router Link asChild', () => {
    const ref = React.createRef<View>();

    renderWithProviders(<MenuLink ref={ref} label="Destination" />);

    expect(ref.current).not.toBeNull();
  });

  it('aligns Arabic menu labels beside the right-side icon', () => {
    changeLocale('ar');
    usePreferenceStore.setState({ direction: 'rtl', locale: 'ar' });
    const screen = renderWithProviders(<MenuLink label="الوجهة" showChevron />);

    expect(screen.getByRole('link')).toHaveStyle({
      direction: 'ltr',
      flexDirection: 'row-reverse'
    });
    expect(screen.getByTestId('menu-link-text')).toHaveStyle({
      alignItems: 'flex-end'
    });
  });
});
