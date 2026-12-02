import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { NotificationPreferencesInput } from '@/domain/notifications';
import { notificationService } from '@/services/engagement-service';
import { phoneNotificationService } from '@/services/platform/phone-notification-service';
import { withReadContext } from '@/services/live/read-context';
import { invalidateNotificationScopes } from './notification-queries';

export const notificationPreferenceKeys = {
  preferences: () => ['notifications', 'preferences'] as const,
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
    queryFn: () => withReadContext(undefined, () => phoneNotificationService.getPermission())
  });
}

export function useNotificationPreferences() {
  return useQuery({
    queryKey: notificationPreferenceKeys.preferences(),
    queryFn: () => notificationService.getPreferences()
  });
}

export function useSaveNotificationPreferences() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      input,
      expectedVersion,
      operationId
    }: {
      input: NotificationPreferencesInput;
      expectedVersion: number;
      operationId: string;
    }) =>
      notificationService.savePreferences(
        input,
        expectedVersion,
        operationId
      ),
    onSuccess: async (result) => {
      // Show the saved matrix at once so instant switches do not flicker back
      // while the refetch runs.
      client.setQueryData(notificationPreferenceKeys.preferences(), result.value);
      await invalidatePreferences(client, result.affectedScopes);
    }
  });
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
    client.invalidateQueries({ queryKey: notificationPermissionKeys.permission() }),
    client.invalidateQueries({ queryKey: notificationPermissionKeys.deviceStatus() })
  ]);
}

async function invalidatePreferences(
  client: ReturnType<typeof useQueryClient>,
  affectedScopes: readonly string[] = []
) {
  await Promise.all([
    client.invalidateQueries({ queryKey: notificationPreferenceKeys.preferences() }),
    client.invalidateQueries({ queryKey: notificationPreferenceKeys.policyProjection() }),
    invalidateNotificationScopes(client, affectedScopes)
  ]);
}
