import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { AppPrivacyGate } from '@/features/security/AppPrivacyGate';
import { AppState, type AppStateStatus, FlatList, PixelRatio } from 'react-native';
import { router } from 'expo-router';

import type { NotificationEvent } from '@/domain/notifications';
import { renderWithProviders } from '@/test-utils/render';
import { usePreferenceStore } from '@/state/preferences';
import * as messages from '@/localization/i18n';
import { changeLocale } from '@/localization/i18n';
import { EngagementApiError } from '@/services/live/engagement-service';

import {
  buildNotificationCenterRows,
  NotificationCenterScreen
} from './NotificationCenterScreen';

const mockUseNotifications = jest.fn();
const mockUseUnreadNotificationCount = jest.fn();
const mockMarkRead = { mutate: jest.fn() };
const mockMarkAllRead = { mutate: jest.fn() };
const mockRemove = { mutate: jest.fn(), supported: true };
const mockResolveOpen = { mutate: jest.fn(), isError: false };

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('./notification-queries', () => ({
  useNotifications: (...args: unknown[]) => mockUseNotifications(...args),
  useUnreadNotificationCount: () => mockUseUnreadNotificationCount(),
  useMarkNotificationRead: () => mockMarkRead,
  useMarkAllNotificationsRead: () => mockMarkAllRead,
  useDeleteNotification: () => mockRemove,
  useResolveNotificationOpen: () => mockResolveOpen
}));

const now = Date.UTC(2026, 0, 15, 12);
const notification = (
  overrides: Partial<NotificationEvent> = {}
): NotificationEvent => ({
  id: 'notification-1',
  eventKey: 'event-1',
  category: 'transaction',
  eventType: 'created',
  titleKey: 'Transaction created',
  bodyKey: 'A transaction was added',
  messageValues: { amount: '200 SAR' },
  sensitivity: 'protected',
  target: { kind: 'transaction', transactionId: 'tx-1' },
  availableActions: [{ kind: 'view', expiresAt: null, sourceVersion: null }],
  occurredAt: now,
  readAt: null,
  deletedAt: null,
  phoneStatus: 'presented_local',
  syncStatus: 'synced',
  safeFailure: null,
  ...overrides
});

beforeEach(() => {
  jest.clearAllMocks();
  mockRemove.supported = true;
  mockResolveOpen.isError = false;
  changeLocale('en');
  jest.spyOn(Date, 'now').mockReturnValue(now);
  mockUseNotifications.mockReturnValue({
    data: {
      items: [
        notification(),
        notification({
          id: 'notification-2',
          titleKey: 'Older alert',
          occurredAt: now - 86_400_000
        })
      ],
      total: 2
    },
    isLoading: false,
    isError: false,
    refetch: jest.fn()
  });
  mockUseUnreadNotificationCount.mockReturnValue({ data: 3 });
  mockResolveOpen.mutate.mockImplementation(
    (
      id: string,
      options: { onSuccess: (target: NotificationEvent['target']) => void }
    ) =>
      options.onSuccess(
        id === 'settings'
          ? { kind: 'settings', key: 'security' }
          : notification().target
      )
  );
});

afterEach(() => jest.restoreAllMocks());

it('does not rebuild notification copy for retained events across filter changes', () => {
  const copy = jest.spyOn(messages, 'translateDynamicOr');
  const view = renderWithProviders(<NotificationCenterScreen />);
  expect(copy.mock.calls.filter(([key]) => key === 'Transaction created')).toHaveLength(1);
  copy.mockClear();
  mockUseUnreadNotificationCount.mockReturnValue({ data: 21 });
  fireEvent.press(view.getByText('Unread'));
  expect(screen.getByText('21')).toBeTruthy();
  expect(copy.mock.calls.filter(([key]) => key === 'Transaction created')).toHaveLength(0);
});

