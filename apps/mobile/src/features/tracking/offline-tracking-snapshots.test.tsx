import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { changeLocale, translate } from '@/localization/i18n';
import { automaticTrackingService } from '@/services/automatic-tracking-service';
import * as trackingPermission from '@/services/platform/tracking-permission-service';
import { permissionState } from '@/services/mocks/tracking-permission-service';
import { trackingSourcePreferences } from '@/services/tracking-source-preferences';
import { TrackingStatusScreen } from './TrackingStatusScreen';
import { usePreferenceStore } from '@/state/preferences';
import { formatDateTime } from '@/utils/format-financial-value';
import { groupHistoryEntries, TrackingHistoryList } from './TrackingHistoryList';
import { ReviewQueue } from './ReviewQueue';
import { ReviewDetail } from './ReviewDetail';
import { DuplicateComparison } from './DuplicateComparison';
import { SenderRuleList } from './SenderRuleList';
import * as queries from './useAutomaticTracking';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn()
}));
jest.mock('./useAutomaticTracking', () => ({
  ...jest.requireActual('./useAutomaticTracking'),
  useTrackingStatus: jest.fn(),
  useTrackingHistory: jest.fn(),
  useReviewItems: jest.fn(),
  useDuplicateCandidates: jest.fn(),
  useReviewItem: jest.fn(),
  useDuplicateCandidate: jest.fn(),
  useSenderRules: jest.fn()
}));
const snapshot = (data: unknown) => ({
  data,
  error: Error('offline'),
  isError: true,
  isLoading: false,
  isFetching: false,
  dataUpdatedAt: 100,
  refetch: jest.fn()
});
beforeEach(() => {
  changeLocale('en');
  jest
    .spyOn(automaticTrackingService, 'listKeywordRules')
    .mockResolvedValue([]);
});
afterEach(() => jest.restoreAllMocks());

it('shows the tracking-history header during the first read without allowing clear', () => {
  jest.mocked(queries.useTrackingHistory).mockReturnValue({
    ...snapshot(undefined),
    isLoading: true,
    isError: false,
    error: null
  } as never);
  const clear = jest.spyOn(automaticTrackingService, 'clearHistory');
  const view = renderWithProviders(<TrackingHistoryList />);
  try {
    expect(
      view.getByText(translate('tracking.action.history'))
    ).toBeOnTheScreen();
    const action = view.getByRole('button', {
      name: translate('tracking.action.clearHistory')
    });
    expect(action).toBeDisabled();
    fireEvent.press(action);
    expect(clear).not.toHaveBeenCalled();
    expect(view.queryByText(translate('tracking.history.empty'))).toBeNull();
  } finally {
    view.unmount();
  }
});

it('shows the review-queue header during the first read without claiming an empty queue', () => {
  jest.mocked(queries.useReviewItems).mockReturnValue({
    ...snapshot(undefined),
    isLoading: true,
    isError: false,
    error: null
  } as never);
  jest.mocked(queries.useDuplicateCandidates).mockReturnValue({
    ...snapshot(undefined),
    isLoading: true,
    isError: false,
    error: null
  } as never);
  const view = renderWithProviders(<ReviewQueue />);
  try {
    expect(
      view.getByText(translate('tracking.review.title'))
    ).toBeOnTheScreen();
    expect(view.queryByText(translate('tracking.review.empty'))).toBeNull();
  } finally {
    view.unmount();
  }
});

it('keeps history visible and reports a failed clear without an unhandled action or false success', async () => {
  jest.mocked(queries.useTrackingHistory).mockReturnValue({
    ...snapshot({ items: [], nextCursor: null, total: 0 }),
    isError: false,
    error: null
  } as never);
  const prompt = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const clearHistory = jest
    .spyOn(automaticTrackingService, 'clearHistory')
    .mockRejectedValue(Error('connection lost'));
  const view = renderWithProviders(<TrackingHistoryList />);
  await act(async () =>
    fireEvent.press(
      view.getByRole('button', {
        name: translate('tracking.action.clearHistory')
      })
    )
  );
  const actions = prompt.mock.calls[0][2]!;
  expect(actions[0].style).toBe('cancel');
  expect(clearHistory).not.toHaveBeenCalled();
  await act(async () => { actions[1].onPress?.(); });
  expect(clearHistory).toHaveBeenCalledTimes(1);
  prompt.mockRestore();
  await waitFor(() =>
    expect(view.getByText(translate('tracking.state.error'))).toBeTruthy()
  );
  expect(view.getByText(translate('tracking.history.empty'))).toBeTruthy();
  view.unmount();
});

it.each(['ar', 'en'] as const)(
  'keeps saved tracking history readable with an honest refresh state in %s',
  (locale) => {
    changeLocale(locale);
    jest.mocked(queries.useTrackingHistory).mockReturnValue(
      snapshot({
        items: [
          {
            id: 'saved-event',
            action: 'detected',
            reasonCodes: [],
            occurredAt: 1
          }
        ],
        nextCursor: null,
        total: 1
      }) as never
    );
    const view = renderWithProviders(<TrackingHistoryList />);
    expect(view.getByText(translate('tracking.history.detected'))).toBeTruthy();
    expect(view.getByText(formatDateTime(1, locale, usePreferenceStore.getState().timeZone))).toBeTruthy();
    expect(
      view.getByText(translate('coreFinance.state.refreshFailedSnapshot'))
    ).toBeTruthy();
    view.unmount();
  }
);

