import React from 'react';
import { screen } from '@testing-library/react-native';

import { changeLocale, translate } from '@/localization/i18n';
import { settingsService } from '@/services/mocks/subscription-settings-service';
import { useAppShellStore } from '@/state/app-shell';
import { renderWithProviders } from '@/test-utils/render';

import { AssistantHero, greetingFirstName } from './AssistantHero';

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
  beforeEach(() => changeLocale('ar'));
  afterEach(() => {
    useAppShellStore.setState({ session: previous });
    jest.restoreAllMocks();
  });

  it('greets the signed-in client by first name', async () => {
    useAppShellStore.setState({ session });
    jest
      .spyOn(settingsService, 'getProfile')
      .mockResolvedValue({ name: 'سارة أحمد' } as never);
    renderWithProviders(<AssistantHero />);
    expect(await screen.findByText('هلا سارة، كيف أقدر أساعدك؟')).toBeTruthy();
  });

  it('keeps the plain greeting when there is no name', () => {
    useAppShellStore.setState({ session: null as never });
    renderWithProviders(<AssistantHero />);
    expect(screen.getByText(translate('assistant.hero.heading'))).toBeTruthy();
  });

  it('never greets with an email or an empty name', () => {
    expect(greetingFirstName('  ')).toBeNull();
    expect(greetingFirstName('sara@mail.com')).toBeNull();
    expect(greetingFirstName('Sara Ahmed')).toBe('Sara');
  });
});