it('rechecks time-limited actions even when the event object is unchanged', () => {
  const item = notification({
    availableActions: [{ kind: 'view', expiresAt: now + 1, sourceVersion: null }]
  });
  mockUseNotifications.mockReturnValue({ data: { items: [item], total: 1 } });
  const view = renderWithProviders(<NotificationCenterScreen />);
  expect(screen.getByRole('button', { name: /Open.*Transaction created/ })).toBeEnabled();
  jest.mocked(Date.now).mockReturnValue(now + 2);
  fireEvent.press(view.getByText('Unread'));
  expect(screen.queryByRole('button', { name: /Open.*Transaction created/ })).toBeNull();
  fireEvent.press(screen.getByLabelText('Go to Transactions Transaction created'));
  expect(router.push).toHaveBeenCalledWith('/(tabs)/transactions');
  expect(mockResolveOpen.mutate).not.toHaveBeenCalled();
});

it.each([
  ['en', 0, '0 notifications'],
  ['en', 1, '1 notification'],
  ['ar', 1, 'إشعار واحد'],
  ['ar', 2, 'عدد الإشعارات · 2'],
  ['ar', 13, 'عدد الإشعارات · 13']
] as const)('labels the confirmed total in %s for %d events', (locale, total, label) => {
  changeLocale(locale);
  mockUseNotifications.mockReturnValue({
    data: { items: total ? [notification()] : [], total },
    hasNextPage: total > 1
  });
  renderWithProviders(<NotificationCenterScreen />);
  expect(screen.getByText(label)).toBeTruthy();
});

it.each([
  [true, 1, 'Notifications loaded · 2'],
  [false, 1, '2 notifications'],
  [true, 159, '159 notifications']
] as const)('counts loaded pages without losing a known total (%s, %d)', (hasNextPage, total, label) => {
  const fetchNextPage = jest.fn();
  mockUseNotifications.mockReturnValue({
    data: {
      pages: [
        { items: [notification()], total, nextCursor: 'next' },
        { items: [notification({ id: 'second' })], total: 1, nextCursor: null }
      ],
      pageParams: [undefined, 'next']
    },
    hasNextPage,
    fetchNextPage
  });
  const view = renderWithProviders(<NotificationCenterScreen />);
  expect(view.getByText(label)).toBeOnTheScreen();
  fireEvent(view.UNSAFE_getByType(FlatList), 'endReached');
  if (hasNextPage) {
    expect(fetchNextPage).toHaveBeenCalledWith({ cancelRefetch: false });
  } else {
    expect(fetchNextPage).not.toHaveBeenCalled();
  }
});

it('does not start another page while the list is refreshing', () => {
  const fetchNextPage = jest.fn();
  mockUseNotifications.mockReturnValue({
    data: { pages: [{ items: [notification()], total: 1, nextCursor: 'next' }] },
    hasNextPage: true,
    isFetching: true,
    fetchNextPage
  });
  const view = renderWithProviders(<NotificationCenterScreen />);
  fireEvent(view.UNSAFE_getByType(FlatList), 'endReached');
  expect(fetchNextPage).not.toHaveBeenCalled();
});

it('shows notification filters before the first read without false counts or bulk writes', () => {
  mockUseNotifications.mockReturnValue({
    data: undefined,
    isLoading: true,
    isError: false,
    refetch: jest.fn()
  });
  mockUseUnreadNotificationCount.mockReturnValue({
    data: undefined,
    isLoading: true
  });
  const view = renderWithProviders(<NotificationCenterScreen />);
  try {
    expect(view.getByTestId('notification-center-header')).toBeOnTheScreen();
    expect(view.getByText('Unread')).toBeEnabled();
    fireEvent.press(view.getByText('Unread'));
    expect(mockUseNotifications).toHaveBeenLastCalledWith({ unreadOnly: true });
    const markAll = view.getByText('Mark all read');
    expect(markAll).toBeDisabled();
    fireEvent.press(markAll);
    expect(mockMarkAllRead.mutate).not.toHaveBeenCalled();
    expect(view.queryByText('No notifications yet')).toBeNull();
    expect(view.queryByText(/^0 /)).toBeNull();
  } finally {
    view.unmount();
  }
});

