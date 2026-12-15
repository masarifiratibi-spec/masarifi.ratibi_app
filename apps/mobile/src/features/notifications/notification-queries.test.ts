import React, { type PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  notifyManager,
  QueryClient,
  QueryClientProvider
} from '@tanstack/react-query';

import type { NotificationEvent } from '@/domain/notifications';
import { EngagementApiError } from '@/services/live/engagement-service';
import { assistantNotificationsService } from '@/services/mocks/assistant-notifications-service';
import { useAppShellStore } from '@/state/app-shell';

import {
  invalidateNotificationScopes,
  notificationKeys,
  notificationScopeToKey,
  useDeleteNotification,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotification,
  useNotifications,
  useResolveNotificationOpen,
  useUnreadNotificationCount
} from './notification-queries';

const notification: NotificationEvent = {
  id: 'notification.source.1',
  eventKey: 'event-1',
  category: 'transaction',
  eventType: 'created',
  titleKey: 'notification.title',
  bodyKey: 'notification.body',
  messageValues: {},
  sensitivity: 'protected',
  target: { kind: 'transaction', transactionId: 'tx-1' },
  availableActions: [],
  occurredAt: 1,
  readAt: null,
  deletedAt: null,
  phoneStatus: 'not_requested',
  syncStatus: 'synced',
  safeFailure: null
};
const originalSession = useAppShellStore.getState().session;

afterEach(() => {
  jest.restoreAllMocks();
  useAppShellStore.setState({ session: originalSession });
});

test('a late notification read for the previous owner never replaces the new owner’s result', async () => {
  const session = {
    status: 'authenticated' as const,
    userId: 'owner-a',
    method: 'google' as const,
    issuedAt: 1,
    expiresAt: 9999999999999,
    restoration: 'restored' as const
  };
  useAppShellStore.setState({ session });
  const { wrapper, client } = queryHarness();
  let release!: (value: NotificationEvent) => void;
  jest
    .spyOn(assistantNotificationsService, 'get')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    )
    .mockResolvedValue({ ...notification, titleKey: 'Owner B' });
  const hook = renderHook(() => useNotification(notification.id), { wrapper });
  await waitFor(() =>
    expect(assistantNotificationsService.get).toHaveBeenCalledTimes(1)
  );
  act(() =>
    useAppShellStore.setState({ session: { ...session, userId: 'owner-b' } })
  );
  await waitFor(() =>
    expect(hook.result.current.data?.titleKey).toBe('Owner B')
  );
  await act(async () => release({ ...notification, titleKey: 'Owner A' }));
  expect(hook.result.current.data?.titleKey).toBe('Owner B');
  hook.unmount();
  client.clear();
});

beforeAll(() => {
  notifyManager.setNotifyFunction((callback) => {
    act(callback);
  });
});

afterAll(() => {
  notifyManager.setNotifyFunction((callback) => {
    callback();
  });
});

test('keys list filters and pages separately from detail and unread count', () => {
  expect(notificationKeys.list()).toEqual(['notifications', 'list', {}]);
  expect(
    notificationKeys.list({ category: 'transaction', unreadOnly: true })
  ).toEqual([
    'notifications',
    'list',
    { category: 'transaction', unreadOnly: true }
  ]);
  expect(
    notificationKeys.list({
      category: 'transaction',
      unreadOnly: true,
      cursor: 'page-2',
      pageSize: 20
    })
  ).toEqual([
    'notifications',
    'list',
    {
      category: 'transaction',
      unreadOnly: true,
      cursor: 'page-2',
      pageSize: 20
    }
  ]);
  expect(notificationKeys.detail('notification-1')).toEqual([
    'notifications',
    'detail',
    'notification-1'
  ]);
  expect(notificationKeys.unread()).toEqual(['notifications', 'unread']);
});

