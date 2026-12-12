import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';

import { router } from 'expo-router';
import { automaticTrackingKeys } from '@/state/automatic-tracking-view-state';
import { makeSenderRule } from '@/test-utils/automatic-tracking-fixtures';
import { renderWithQueryData } from '@/test-utils/render';
import { translate } from '@/localization/i18n';
import { SenderRuleList } from './SenderRuleList';

jest.mock('expo-router', () => ({
  router: { canGoBack: () => true, back: jest.fn() }
}));

describe('TrackingRulesJourney', () => {
  it('renders sender search, empty, and enabled states', () => {
    renderWithQueryData(<SenderRuleList />, [
      [
        automaticTrackingKeys.senders({ search: '' }),
        [makeSenderRule('masarifi-bank', { displayLabel: 'Masarifi Bank', normalizedSender: 'msa123' })]
      ]
    ]);

    expect(screen.getByText('Masarifi Bank')).toBeOnTheScreen();
    const input = screen.getByLabelText(translate('tracking.senders.search'));
    fireEvent.changeText(input, '  FI ba ');
    expect(screen.getByText('Masarifi Bank')).toBeOnTheScreen();
    fireEvent.changeText(input, 'MSA123');
    expect(screen.getByText('Masarifi Bank')).toBeOnTheScreen();
    fireEvent.changeText(input, 'other');
    expect(screen.queryByText('Masarifi Bank')).toBeNull();
    expect(screen.getByText(translate('tracking.senders.noMatches'))).toBeOnTheScreen();
    expect(screen.getByLabelText(translate('tracking.senders.search'))).toBe(input);
    fireEvent.changeText(input, '');
    expect(
      screen.getByLabelText(
        [
          'Masarifi Bank',
          translate('tracking.senders.enabled'),
          translate('tracking.action.disable')
        ].join(', ')
      )
    ).toBeOnTheScreen();
    fireEvent.press(screen.getByLabelText(translate('appShell.navigation.back')));
    expect(router.back).toHaveBeenCalledTimes(1);
  });
});