it.each(['ar', 'en'] as const)(
  'retains saved notification history with a refresh-failed caption in %s',
  (locale) => {
    changeLocale(locale);
    mockUseNotifications.mockReturnValue({
      data: {
        pages: [{ items: [notification()], total: 1, nextCursor: null }],
        pageParams: [undefined]
      },
      isLoading: false,
      isError: true,
      error: Error('offline'),
      dataUpdatedAt: now - 1000,
      isFetching: false
    });
    renderWithProviders(<NotificationCenterScreen />);
    expect(screen.getByText('Transaction created')).toBeTruthy();
    expect(
      screen.getByText(
        locale === 'ar'
          ? 'تعذّر التحديث. نعرض آخر بيانات مستلمة.'
          : 'Could not refresh. Showing last received data.'
      )
    ).toBeTruthy();
    expect(mockMarkRead.mutate).not.toHaveBeenCalled();
  }
);

it.each([
  ['planning.salary_daily_limit_crossed.v1', 'Daily limit 120 SAR', 'You spent 212 SAR'],
  ['account.credit_card_payment_due', 'استحقاق البطاقة', 'المستحق ١٢٣ ريال'],
  ['planning.obligation_due_soon.v1', 'Installment due', 'Remaining ۲۵۰ ریال']
])('masks cached %s copy and accessibility immediately when balances are hidden', (eventType, titleKey, bodyKey) => {
  mockUseNotifications.mockReturnValue({
    data: { items: [notification({ eventType, titleKey, bodyKey })], total: 1 },
    isError: true, error: Error('offline'), dataUpdatedAt: now
  });
  usePreferenceStore.setState({ hideBalances: false });
  const view = renderWithProviders(<NotificationCenterScreen />);
  try {
    expect(view.getByText(bodyKey)).toBeTruthy();
    act(() => usePreferenceStore.setState({ hideBalances: true }));
    expect(view.queryByText(bodyKey)).toBeNull();
    expect(view.queryByText('200 SAR')).toBeNull();
    if (titleKey.includes('120')) {
      expect(view.queryByText(titleKey)).toBeNull();
      expect(view.queryByLabelText(/120 SAR/)).toBeNull();
    }
    expect(view.getByText('Open Masarifi & Ratibi to review the latest update.')).toBeTruthy();
  } finally {
    view.unmount();
    usePreferenceStore.setState({ hideBalances: false });
  }
});

it('does not present an unavailable unread count as a confirmed zero', () => {
  mockUseUnreadNotificationCount.mockReturnValue({
    data: undefined,
    isError: true,
    error: Error('offline')
  });
  renderWithProviders(<NotificationCenterScreen />);
  expect(screen.getByText('—')).toBeTruthy();
});

it('withdraws denied history instead of showing a stale notification record', () => {
  mockUseNotifications.mockReturnValue({
    data: { items: [notification()], total: 1 },
    isLoading: false,
    isError: true,
    error: { code: 'forbidden' }
  });
  renderWithProviders(<NotificationCenterScreen />);
  expect(screen.queryByText('Transaction created')).toBeNull();
});

it('explains an unavailable online action without hiding saved history or claiming a successful open', () => {
  mockResolveOpen.isError = true;
  renderWithProviders(<NotificationCenterScreen />);
  expect(screen.getByText('Transaction created')).toBeTruthy();
  expect(
    screen.getByText(
      'This action could not be confirmed. Reconnect and refresh before trying again.'
    )
  ).toBeTruthy();
  expect(router.push).not.toHaveBeenCalled();
});

