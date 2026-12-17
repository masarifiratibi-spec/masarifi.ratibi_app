import { authenticatedSession } from '@/test-utils/app-shell-fixtures';
import React, { type PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  notifyManager,
  onlineManager,
  QueryClient,
  QueryClientProvider
} from '@tanstack/react-query';

import { createNotificationPreferences } from '@/domain/notifications';
import { assistantNotificationsService } from '@/services/mocks/assistant-notifications-service';
import { phoneNotificationService } from '@/services/platform/phone-notification-service';
import { useAppShellStore } from '@/state/app-shell';

import {
  notificationPreferenceKeys,
  prefetchNotificationPreferences,
  readDeviceNotificationStatus,
  useNotificationPermission,
  useOpenNotificationSettings,
  useNotificationPreferences,
  useRefreshNotificationPermission,
  useRequestNotificationPermission,
  useSaveNotificationPreferences
} from './notification-preferences-queries';

const preferences = {
  ...createNotificationPreferences(1),
  version: 3,
  phoneEnabled: true
};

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

afterEach(() => {
  jest.restoreAllMocks();
});

it('loads preferences and saves with expected version and policy projection invalidation', async () => {
  const { client, wrapper } = queryHarness();
  const getPreferences = jest
    .spyOn(assistantNotificationsService, 'getPreferences')
    .mockResolvedValue(preferences);
  const savePreferences = jest
    .spyOn(assistantNotificationsService, 'savePreferences')
    .mockResolvedValue({
      value: { ...preferences, version: 4, phoneEnabled: false },
      affectedScopes: [
        'notifications.preferences',
        'notifications.list',
        'notifications.unread'
      ]
    });
  client.setQueryData(notificationPreferenceKeys.policyProjection(), {
    stale: false
  });
  client.setQueryData(['notifications', 'list'], { stale: false });

  const query = renderHook(() => useNotificationPreferences(), { wrapper });
  await waitFor(() => expect(query.result.current.data?.version).toBe(3));

  const mutation = renderHook(() => useSaveNotificationPreferences(), {
    wrapper
  });
  await act(async () => {
    await mutation.result.current.mutateAsync({
      input: { ...preferences, phoneEnabled: false },
      expectedVersion: 3,
      operationId: 'save-preferences-1'
    });
  });

  await waitFor(() => expect(getPreferences).toHaveBeenCalledTimes(2));
  expect(savePreferences).toHaveBeenCalledWith(
    { ...preferences, phoneEnabled: false },
    3,
    'save-preferences-1'
  );
  expect(
    client.getQueryState(notificationPreferenceKeys.policyProjection())
      ?.isInvalidated
  ).toBe(true);
  expect(client.getQueryState(['notifications', 'list'])?.isInvalidated).toBe(
    true
  );
});

it('refreshes the owner version after a conflicting save before a user retries', async () => {
  const { wrapper } = queryHarness();
  jest.spyOn(assistantNotificationsService, 'getPreferences')
    .mockResolvedValueOnce(preferences)
    .mockResolvedValue({ ...preferences, version: 4 });
  jest.spyOn(assistantNotificationsService, 'savePreferences')
    .mockRejectedValueOnce(new Error('conflict'));
  const query = renderHook(() => useNotificationPreferences(), { wrapper });
  const mutation = renderHook(() => useSaveNotificationPreferences(), { wrapper });
  await waitFor(() => expect(query.result.current.data?.version).toBe(3));
  await act(async () => {
    await expect(mutation.result.current.mutateAsync({
      input: preferences, expectedVersion: 3, operationId: 'conflicting-save'
    })).rejects.toThrow('conflict');
  });
  await waitFor(() => expect(query.result.current.data?.version).toBe(4));
});
it('refreshes and requests real permission state through explicit mutations', async () => {
  const { client, wrapper } = queryHarness();
  client.setQueryData(notificationPreferenceKeys.preferences(), preferences);
  const refreshPermission = jest
    .spyOn(assistantNotificationsService, 'refreshPermission')
    .mockResolvedValue('denied');
  const requestPermission = jest
    .spyOn(assistantNotificationsService, 'requestPermissionAfterEducation')
    .mockResolvedValue('granted');

  const refresh = renderHook(() => useRefreshNotificationPermission(), {
    wrapper
  });
  const request = renderHook(() => useRequestNotificationPermission(), {
    wrapper
  });

  await act(async () => {
    expect(await refresh.result.current.mutateAsync()).toBe('denied');
    expect(await request.result.current.mutateAsync()).toBe('granted');
  });

  expect(refreshPermission).toHaveBeenCalledTimes(1);
  expect(requestPermission).toHaveBeenCalledTimes(1);
  expect(
    client.getQueryState(notificationPreferenceKeys.preferences())
      ?.isInvalidated
  ).toBe(true);
});

it('reads OS permission and refreshes it after permission actions', async () => {
  const { wrapper } = queryHarness();
  const getPermission = jest
    .spyOn(phoneNotificationService, 'getPermission')
    .mockResolvedValueOnce('denied')
    .mockResolvedValue('granted');
  const openSystemSettings = jest
    .spyOn(phoneNotificationService, 'openSystemSettings')
    .mockResolvedValue();

  const permission = renderHook(() => useNotificationPermission(), { wrapper });
  await waitFor(() => expect(permission.result.current.data).toBe('denied'));

  const settings = renderHook(() => useOpenNotificationSettings(), { wrapper });
  await act(async () => {
    await settings.result.current.mutateAsync();
  });

  await waitFor(() => expect(permission.result.current.data).toBe('granted'));
  expect(openSystemSettings).toHaveBeenCalledTimes(1);
  expect(getPermission).toHaveBeenCalledTimes(2);
});

