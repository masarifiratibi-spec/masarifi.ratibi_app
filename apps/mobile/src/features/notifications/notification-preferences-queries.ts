import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { NotificationPreferencesInput } from '@/domain/notifications';
import { notificationService } from '@/services/engagement-service';
import { phoneNotificationService } from '@/services/platform/phone-notification-service';
import { withReadContext } from '@/services/live/read-context';
import { invalidateNotificationScopes } from './notification-queries';
import { useAppShellStore } from '@/state/app-shell';

export function currentNotificationPreferenceOwner() {
  return useAppShellStore.getState().session?.userId ?? null;
}

function preferenceIdentity(
  state: ReturnType<typeof useAppShellStore.getState>
) {
  return JSON.stringify([
    state.session?.userId,
    state.session?.issuedAt,
    state.session?.status,
    state.logoutQuiescingOwnerId
  ]);
}

type SavePreferenceInput = {
  input: NotificationPreferencesInput;
  expectedVersion: number;
  operationId: string;
};

export const notificationPreferenceKeys = {
  preferences: (owner = currentNotificationPreferenceOwner()) =>
    ['notifications', 'preferences', owner] as const,
  policyProjection: () => ['notifications', 'policy-projection'] as const
};

export const notificationPermissionKeys = {
  permission: () => ['notifications', 'os-permission'] as const,
  deviceStatus: () => ['notifications', 'device-status'] as const
};

export type DeviceNotificationStatus =
  | 'unsupported'
  | 'not_requested'
  | 'denied'
  | 'permanently_denied'
  | 'registered'
  | 'registration_failed';

// Reports what this phone can really receive: the OS permission first, then
// whether the signed-in account has this phone registered for push.
export async function readDeviceNotificationStatus(): Promise<DeviceNotificationStatus> {
  const permission = await phoneNotificationService.getPermission();
  if (permission === 'unavailable') return 'unsupported';
  if (permission !== 'granted') return permission;
  if (!notificationService.ensureDeviceRegistration) return 'registered';
  try {
    const registered = await notificationService.ensureDeviceRegistration();
    if (registered === 'granted') return 'registered';
    if (registered === 'unavailable') return 'registration_failed';
    return registered;
  } catch {
    return 'registration_failed';
  }
}

export function useDeviceNotificationStatus() {
  return useQuery({
    queryKey: notificationPermissionKeys.deviceStatus(),
    queryFn: readDeviceNotificationStatus,
    retry: false
  });
}

export function useNotificationPermission() {
  return useQuery({
    queryKey: notificationPermissionKeys.permission(),
    queryFn: () =>
      withReadContext(undefined, () => phoneNotificationService.getPermission())
  });
}

function preferenceOptions(owner: string | null) {
  return {
    queryKey: notificationPreferenceKeys.preferences(owner),
    queryFn: async () => {
      if (currentNotificationPreferenceOwner() !== owner)
        throw new Error('session_changed');
      const value = await notificationService.getPreferences();
      if (currentNotificationPreferenceOwner() !== owner)
        throw new Error('session_changed');
      return value;
    }
  };
}

export function prefetchNotificationPreferences(client: QueryClient, owner: string) {
  return client.prefetchQuery(preferenceOptions(owner));
}

export function useNotificationPreferences() {
  const owner = useAppShellStore((state) => state.session?.userId ?? null);
  return useQuery(preferenceOptions(owner));
}

export function useSaveNotificationPreferences() {
  const client = useQueryClient();
  const owner = useAppShellStore((state) => state.session?.userId ?? null);
  const identity = useAppShellStore(preferenceIdentity);
  const mutation = useMutation({
    mutationFn: async ({
      input,
      expectedVersion,
      operationId,
      identity: submittedIdentity
    }: SavePreferenceInput & { owner: string | null; identity: string }) => {
      if (preferenceIdentity(useAppShellStore.getState()) !== submittedIdentity)
        throw new Error('session_changed');
      const result = await notificationService.savePreferences(
        input,
        expectedVersion,
        operationId
      );
      if (preferenceIdentity(useAppShellStore.getState()) !== submittedIdentity)
        throw new Error('session_changed');
      return result;
    },
    onError: async (error, submitted) => {
      if (error.message === 'conflict' &&
          preferenceIdentity(useAppShellStore.getState()) === submitted.identity) {
        await client.invalidateQueries({
          queryKey: notificationPreferenceKeys.preferences(submitted.owner),
          exact: true
        });
      }
    },
    onSuccess: async (result, submitted) => {
      if (
        preferenceIdentity(useAppShellStore.getState()) !== submitted.identity
      )
        return;
      // Show the saved matrix at once so instant switches do not flicker back
      // while the refetch runs.
      client.setQueryData(
        notificationPreferenceKeys.preferences(submitted.owner),
        result.value
      );
      await invalidatePreferences(client, result.affectedScopes);
    }
  });
  // TanStack can replace mutation options while an offline mutation is paused.
  // Immutable variables retain the identity that originated the edit.
  return {
    ...mutation,
    mutate: (
      input: SavePreferenceInput,
      options?: Parameters<typeof mutation.mutate>[1]
    ) => mutation.mutate({ ...input, owner, identity }, options),
    mutateAsync: (
      input: SavePreferenceInput,
      options?: Parameters<typeof mutation.mutateAsync>[1]
    ) => mutation.mutateAsync({ ...input, owner, identity }, options)
  };
}

export function useRefreshNotificationPermission() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => notificationService.refreshPermission(),
    onSuccess: () => invalidatePreferences(client)
  });
}

export function useRequestNotificationPermission() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => notificationService.requestPermissionAfterEducation(),
    onSettled: async () => {
      await Promise.all([
        invalidatePreferences(client),
        invalidateDeviceStatus(client)
      ]);
    }
  });
}

export function useOpenNotificationSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => phoneNotificationService.openSystemSettings(),
    onSuccess: () => invalidateDeviceStatus(client)
  });
}

export function invalidateDeviceStatus(
  client: ReturnType<typeof useQueryClient>
) {
  return Promise.all([
    client.invalidateQueries({
      queryKey: notificationPermissionKeys.permission()
    }),
    client.invalidateQueries({
      queryKey: notificationPermissionKeys.deviceStatus()
    })
  ]);
}

async function invalidatePreferences(
  client: ReturnType<typeof useQueryClient>,
  affectedScopes: readonly string[] = []
) {
  await Promise.all([
    client.invalidateQueries({
      queryKey: notificationPreferenceKeys.preferences()
    }),
    client.invalidateQueries({
      queryKey: notificationPreferenceKeys.policyProjection()
    }),
    invalidateNotificationScopes(client, affectedScopes)
  ]);
}