it('shows all eight views, unread count, date groups, and dense notification content', () => {
  renderWithProviders(<NotificationCenterScreen />);

  expect(screen.getByText('Notifications')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Notification preferences'));
  expect(router.push).toHaveBeenCalledWith('/notifications/preferences');
  expect(screen.getByLabelText(/All selected/)).toBeTruthy();
  expect(screen.queryByText('Transactions')).toBeNull();
  expect(screen.getByText('Unread')).toBeTruthy();
  fireEvent.press(screen.getByTestId('notification-type-picker'));
  [
    'Transactions',
    'Obligations',
    'Budgets',
    'Reports',
    'Assistant',
    'Security'
  ].forEach((view) => expect(screen.getByText(view)).toBeTruthy());
  fireEvent.press(screen.getByText('Security'));
  fireEvent.press(screen.getByTestId('notification-type-picker'));
  expect(screen.getByTestId('notification-category-security')).toHaveAccessibilityState({ selected: true });
  expect(screen.getByLabelText('Budgets')).toHaveAccessibilityState({ selected: false });
  fireEvent.press(screen.getByLabelText('Budgets'));
  expect(mockUseNotifications).toHaveBeenLastCalledWith({ category: 'budget' });
  expect(screen.getByLabelText('Unread notifications')).toBeTruthy();
  expect(screen.getByText('3')).toBeTruthy();
  expect(screen.getByText('2 notifications')).toBeTruthy();
  expect(
    screen
      .getAllByText(/^(Today|Transaction created|Earlier|Older alert)$/)
      .map((node) => node.props.children)
  ).toEqual(['Today', 'Transaction created', 'Earlier', 'Older alert']);

  [
    ['Unread', { unreadOnly: true }],
    ['Transactions', { category: 'transaction' }],
    ['Obligations', { category: 'obligation' }],
    ['Budgets', { category: 'budget' }],
    ['Reports', { category: 'report' }],
    ['Assistant', { category: 'assistant' }],
    ['Security', { category: 'security' }],
    ['All', {}]
  ].forEach(([label, query]) => {
    if (label !== 'Unread' && label !== 'All') {
      fireEvent.press(screen.getByTestId('notification-type-picker'));
    }
    fireEvent.press(screen.getByText(label as string));
    expect(mockUseNotifications).toHaveBeenLastCalledWith(query);
  });
});

it('reads the clock once and respects local midnight even for out-of-order events', () => {
  const today = new Date(now).setHours(0, 0, 0, 0);
  const tomorrow = new Date(today).setHours(24, 0, 0, 0);
  const events = [tomorrow, tomorrow - 1, today, today - 1].map((occurredAt, i) =>
    notification({ id: String(i), occurredAt })
  );
  const clock = jest.mocked(Date.now);
  clock.mockClear();
  const rows = buildNotificationCenterRows(events);
  expect(clock).toHaveBeenCalledTimes(1);
  expect(rows.flatMap(row => row.kind === 'group' ? [row.label] : [row.id])).toEqual([
    'Earlier', '0', 'Today', '1', '2', 'Earlier', '3'
  ]);
  expect(new Set(rows.map(row => row.id)).size).toBe(rows.length);
});

it('keeps dense notification rows grouped with stable unique keys', () => {
  const dense = Array.from({ length: 30 }, (_, index) =>
    notification({
      id: `notification-${index}`,
      titleKey: `Dense alert ${index}`,
      occurredAt: now - (index < 15 ? 0 : 86_400_000)
    })
  );

  mockUseNotifications.mockReturnValue({
    data: { items: dense, total: dense.length },
    isLoading: false,
    isError: false,
    refetch: jest.fn()
  });

  const rows = buildNotificationCenterRows(dense);
  expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
  expect(rows.filter((row) => row.kind === 'notification')).toHaveLength(30);
  expect(rows).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'notification-29' })])
  );

  renderWithProviders(<NotificationCenterScreen />);
  expect(screen.getByText('30 notifications')).toBeTruthy();
  expect(screen.getByText('Dense alert 0')).toBeTruthy();
});

it('shows a retryable service error while keeping all filters accessible', () => {
  const refetch = jest.fn();
  mockUseNotifications.mockReturnValueOnce({
    data: undefined,
    isError: true,
    error: new EngagementApiError('unavailable'),
    refetch
  });
  renderWithProviders(<NotificationCenterScreen />);

  expect(screen.getByText('Notifications are unavailable')).toBeTruthy();
  expect(screen.queryByText('Notifications are unavailable offline')).toBeNull();
  fireEvent.press(screen.getByText('Retry'));
  expect(refetch).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByText('Unread'));
  expect(mockUseNotifications).toHaveBeenLastCalledWith({ unreadOnly: true });
});