test('invalidates only the requested notification list detail and unread caches', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity } }
  });
  const list = notificationKeys.list({
    category: 'transaction',
    unreadOnly: true,
    cursor: 'page-2',
    pageSize: 20
  });
  const detail = notificationKeys.detail('notification-1');
  const otherDetail = notificationKeys.detail('notification-2');
  const unread = notificationKeys.unread();
  client.setQueryData(list, { items: [] });
  client.setQueryData(detail, { id: 'notification-1' });
  client.setQueryData(otherDetail, { id: 'notification-2' });
  client.setQueryData(unread, 1);
  client.setQueryData(['core-finance', 'transactions'], { untouched: true });
  client.setQueryData(['reports', 'live'], { untouched: true });
  client.setQueryData(['support', 'tickets'], { untouched: true });

  const invalidate = jest.spyOn(client, 'invalidateQueries');
  await invalidateNotificationScopes(client, [
    'notifications.detail.notification-1',
    'notifications.list',
    'notifications.unread',
    'notifications.mark-read.notification-1',
    'notifications.mark-all.transaction',
    'notifications.delete.notification-1'
  ]);

  expect(invalidate).toHaveBeenCalledTimes(3);
  expect(client.getQueryState(list)?.isInvalidated).toBe(true);
  expect(client.getQueryState(detail)?.isInvalidated).toBe(true);
  expect(client.getQueryState(unread)?.isInvalidated).toBe(true);
  expect(client.getQueryState(otherDetail)?.isInvalidated).toBe(false);
  expect(client.getQueryData(['core-finance', 'transactions'])).toEqual({
    untouched: true
  });
  expect(client.getQueryData(['reports', 'live'])).toEqual({ untouched: true });
  expect(client.getQueryData(['support', 'tickets'])).toEqual({
    untouched: true
  });
});

test('maps mark-read, filtered mark-all, and delete mutations to notification-only invalidations', () => {
  expect(
    notificationScopeToKey('notifications.mark-read.notification.source.1')
  ).toEqual(['notifications', 'detail', 'notification.source.1']);
  expect(
    notificationScopeToKey('notifications.detail.notification.source.1')
  ).toEqual(['notifications', 'detail', 'notification.source.1']);
  expect(notificationScopeToKey('notifications.mark-all.transaction')).toEqual([
    'notifications',
    'list'
  ]);
  expect(
    notificationScopeToKey('notifications.delete.notification.source.1')
  ).toEqual(['notifications', 'detail', 'notification.source.1']);
  expect(notificationScopeToKey('notifications.unknown')).toBeNull();
  expect(notificationScopeToKey('reports.live')).toBeNull();
});

test.each([0, 159])('one list read supplies the global unread badge %i', async (unreadCount) => {
  const { wrapper, client } = queryHarness();
  const list = jest.spyOn(assistantNotificationsService, 'list').mockResolvedValue({
    items: [notification], nextCursor: null, total: 1, unreadCount
  });
  const hook = renderHook(() => {
    const pages = useNotifications({ category: 'transaction' });
    return useUnreadNotificationCount(pages);
  }, { wrapper });
  await waitFor(() => expect(hook.result.current.data).toBe(unreadCount));
  expect(list).toHaveBeenCalledTimes(1);
  hook.unmount();
  client.clear();
});

test('only falls back to a separate unread query for pages without a badge', async () => {
  const { wrapper, client } = queryHarness();
  const list = jest.spyOn(assistantNotificationsService, 'list')
    .mockResolvedValueOnce({ items: [], nextCursor: null, total: 0 })
    .mockResolvedValueOnce({ items: [], nextCursor: null, total: 23 });
  const hook = renderHook(() => useUnreadNotificationCount(useNotifications()), { wrapper });
  await waitFor(() => expect(hook.result.current.data).toBe(23));
  expect(list).toHaveBeenCalledTimes(2);
  expect(list).toHaveBeenLastCalledWith({ unreadOnly: true, pageSize: 1 });
  hook.unmount();
  client.clear();
});

test('denied lists cannot use cached unread counts or trigger a second read', async () => {
  const { wrapper, client } = queryHarness();
  const ownerId = useAppShellStore.getState().session?.userId ?? null;
  client.setQueryData([...notificationKeys.unread(), ownerId], 42);
  const list = jest.spyOn(assistantNotificationsService, 'list').mockRejectedValue({ status: 403 });
  const hook = renderHook(() => {
    const pages = useNotifications();
    const unread = useUnreadNotificationCount(pages);
    return { failed: pages.isError, value: unread.data };
  }, { wrapper });
  await waitFor(() => expect(hook.result.current.failed).toBe(true));
  expect(hook.result.current.value).toBeUndefined();
  expect(list).toHaveBeenCalledTimes(1);
  hook.unmount();
  client.clear();
});