it('keeps saved status controls usable but rechecks native permission before activation', async () => {
  jest.mocked(queries.useTrackingStatus).mockReturnValue(
    snapshot({
      platform: 'android',
      mode: 'paused',
      permissionStatus: 'granted',
      smsPermissionStatus: 'granted',
      notificationAccessStatus: 'granted',
      smsTrackingEnabled: false,
      notificationTrackingEnabled: false,
      serviceState: 'healthy',
      lastDetectedAt: null,
      lastSuccessfulTransactionId: null,
      detectedThisMonth: 3,
      reviewCount: 1,
      activeKeywordCount: 0,
      activeSenderCount: 0,
      lastUpdatedAt: 100
    }) as never
  );
  const readPermission = jest.fn(async () => permissionState('unavailable'));
  jest
    .spyOn(trackingPermission, 'createTrackingPermissionService')
    .mockReturnValue({
      getState: readPermission,
      requestAfterEducation: jest.fn(async () =>
        permissionState('unavailable')
      ),
      openSettings: jest.fn(async () => undefined)
    });
  const setMode = jest.spyOn(automaticTrackingService, 'setMode');
  const setSource = jest.spyOn(trackingSourcePreferences, 'set');
  const view = renderWithProviders(<TrackingStatusScreen />);
  expect(view.getByTestId('tracking-status-screen')).toBeTruthy();
  const controls = view.getAllByRole('switch');
  controls.forEach((control) => expect(control).toBeEnabled());
  await act(async () =>
    fireEvent.press(view.getByTestId('tracking-sms-switch'))
  );
  await waitFor(() => expect(readPermission).toHaveBeenCalled());
  expect(setMode).not.toHaveBeenCalled();
  expect(setSource).not.toHaveBeenCalledWith('sms', true);
  view.unmount();
});

it('reads a saved review but requires a refreshed authoritative result before confirming', () => {
  jest.mocked(queries.useReviewItem).mockReturnValue(
    snapshot({
      id: 'review-saved',
      status: 'pending',
      proposedValues: {
        amountMinor: 1200,
        currencyCode: 'SAR',
        merchant: 'Saved merchant'
      },
      missingFields: [],
      reasonCodes: [],
      createdAt: 1,
      updatedAt: 1
    }) as never
  );
  const resolve = jest.spyOn(automaticTrackingService, 'resolveReview');
  const view = renderWithProviders(<ReviewDetail id="review-saved" />);
  expect(view.getByText('Saved merchant')).toBeTruthy();
  const confirm = view.getByRole('button', {
    name: translate('tracking.action.confirm')
  });
  expect(confirm).toBeDisabled();
  fireEvent.press(confirm);
  expect(resolve).not.toHaveBeenCalled();
  view.unmount();
});

it('reads a saved duplicate comparison without applying a financial resolution offline', () => {
  jest.mocked(queries.useDuplicateCandidate).mockReturnValue(
    snapshot({
      id: 'duplicate-saved',
      existingTransactionId: 'saved-transaction',
      reasonCodes: [],
      status: 'pending'
    }) as never
  );
  const resolve = jest.spyOn(automaticTrackingService, 'resolveDuplicate');
  const view = renderWithProviders(
    <DuplicateComparison id="duplicate-saved" />
  );
  const keep = view.getByRole('button', {
    name: translate('tracking.duplicate.keepNew')
  });
  expect(keep).toBeDisabled();
  fireEvent.press(keep);
  expect(resolve).not.toHaveBeenCalled();
  view.unmount();
});

it('presents Arabic empty queues with a heading and guidance', () => {
  changeLocale('ar');
  jest.mocked(queries.useReviewItems).mockReturnValue(snapshot({ items: [] }) as never);
  jest.mocked(queries.useDuplicateCandidates).mockReturnValue(snapshot([]) as never);
  jest.mocked(queries.useSenderRules).mockReturnValue(snapshot([]) as never);
  for (const [page, title, guide] of [
    [<ReviewQueue />, 'tracking.review.empty', 'tracking.guide.review'],
    [<SenderRuleList />, 'tracking.senders.empty', 'tracking.guide.senders']
  ] as const) {
    const view = renderWithProviders(page);
    expect(view.getByRole('header', { name: translate(title) })).toBeOnTheScreen();
    expect(view.getByText(translate(guide))).toBeOnTheScreen();
    view.unmount();
  }
});

it('shows saved sender rules without treating them as a fresh configuration result', () => {
  jest.mocked(queries.useSenderRules).mockReturnValue(
    snapshot([
      {
        id: 'sender-saved',
        displayLabel: 'Saved sender',
        normalizedSender: 'Bank',
        origin: 'custom',
        institutionKey: null,
        enabled: true,
        trusted: false
      }
    ]) as never
  );
  const save = jest.spyOn(automaticTrackingService, 'saveSenderRule');
  const view = renderWithProviders(<SenderRuleList />);
  fireEvent.press(view.getByText('Saved sender'));
  expect(
    view.getByText(translate('coreFinance.state.refreshFailedSnapshot'))
  ).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  view.unmount();
});

it('counts adjacent events without combining different minutes, reasons or actions', () => {
  const first = { id: 'a', detectedEventId: 'a', action: 'detected' as const, reasonCodes: [], occurredAt: 1000 };
  const groups = groupHistoryEntries([
    first,
    { ...first, id: 'b', occurredAt: 59000 },
    { ...first, id: 'c', occurredAt: 60000 },
    { ...first, id: 'd', occurredAt: 60001, reasonCodes: ['clear_success'] },
    { ...first, id: 'e', occurredAt: 60002, reasonCodes: ['clear_success'], action: 'auto_added' }
  ]);
  expect(groups.map(group => group.count)).toEqual([2, 1, 1, 1]);
  expect(groups[0].entry).toBe(first);
});