it('shows offline, sync, deleted-target, and expired-action recovery states without unsafe navigation', () => {
  mockUseNotifications.mockReturnValueOnce({
    data: undefined,
    isLoading: false,
    isError: true,
    error: new EngagementApiError('offline'),
    refetch: jest.fn()
  });
  const offline = renderWithProviders(<NotificationCenterScreen />);
  expect(
    screen.getByText('Notifications are unavailable offline')
  ).toBeTruthy();
  offline.unmount();

  mockUseNotifications.mockReturnValue({
    data: {
      items: [
        notification({ syncStatus: 'pending' }),
        notification({
          id: 'deleted',
          titleKey: 'Deleted target',
          target: null,
          safeFailure: 'unavailable'
        }),
        notification({
          id: 'retained-unavailable',
          titleKey: 'Unavailable retained',
          safeFailure: 'unavailable'
        }),
        notification({
          id: 'expired',
          titleKey: 'Expired action',
          availableActions: [
            { kind: 'view', expiresAt: now, sourceVersion: null }
          ]
        }),
        notification({
          id: 'no-view',
          titleKey: 'No view action',
          availableActions: [
            { kind: 'undo', expiresAt: now + 1_000, sourceVersion: 1 }
          ]
        }),
        notification({
          id: 'unsafe',
          titleKey: 'Unsafe id',
          target: { kind: 'transaction', transactionId: 'tx-1?amount=200' }
        })
      ],
      total: 6
    },
    isLoading: false,
    isError: false,
    refetch: jest.fn()
  });
  renderWithProviders(<NotificationCenterScreen />);

  expect(screen.getByLabelText('Sync pending')).toBeTruthy();
  expect(screen.getAllByLabelText('Unavailable').length).toBeGreaterThan(0);
  expect(screen.getByLabelText('Action expired')).toBeTruthy();
  for (const title of ['Deleted target', 'Unavailable retained', 'Expired action', 'No view action', 'Unsafe id']) {
    expect(screen.queryByLabelText(`Open ${title}`)).toBeNull();
    expect(screen.getByLabelText(`Go to Transactions ${title}`)).toBeEnabled();
  }
  expect(router.push).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('Go to Transactions Unsafe id'));
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith('/(tabs)/transactions');
  expect(mockResolveOpen.mutate).not.toHaveBeenCalled();
  expect(mockMarkRead.mutate).not.toHaveBeenCalled();
});

it('navigates only through typed targets, marks unread items read, and deletes only the notification after confirmation', () => {
  renderWithProviders(<NotificationCenterScreen />);

  fireEvent.press(screen.getByLabelText('Open Transaction created'));
  expect(router.push).toHaveBeenCalledWith('/transactions/tx-1');
  expect(mockMarkRead.mutate).toHaveBeenCalledWith({
    id: 'notification-1',
    read: true
  });
  expect(screen.getAllByText('****').length).toBeGreaterThan(0);
  fireEvent.press(screen.getAllByLabelText('Reveal value')[0]);
  expect(screen.getByText('200 SAR')).toBeTruthy();

  fireEvent.press(screen.getByLabelText('Delete Transaction created'));
  fireEvent.press(screen.getByLabelText('Delete notification'));
  expect(mockRemove.mutate).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'notification-1' })
  );
});

it.each([
  { kind: 'settings', key: 'security' },
  { kind: 'security', securityEventId: 'event-1' }
] as const)('routes security targets to Security Settings (%s)', target => {
  mockUseNotifications.mockReturnValue({
    data: {
      items: [
        notification({
          id: 'settings',
          titleKey: 'Security settings',
          target
        })
      ],
      total: 1
    },
    isLoading: false,
    isError: false,
    refetch: jest.fn()
  });

  mockResolveOpen.mutate.mockImplementation(
    (_id: string, options: { onSuccess: (value: NotificationEvent['target']) => void }) =>
      options.onSuccess(target)
  );

  renderWithProviders(<NotificationCenterScreen />);

  fireEvent.press(screen.getByLabelText('Open Security settings'));
  expect(router.push).toHaveBeenCalledWith('/security/settings');
});