test('wires list filter page detail and derived unread queries to the notification service', async () => {
  const { wrapper } = queryHarness();
  const input = {
    category: 'transaction' as const,
    unreadOnly: true,
    cursor: 'page-2',
    pageSize: 20
  };
  const list = jest
    .spyOn(assistantNotificationsService, 'list')
    .mockImplementation(async (query) =>
      query.pageSize === 1
        ? { items: [], nextCursor: null, total: 7 }
        : { items: [notification], nextCursor: 'page-3', total: 21 }
    );
  const get = jest
    .spyOn(assistantNotificationsService, 'get')
    .mockResolvedValue(notification);

  const listHook = renderHook(() => useNotifications(input), { wrapper });
  const detailHook = renderHook(() => useNotification(notification.id), {
    wrapper
  });
  const unreadHook = renderHook(() => useUnreadNotificationCount(), {
    wrapper
  });

  await waitFor(() => {
    expect(listHook.result.current.data?.pages[0]?.nextCursor).toBe('page-3');
    expect(detailHook.result.current.data).toEqual(notification);
    expect(unreadHook.result.current.data).toBe(7);
  });
  expect(list).toHaveBeenCalledWith(input);
  expect(list).toHaveBeenCalledWith({ unreadOnly: true, pageSize: 1 });
  expect(get).toHaveBeenCalledWith(notification.id);
});

test('wires mark-read filtered mark-all and delete mutations and invalidates their exact scopes', async () => {
  const { client, wrapper } = queryHarness();
  const listKey = notificationKeys.list({ category: 'transaction' });
  const detailKey = notificationKeys.detail(notification.id);
  const unreadKey = notificationKeys.unread();
  client.setQueryData(listKey, { items: [notification] });
  client.setQueryData(detailKey, notification);
  client.setQueryData(unreadKey, 1);

  const markRead = jest
    .spyOn(assistantNotificationsService, 'markRead')
    .mockResolvedValue({
      value: { ...notification, readAt: 10 },
      affectedScopes: [
        `notifications.detail.${notification.id}`,
        'notifications.list',
        'notifications.unread'
      ]
    });
  const markAll = jest
    .spyOn(assistantNotificationsService, 'markAllRead')
    .mockResolvedValue({
      value: 1,
      affectedScopes: [
        'notifications.list',
        'notifications.unread',
        'notifications.mark-all.transaction'
      ]
    });
  const remove = jest
    .spyOn(assistantNotificationsService, 'delete')
    .mockResolvedValue({
      value: { id: notification.id },
      affectedScopes: [
        `notifications.detail.${notification.id}`,
        'notifications.list',
        'notifications.unread'
      ]
    });

  const markReadHook = renderHook(() => useMarkNotificationRead(), { wrapper });
  const markAllHook = renderHook(() => useMarkAllNotificationsRead(), {
    wrapper
  });
  const deleteHook = renderHook(() => useDeleteNotification(), { wrapper });
  await act(async () => {
    await markReadHook.result.current.mutateAsync({
      id: notification.id,
      read: true
    });
    await markAllHook.result.current.mutateAsync({
      filter: { category: 'transaction' },
      operationId: 'mark-all-1'
    });
    await deleteHook.result.current.mutateAsync({
      id: notification.id,
      operationId: 'delete-1'
    });
  });

  expect(markRead).toHaveBeenCalledWith(notification.id, true);
  expect(markAll).toHaveBeenCalledWith(
    { category: 'transaction' },
    'mark-all-1'
  );
  expect(remove).toHaveBeenCalledWith(notification.id, 'delete-1');
  expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(unreadKey)?.isInvalidated).toBe(true);
});

test.each(['not_found', 'expired'] as const)('offers recovery on %s while opening an alert', async code => {
  const { wrapper } = queryHarness();
  jest.spyOn(assistantNotificationsService, 'resolveTarget').mockRejectedValue(new EngagementApiError(code));
  const hook = renderHook(() => useResolveNotificationOpen(), { wrapper });
  await act(async () => {
    await expect(hook.result.current.mutateAsync(notification.id)).resolves.toBeNull();
  });
});

test('retains transient errors when a notification link cannot be checked offline', async () => {
  const { wrapper } = queryHarness();
  const error = new EngagementApiError('offline');
  jest.spyOn(assistantNotificationsService, 'resolveTarget').mockRejectedValue(error);
  const hook = renderHook(() => useResolveNotificationOpen(), { wrapper });
  await act(async () => {
    await expect(hook.result.current.mutateAsync(notification.id)).rejects.toBe(error);
  });
});

function queryHarness() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { gcTime: Infinity, retry: false },
      mutations: { gcTime: Infinity, retry: false }
    }
  });
  const wrapper = ({ children }: PropsWithChildren) =>
    React.createElement(QueryClientProvider, { client }, children);
  return { client, wrapper };
}
