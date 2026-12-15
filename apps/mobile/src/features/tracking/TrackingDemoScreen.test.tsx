import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { translate } from '@/localization/i18n';
import { renderWithProviders } from '@/test-utils/render';

import { TrackingDemoScreen } from './TrackingDemoScreen';

let mockDemo = false;
const mockMutate = jest.fn();
jest.mock('@/config/demo-mode', () => ({
  ...jest.requireActual('@/config/demo-mode'),
  isDemoModeEnabled: () => mockDemo
}));
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('./useAutomaticTracking', () => ({
  useProcessMockEvent: () => ({ mutate: mockMutate, isError: true })
}));

it('routes live users to tracking without submitting mock events', () => {
  renderWithProviders(<TrackingDemoScreen />);
  expect(screen.queryAllByText(translate('tracking.action.process'))).toHaveLength(0);
  fireEvent.press(screen.getByText(translate('tracking.guide.openSettings')));
  expect(router.replace).toHaveBeenCalledWith('/tracking');
});

it('shows a recoverable error for a failed demo event', () => {
  mockDemo = true;
  renderWithProviders(<TrackingDemoScreen />);
  fireEvent.press(screen.getAllByText(translate('tracking.action.process'))[0]);
  expect(mockMutate).toHaveBeenCalledTimes(1);
  expect(screen.getByText(translate('tracking.demo.failed'))).toBeTruthy();
});