it('opens a budget alert at its transaction view instead of a nonexistent detail route', () => {
  const target = { kind: 'budget' as const, budgetId: 'budget-1' };
  mockUseNotifications.mockReturnValue({
    data: {
      items: [
        notification({
          category: 'budget',
          titleKey: 'Budget threshold',
          target
        })
      ],
      total: 1
    },
    isLoading: false,
    isError: false,
    refetch: jest.fn()
  });
  mockResolveOpen.mutate.mockImplementation(
    (
      _id: string,
      options: { onSuccess: (value: NotificationEvent['target']) => void }
    ) => options.onSuccess(target)
  );

  renderWithProviders(<NotificationCenterScreen />);
  fireEvent.press(screen.getByLabelText('Open Budget threshold'));

  expect(router.push).toHaveBeenCalledWith('/budgets/transactions/budget-1');
  expect(mockMarkRead.mutate).toHaveBeenCalledWith({
    id: 'notification-1',
    read: true
  });
  expect(mockRemove.mutate).not.toHaveBeenCalled();
});

it('uses localized safe copy when an emitted notification key is missing', () => {
  mockUseNotifications.mockReturnValue({
    data: {
      items: [
        notification({
          titleKey: 'notifications.tracking.expense.review-required.title',
          bodyKey: 'notifications.tracking.expense.review-required.body'
        })
      ],
      total: 1
    },
    isLoading: false,
    isError: false,
    refetch: jest.fn()
  });

  renderWithProviders(<NotificationCenterScreen />);

  expect(screen.getByText('Financial update')).toBeTruthy();
  expect(
    screen.getByText('Open Masarifi & Ratibi to review the latest update.')
  ).toBeTruthy();
  expect(
    screen.queryByText('notifications.tracking.expense.review-required.title')
  ).toBeNull();
});

it.each(['ar', 'en'] as const)(
  'stacks the notification header at 200%% text in %s',
  (locale) => {
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(2);
    changeLocale(locale);
    renderWithProviders(<NotificationCenterScreen />);

    expect(screen.getByTestId('notification-center-header')).toHaveStyle({
      alignItems: 'stretch',
      flexDirection: 'column'
    });
  }
);

it('keeps one copy of overlapping alerts and retries a failed page only on request', () => {
  const fetchNextPage = jest.fn();
  mockUseNotifications.mockReturnValue({
    data: { pages: [{items: [notification()]}, {items: [notification()]}] },
    isFetchNextPageError: true, hasNextPage: true, fetchNextPage
  });
  const view = renderWithProviders(<NotificationCenterScreen />);
  expect(screen.getAllByText('Transaction created')).toHaveLength(1);
  fireEvent(view.UNSAFE_getByType(FlatList), 'endReached');
  expect(fetchNextPage).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Retry'));
  expect(fetchNextPage).toHaveBeenCalledWith({ cancelRefetch: false });
});

it('explains an unavailable destination without marking the notification read', () => {
  mockResolveOpen.mutate.mockImplementationOnce((_id, options) => options.onSuccess(null));
  renderWithProviders(<NotificationCenterScreen />);
  fireEvent.press(screen.getByLabelText('Open Transaction created'));
  expect(screen.getByText(messages.translate('notifications.center.linkUnavailable'))).toBeTruthy();
  expect(screen.queryByText(messages.translate('notifications.center.actionUnavailable'))).toBeNull();
  expect(router.push).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('Go to Transactions Transaction created'));
  expect(router.push).toHaveBeenCalledWith('/(tabs)/transactions');
  expect(mockMarkRead.mutate).not.toHaveBeenCalled();
});

it('resets revealed amounts on filter and privacy changes', () => {
  renderWithProviders(<NotificationCenterScreen />);
  fireEvent.press(screen.getAllByLabelText('Reveal value')[0]);
  expect(screen.getByText('200 SAR')).toBeTruthy();
  fireEvent.press(screen.getByText('Unread'));
  expect(screen.queryByText('200 SAR')).toBeNull();
  fireEvent.press(screen.getAllByLabelText('Reveal value')[0]);
  act(() => usePreferenceStore.setState({ hideBalances: true }));
  act(() => usePreferenceStore.setState({ hideBalances: false }));
  expect(screen.queryByText('200 SAR')).toBeNull();
});

