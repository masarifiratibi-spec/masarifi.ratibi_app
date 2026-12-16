import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { formatDateTime } from '@/utils/format-financial-value';
import { currentLocale, translate, translateDynamic } from '@/localization/i18n';
import { useAppShellStore } from '@/state/app-shell';
import { smsHistoryImportStore, type SmsHistoryImportState } from '@/storage/sms-history-import-store';
import { renderWithProviders } from '@/test-utils/render';

import { SmsHistoryImportScreen } from './SmsHistoryImportScreen';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const mockProgress = { posted: 1, review: 2, processed: 3 };
const mockStatus = { data: undefined as unknown, isSuccess: true };
jest.mock('./useAutomaticTracking', () => ({
  useTrackingStatus: () => mockStatus,
  useSmsHistoryProgress: () => ({ data: mockProgress })
}));

const done: SmsHistoryImportState = {
  version: 1,
  runId: 'be3456e1-62db-43c7-9cb0-a99c24cb73b5',
  ownerId: 'owner-1',
  status: 'done',
  months: 3,
  from: 0,
  cursor: 0,
  cursorId: '0',
  until: 0,
  found: 4,
  startedAt: 0,
  completedAt: 0
};

beforeEach(() => {
  useAppShellStore.setState({
    session: { status: 'authenticated', userId: 'owner-1' } as never
  });
});

it('offers a retry instead of starting an import with stale permission data', () => {
  useAppShellStore.setState({ session: { status: 'anonymous' } as never });
  const refetch = jest.fn();
  const stale = { smsTrackingEnabled: true, smsPermissionStatus: 'granted' };
  Object.assign(mockStatus, { data: stale, isError: true, isSuccess: false, refetch });
  try {
    renderWithProviders(<SmsHistoryImportScreen />);
    expect(screen.queryByText(translate('tracking.history.importStart'))).toBeNull();
    fireEvent.press(screen.getByText(translate('designSystem.action.retry')));
    expect(refetch).toHaveBeenCalledTimes(1);
  } finally {
    Object.assign(mockStatus, { data: undefined, isError: false, isSuccess: true });
  }
});

it('identifies an already undone run without requesting another undo', async () => {
  const undo = jest.fn();
  const history = jest.spyOn(smsHistoryImportStore, 'list')
    .mockResolvedValue([{ ...done, status: 'undone' }]);
  try {
    renderWithProviders(<SmsHistoryImportScreen undo={undo} />);
    await screen.findByText(translate('tracking.history.runUndone'));
    const label = translateDynamic('tracking.history.runLabel', {
      number: 1, date: formatDateTime(done.startedAt, currentLocale()), months: done.months
    });
    expect(screen.getAllByText(label)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: label })).toBeNull();
    expect(undo).not.toHaveBeenCalled();
    expect(screen.queryByText(translate('tracking.history.importUndo'))).toBeNull();
  } finally {
    history.mockRestore();
  }
});

it('asks to turn on message tracking before reading old messages', () => {
  mockStatus.data = {
    smsTrackingEnabled: false,
    smsPermissionStatus: 'denied'
  };
  renderWithProviders(<SmsHistoryImportScreen />);
  expect(
    screen.getByText(translate('tracking.history.importTurnOnSms'))
  ).toBeTruthy();
  expect(
    screen.queryByText(translate('tracking.history.importStart'))
  ).toBeNull();
});

it('lets the owner choose an older run after an empty scan and start another scan', async () => {
  mockStatus.data = { smsTrackingEnabled: true, smsPermissionStatus: 'granted' };
  const empty = { ...done, runId: '021a0996-53a3-4a12-a997-2e5585a14424', startedAt: 10000, found: 0 };
  await smsHistoryImportStore.save(done);
  await smsHistoryImportStore.save(empty);
  const undo = jest.fn(async () => 4);
  try {
    renderWithProviders(<SmsHistoryImportScreen undo={undo} />);
    await screen.findByText(translate('tracking.history.importNothing'));
    expect(screen.queryByText(translate('tracking.history.importUndo'))).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: translateDynamic('tracking.history.runLabel', {
      number: 1, date: formatDateTime(done.startedAt, currentLocale()), months: done.months
    }) }));
    await screen.findByText(translateDynamic('tracking.history.importDone', { count: 4 }));
    expect(screen.getByText(translate('tracking.history.importOpenTransactions'))).toBeTruthy();
    expect(screen.getByRole('button', { name: translateDynamic('tracking.history.runLabel', {
      number: 2, date: formatDateTime(empty.startedAt, currentLocale()), months: empty.months
    }) })).toBeTruthy();
    fireEvent.press(screen.getByText(translate('tracking.history.importUndo')));
    await waitFor(() => expect(undo).toHaveBeenCalledWith(done.ownerId, done.runId));
    expect(screen.getByText(translate('tracking.history.importStart'))).toBeTruthy();
  } finally {
    await smsHistoryImportStore.clear(done.ownerId);
  }
});

it('keeps an empty import concise without hiding the transactions link', async () => {
  mockStatus.data = { smsTrackingEnabled: true, smsPermissionStatus: 'granted' };
  const previous = { ...mockProgress };
  Object.assign(mockProgress, { posted: 0, review: 0, processed: 0 });
  const history = jest.spyOn(smsHistoryImportStore, 'list')
    .mockResolvedValue([{ ...done, found: 0 }]);
  try {
    renderWithProviders(<SmsHistoryImportScreen />);
    await screen.findByText(translate('tracking.history.importNothing'));
    expect(screen.queryByText(translateDynamic('tracking.history.importCounts', {
      posted: 0, review: 0, pending: 0
    }))).toBeNull();
    expect(screen.queryByText(translate('tracking.history.importOpenTransactions'))).toBeNull();
    const run = translateDynamic('tracking.history.runLabel', {
      number: 1, date: formatDateTime(done.startedAt, currentLocale()), months: done.months
    });
    expect(screen.getAllByText(run)).toHaveLength(1);
    fireEvent.press(screen.getByRole('button', { name: translate('tracking.history.allTransactions') }));
    expect(router.push).toHaveBeenCalledWith('/(tabs)/transactions');
  } finally {
    history.mockRestore();
    Object.assign(mockProgress, previous);
  }
});

it('imports the last 3 months by default, then offers undo', async () => {
  mockStatus.data = {
    smsTrackingEnabled: true,
    smsPermissionStatus: 'granted'
  };
  const run = jest.fn(async () => done);
  const undo = jest.fn(async () => 4);
  renderWithProviders(<SmsHistoryImportScreen run={run} undo={undo} />);

  fireEvent.press(screen.getByText(translate('tracking.history.importStart')));

  await waitFor(() =>
    expect(
      screen.getByText(
        translateDynamic('tracking.history.importDone', { count: 4 })
      )
    ).toBeTruthy()
  );
  expect(screen.getByText(translateDynamic('tracking.history.importCounts', { posted: 1, review: 2, pending: 1 }))).toBeTruthy();
  expect(run).toHaveBeenCalledWith('owner-1', 3, expect.any(Function));
  fireEvent.press(screen.getByText(translateDynamic('tracking.history.importOpenReview', { count: 2 })));
  expect(router.push).toHaveBeenCalledWith('/tracking/review');

  fireEvent.press(screen.getByText(translate('tracking.history.importUndo')));
  await waitFor(() =>
    expect(
      screen.getByText(
        translateDynamic('tracking.history.importUndone', { count: 4 })
      )
    ).toBeTruthy()
  );
  expect(undo).toHaveBeenCalledWith('owner-1', done.runId);
});