it('preserves cached preferences after a save conflict', async () => {
  const { client, wrapper } = queryHarness();
  client.setQueryData(notificationPreferenceKeys.preferences(), preferences);
  jest
    .spyOn(assistantNotificationsService, 'savePreferences')
    .mockRejectedValue(new Error('conflict'));

  const mutation = renderHook(() => useSaveNotificationPreferences(), {
    wrapper
  });
  await expect(
    mutation.result.current.mutateAsync({
      input: { ...preferences, phoneEnabled: false },
      expectedVersion: 2,
      operationId: 'conflict'
    })
  ).rejects.toThrow('conflict');

  expect(client.getQueryData(notificationPreferenceKeys.preferences())).toEqual(
    preferences
  );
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

it('does not publish a delayed mutation into the next account query cache', async () => {
  const originalSession = useAppShellStore.getState().session;
  useAppShellStore.setState({
    session: { status: 'authenticated', userId: 'owner-a' } as never
  });
  const { client, wrapper } = queryHarness();
  let finish!: (value: {
    value: typeof preferences;
    affectedScopes: string[];
  }) => void;
  jest
    .spyOn(assistantNotificationsService, 'savePreferences')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
  try {
    const mutation = renderHook(() => useSaveNotificationPreferences(), {
      wrapper
    });
    const pending = mutation.result.current.mutateAsync({
      input: preferences,
      expectedVersion: 3,
      operationId: 'owner-a'
    });
    const rejection = expect(pending).rejects.toThrow('session_changed');
    await waitFor(() => expect(finish).toBeDefined());
    act(() =>
      useAppShellStore.setState({
        session: { status: 'authenticated', userId: 'owner-b' } as never
      })
    );
    await act(async () => {
      finish({ value: preferences, affectedScopes: [] });
      await rejection;
    });
    expect(
      client.getQueryData(notificationPreferenceKeys.preferences('owner-b'))
    ).toBeUndefined();
    mutation.unmount();
  } finally {
    client.clear();
    useAppShellStore.setState({ session: originalSession });
  }
});

it('rejects an offline edit from the previous account when connectivity resumes', async () => {
  const originalSession = useAppShellStore.getState().session;
  useAppShellStore.setState({
    session: { status: 'authenticated', userId: 'owner-a' } as never
  });
  const { client, wrapper } = queryHarness();
  const save = jest
    .spyOn(assistantNotificationsService, 'savePreferences')
    .mockResolvedValue({ value: preferences, affectedScopes: [] });
  onlineManager.setOnline(false);
  const mutation = renderHook(() => useSaveNotificationPreferences(), {
    wrapper
  });
  try {
    const pending = mutation.result.current.mutateAsync({
      input: preferences,
      expectedVersion: 3,
      operationId: 'offline-owner-a'
    });
    const rejection = expect(pending).rejects.toThrow('session_changed');
    await waitFor(() => expect(mutation.result.current.isPaused).toBe(true));
    act(() =>
      useAppShellStore.setState({
        session: { status: 'authenticated', userId: 'owner-b' } as never
      })
    );
    await act(async () => {
      onlineManager.setOnline(true);
      await rejection;
    });
    expect(save).not.toHaveBeenCalled();
  } finally {
    mutation.unmount();
    client.clear();
    onlineManager.setOnline(true);
    useAppShellStore.setState({ session: originalSession });
  }
});

describe('this phone status', () => {
  const service = assistantNotificationsService as {
    ensureDeviceRegistration?: () => Promise<string>;
  };
  afterEach(() => {
    delete service.ensureDeviceRegistration;
  });

  it.each([
    ['unavailable', undefined, 'unsupported'],
    ['not_requested', undefined, 'not_requested'],
    ['permanently_denied', undefined, 'permanently_denied'],
    ['granted', 'granted', 'registered'],
    ['granted', 'unavailable', 'registration_failed'],
    ['granted', 'throws', 'registration_failed']
  ] as const)(
    'maps OS %s and registration %s to %s',
    async (permission, registration, expected) => {
      jest
        .spyOn(phoneNotificationService, 'getPermission')
        .mockResolvedValue(permission);
      const ensure = jest.fn(async () => {
        if (registration === 'throws') throw new Error('network');
        return registration ?? 'granted';
      });
      service.ensureDeviceRegistration = ensure;

      await expect(readDeviceNotificationStatus()).resolves.toBe(expected);
      expect(ensure).toHaveBeenCalledTimes(permission === 'granted' ? 1 : 0);
    }
  );
});

it('reuses prepared preferences without reading or registering the device', async () => {
  const before = useAppShellStore.getState().session;
  const { client, wrapper } = queryHarness();
  useAppShellStore.setState({ session: authenticatedSession });
  const get = jest.spyOn(assistantNotificationsService, 'getPreferences').mockResolvedValue(preferences);
  const phone = jest.spyOn(phoneNotificationService, 'getPermission');
  try {
    client.setQueryDefaults(notificationPreferenceKeys.preferences(authenticatedSession.userId), { staleTime: Infinity });
    await prefetchNotificationPreferences(client, authenticatedSession.userId!);
    const hook = renderHook(() => useNotificationPreferences(), { wrapper });
    expect(hook.result.current.data).toEqual(preferences);
    hook.unmount();
    expect(get).toHaveBeenCalledTimes(1);
    expect(phone).not.toHaveBeenCalled();
  } finally {
    client.clear();
    useAppShellStore.setState({ session: before });
  }
});
