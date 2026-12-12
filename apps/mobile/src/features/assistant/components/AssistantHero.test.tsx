import React from 'react';
import { screen } from '@testing-library/react-native';

import { changeLocale, translate } from '@/localization/i18n';
import { settingsService } from '@/services/mocks/subscription-settings-service';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { renderWithProviders } from '@/test-utils/render';

import {
  AssistantHero,
  greetingFirstName,
  greetingPeriod
} from './AssistantHero';

// 9 AM and 9 PM in the UAE (UTC+4).
const NINE_AM_UAE = Date.UTC(2026, 11, 10, 5);
const NINE_PM_UAE = Date.UTC(2026, 11, 10, 17);

const session = {
  status: 'authenticated' as const,
  userId: 'owner-a',
  method: 'google' as const,
  issuedAt: 1,
  expiresAt: 9999999999999,
  restoration: 'restored' as const
};

describe('AssistantHero greeting (T42)', () => {
  const previous = useAppShellStore.getState().session;
  beforeEach(() => {
    changeLocale('ar');
    usePreferenceStore.setState({ timeZone: 'Asia/Dubai' });
  });
  afterEach(() => {
    useAppShellStore.setState({ session: previous });
    jest.restoreAllMocks();
  });

  it('says good morning by first name at 9 AM UAE time', async () => {
    useAppShellStore.setState({ session });
    jest
      .spyOn(settingsService, 'getProfile')
      .mockResolvedValue({ name: 'خالد أحمد' } as never);
    renderWithProviders(<AssistantHero now={NINE_AM_UAE} />);
    expect(await screen.findByText('صباح الخير يا خالد')).toBeTruthy();
    expect(screen.getByText(translate('assistant.hero.heading'))).toBeTruthy();
  });

  it('says good evening by first name at 9 PM UAE time', async () => {
    useAppShellStore.setState({ session });
    jest
      .spyOn(settingsService, 'getProfile')
      .mockResolvedValue({ name: 'خالد' } as never);
    renderWithProviders(<AssistantHero now={NINE_PM_UAE} />);
    expect(await screen.findByText('مساء الخير يا خالد')).toBeTruthy();
  });

  it('uses a general greeting without a name', () => {
    useAppShellStore.setState({ session: null as never });
    renderWithProviders(<AssistantHero now={NINE_PM_UAE} />);
    expect(screen.getByTestId('assistant-hero-greeting')).toHaveTextContent(
      translate('assistant.hero.evening')
    );
  });

  it('follows the user time zone, not the device clock', () => {
    expect(greetingPeriod(NINE_AM_UAE, 'Asia/Dubai')).toBe('morning');
    expect(greetingPeriod(NINE_PM_UAE, 'Asia/Dubai')).toBe('evening');
    // 05:00 UTC is 08:00 in Riyadh and 01:00 in New York.
    expect(greetingPeriod(NINE_AM_UAE, 'Asia/Riyadh')).toBe('morning');
    expect(greetingPeriod(NINE_AM_UAE, 'America/New_York')).toBe('evening');
  });

  it('never greets with an email or an empty name', () => {
    expect(greetingFirstName('  ')).toBeNull();
    expect(greetingFirstName('sara@mail.com')).toBeNull();
    expect(greetingFirstName('Sara Ahmed')).toBe('Sara');
  });
});
