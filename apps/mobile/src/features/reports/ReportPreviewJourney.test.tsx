import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, waitFor, within } from '@testing-library/react-native';

import { buildSchedule, verifyRecipient } from '@/domain/reports';
import { changeLocale, translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useReportsViewState } from '@/state/reports-view-state';
import { renderWithQueryData } from '@/test-utils/render';
import { ReportPreviewScreen } from './ReportPreviewScreen';
import { reportKeys } from './report-queries';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { reportsService } from '@/services/reports-service';
import { useCoreFinanceViewState } from '@/state/core-finance-view-state';
import * as demoMode from '@/config/demo-mode';

test('the live preview uses account-email PDF delivery without legacy download or sharing controls', async () => {
  changeLocale('en');
  const mode = jest
    .spyOn(demoMode, 'isFixtureModeEnabled')
    .mockReturnValue(false);
  const screen = renderWithQueryData(<ReportPreviewScreen />, []);
  try {
    await screen.findByText('Report preview');
    const scroll = screen.getByTestId('report-preview-scroll');
    expect(StyleSheet.flatten(scroll.props.style).marginBottom).toBeUndefined();
    expect(screen.getByTestId('reports-pdf-overlay')).toHaveStyle({ position: 'absolute', bottom: 16 });
    expect(screen.queryByTestId('report-preview-export')).toBeNull();
    expect(screen.queryByText(translate('reports.pdf.emailLabel'))).toBeNull();
    expect(screen.queryByText(translate('reports.pdf.reviewHint'))).toBeNull();
    expect(screen.getByTestId('reports-pdf-overlay').props.pointerEvents).toBe('box-none');
    expect(within(scroll).queryByTestId('reports-pdf-overlay')).toBeNull();
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle).paddingBottom).toBe(80);
    expect(screen.getByTestId('reports-pdf-fab')).toHaveStyle({ width: 56, height: 56 });
    expect(screen.getByLabelText(translate('appShell.navigation.back'))).toBeOnTheScreen();
    expect(screen.queryByText('Simulate download')).toBeNull();
    expect(screen.queryByText('Simulate share')).toBeNull();
    expect(
      screen.getByRole('button', { name: translate('reports.pdf.download') })
    ).toBeTruthy();
  } finally {
    screen.unmount();
    mode.mockRestore();
  }
});

test('preview reviews provenance and recipient and shows only the current output result', async () => {
  usePreferenceStore.setState({ locale: 'en', direction: 'ltr' });
  changeLocale('en');
  useReportsViewState.setState({
    followToday: false,
    selectedKind: 'monthly',
    anchorDate: '2026-08-09'
  });
  const verification = verifyRecipient('reports@example.com');
  const schedule = buildSchedule(
    {
      recipientEmail: 'reports@example.com',
      frequency: 'monthly',
      language: 'en',
      currencyCode: 'SAR',
      deliveryDay: 1,
      timeZone: 'Asia/Riyadh',
      includeAssistantSummary: false,
      detailLevel: 'summary'
    },
    null,
    1,
    verification
  );
  const screen = renderWithQueryData(<ReportPreviewScreen />, [
    [reportKeys.schedule, schedule]
  ]);

  expect(await screen.findByText('Report preview')).toBeTruthy();
  expect(
    await screen.findByText('Recipient: reports@example.com')
  ).toBeTruthy();
  expect(screen.getByText('Report summary')).toBeTruthy();
  expect(screen.getByText('Report settings')).toBeTruthy();
  expect(screen.getByText(/Period:/)).toBeTruthy();
  expect(screen.getByLabelText(/Generated:/)).toBeTruthy();
  expect(screen.getByLabelText('Detail level: Summary only')).toBeTruthy();
  expect(
    screen.getByText(
      'Privacy warning: Report content leaves the app for email delivery.'
    )
  ).toBeTruthy();
  expect(screen.getByText('Send test')).toBeTruthy();
  expect(screen.getByText('Simulate download')).toBeTruthy();
  expect(screen.getByText('Simulate share')).toBeTruthy();
  expect(screen.queryByText('Output history')).toBeNull();

  fireEvent.press(screen.getByText('Send now'));
  expect(await screen.findByText('Sent')).toBeTruthy();
});

test('a selected-account preview cannot turn into a global export', async () => {
  changeLocale('en');
  const account = (await coreFinanceService.listAccounts(false))[0];
  const before = useCoreFinanceViewState.getState().selectedAccountId;
  useCoreFinanceViewState.setState({ selectedAccountId: account.id });
  const originalPreview = reportsService.previewOutput.bind(reportsService);
  const spy = jest
    .spyOn(reportsService, 'previewOutput')
    .mockImplementation(originalPreview);
  const screen = renderWithQueryData(<ReportPreviewScreen />, []);
  try {
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          accountIds: [account.id],
          currencyCode: account.currencyCode
        }),
        expect.anything()
      )
    );
    expect(await screen.findByText('Report preview')).toBeTruthy();
  } finally {
    screen.unmount();
    spy.mockRestore();
    useCoreFinanceViewState.setState({ selectedAccountId: before });
  }
});

test('refuses a receipt for a different current output request', async () => {
  changeLocale('en');
  const original = reportsService.getAttempt.bind(reportsService);
  const read = jest
    .spyOn(reportsService, 'getAttempt')
    .mockImplementation(async (id) => ({
      ...(await original(id)),
      id: 'different-output'
    }));
  const screen = renderWithQueryData(<ReportPreviewScreen />, []);
  try {
    await screen.findByText('Report preview');
    await waitFor(() =>
      expect(screen.getByText('Simulate download')).toBeEnabled()
    );
    fireEvent.press(screen.getByText('Simulate download'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      translate('reports.state.error')
    );
  } finally {
    screen.unmount();
    read.mockRestore();
  }
});
