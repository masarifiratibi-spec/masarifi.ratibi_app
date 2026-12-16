import React from 'react';

import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { changeLocale, translate } from '@/localization/i18n';
import { renderWithProviders } from '@/test-utils/render';
import { ReportScheduleScreen } from './ReportScheduleScreen';

jest.mock('expo-router', () => ({
  router: { canGoBack: () => true, back: jest.fn() }
}));

test('schedule journey verifies an editable recipient before activation', async () => {
  changeLocale('en');
  const screen = renderWithProviders(<ReportScheduleScreen />);

  expect(await screen.findByLabelText(/Monthly selected/)).toBeTruthy();
  expect(screen.getByText(/Verify the recipient first/)).toBeTruthy();
  const footer = within(screen.getByTestId('schedule-save-footer'));
  expect(footer.getByText('Save schedule')).toBeDisabled();
  fireEvent.changeText(await screen.findByLabelText('Recipient email'), 'reports@example.com');
  fireEvent.press(screen.getByText('Verify email'));
  expect(await screen.findByText('Email verified')).toBeTruthy();
  expect(screen.queryByText(/Verify the recipient first/)).toBeNull();
  fireEvent.press(screen.getByText('Save schedule'));
  expect(await screen.findByText('Schedule active')).toBeTruthy();
  expect(screen.getByText('Covered period: Monthly')).toBeTruthy();
  fireEvent.press(screen.getByText('Detailed transactions'));
  expect(screen.getByText('Detailed email includes transaction rows and leaves the app.')).toBeTruthy();
  fireEvent.press(screen.getByText('Pause schedule'));
  await waitFor(() => expect(screen.getByText('Schedule paused')).toBeTruthy());
  fireEvent.press(screen.getByLabelText(translate('appShell.navigation.back')));
  expect(router.back).toHaveBeenCalledTimes(1);
});