it('identifies a category-wide read action and sends the selected scope', () => {
  renderWithProviders(<NotificationCenterScreen />);
  fireEvent.press(screen.getByTestId('notification-type-picker'));
  fireEvent.press(screen.getByText('Transactions'));
  fireEvent.press(screen.getByText('Mark this category as read'));
  expect(mockMarkAllRead.mutate).toHaveBeenCalledWith(expect.objectContaining({
    filter: { category: 'transaction' }
  }));
});

it('offers a way out of an empty unread view without offering a bulk update', () => {
  mockUseNotifications.mockReturnValue({ data: { items: [], total: 0 } });
  mockUseUnreadNotificationCount.mockReturnValue({ data: 0 });
  renderWithProviders(<NotificationCenterScreen />);
  fireEvent.press(screen.getByText('Unread'));
  expect(screen.getByText('No unread notifications')).toBeTruthy();
  expect(screen.getByText('Mark all read')).toBeDisabled();
  fireEvent.press(screen.getByRole('button', { name: 'Show all notifications' }));
  expect(mockUseNotifications).toHaveBeenLastCalledWith({});
});

it('hides a revealed amount after a short background transition', () => {
  const listeners: ((state: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, callback) => {
    if (type === 'change') listeners.push(callback as (state: AppStateStatus) => void);
    return { remove: jest.fn() };
  });
  renderWithProviders(
    <AppPrivacyGate lockAfterMs={60000}>
      <NotificationCenterScreen />
    </AppPrivacyGate>
  );
  fireEvent.press(screen.getAllByLabelText('Reveal value')[0]);
  expect(screen.getByText('200 SAR')).toBeTruthy();
  act(() => listeners.forEach(cb => cb('background')));
  expect(screen.queryByText('200 SAR')).toBeNull();
  act(() => listeners.forEach(cb => cb('active')));
  expect(screen.queryByText('200 SAR')).toBeNull();
});

it('marks just one expired notification read without navigating or clearing the category', () => {
  mockUseNotifications.mockReturnValue({
    data: { items: [
      notification({ availableActions: [{ kind: 'view', expiresAt: now, sourceVersion: null }] }),
      notification({ id: 'other', titleKey: 'Another transaction' }),
      notification({ id: 'read', titleKey: 'Already read', readAt: now })
    ], total: 3 }
  });
  renderWithProviders(<NotificationCenterScreen />);
  expect(screen.queryByLabelText('Mark as read Already read')).toBeNull();
  fireEvent.press(screen.getByLabelText('Mark as read Transaction created'));
  expect(mockMarkRead.mutate).toHaveBeenCalledTimes(1);
  expect(mockMarkRead.mutate).toHaveBeenCalledWith({ id: 'notification-1', read: true });
  expect(mockMarkAllRead.mutate).not.toHaveBeenCalled();
  expect(mockResolveOpen.mutate).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();
});

it('offers the Arabic budget list for a missing budget without using its old link', () => {
  changeLocale('ar');
  mockUseNotifications.mockReturnValue({
    data: { items: [notification({ target: null, category: 'budget' })], total: 1 }
  });
  renderWithProviders(<NotificationCenterScreen />);
  fireEvent.press(screen.getByText('الانتقال إلى الميزانيات'));
  expect(router.push).toHaveBeenCalledWith('/budgets');
  expect(mockMarkRead.mutate).not.toHaveBeenCalled();
});

it('keeps read actions available without offering an unsupported delete', () => {
  mockRemove.supported = false;
  renderWithProviders(<NotificationCenterScreen />);
  expect(screen.queryByLabelText('Delete Transaction created')).toBeNull();
  expect(screen.getByLabelText('Mark as read Transaction created')).toBeEnabled();
});

it('uses the localized message once for brand-only headings', () => {
  mockUseNotifications.mockReturnValue({
    data: {items: [notification({titleKey: 'مصاريفي', bodyKey: 'Update available'})], total: 1},
    isLoading: false,
    isError: false,
    refetch: jest.fn()
  });
  const view = renderWithProviders(<NotificationCenterScreen />);
  expect(view.queryByText('مصاريفي')).toBeNull();
  expect(view.getAllByText('Update available')).toHaveLength(1);
});
