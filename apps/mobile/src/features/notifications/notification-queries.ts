import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient
} from '@tanstack/react-query';

import type { NotificationListQuery } from '@/domain/notifications';
import { isAuthoritativeReadDenial } from '@/services/read-snapshot';
import { EngagementApiError } from '@/services/live/engagement-service';
import { notificationService } from '@/services/engagement-service';
import { useAppShellStore } from '@/state/app-shell';

export const notificationKeys = {
  list: (input: NotificationListQuery = {}) =>
    ['notifications', 'list', input] as const,
  detail: (id: string) => ['notifications', 'detail', id] as const,
  unread: () => ['notifications', 'unread'] as const
};

export function useNotifications(input: NotificationListQuery = {}) {
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  return useInfiniteQuery({
    queryKey: [...notificationKeys.list(input), ownerId],
    initialPageParam: input.cursor,
    queryFn: ({ pageParam }) =>
      notificationService.list({ ...input, cursor: pageParam }),
    getNextPageParam: (page) => page.nextCursor ?? undefined
  });
}

export function useResolveNotificationOpen() {
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        const target = await notificationService.resolveTarget(id);
        if (
          (target.status !== 'exact' && target.status !== 'fallback') ||
          !target.target
        )
          return null;
        const action = await notificationService.revalidateAction(id, 'view');
        return action.status === 'available' ? action.target : null;
      } catch (error) {
        if (
          error instanceof EngagementApiError &&
          (error.code === 'not_found' || error.code === 'expired')
        ) return null;
        throw error;
      }
    }
  });
}

export function useNotification(id: string) {
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  return useQuery({
    queryKey: [...notificationKeys.detail(id), ownerId],
    queryFn: () => notificationService.get(id),
    enabled: Boolean(id)
  });
}

export function useUnreadNotificationCount(
  list?: ReturnType<typeof useNotifications>
) {
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  const denied = list?.isError && isAuthoritativeReadDenial(list.error);
  // Every live page carries the owner's global count, even under a category filter.
  const count = list?.data?.pages.at(-1)?.unreadCount;
  const fallback = useQuery({
    enabled: !denied && !list?.isPending && count === undefined,
    queryKey: [...notificationKeys.unread(), ownerId],
    queryFn: async () =>
      (await notificationService.list({ unreadOnly: true, pageSize: 1 })).total
  });
  if (denied || list?.isPending)
    return { data: undefined, isError: Boolean(denied), error: list.error };
  if (count !== undefined)
    return { data: count, isError: false, error: null };
  return fallback;
}

export function useMarkNotificationRead() {
  return useNotificationMutation(
    ({ id, read }: { id: string; read: boolean }) =>
      notificationService.markRead(id, read)
  );
}

export function useMarkAllNotificationsRead() {
  return useNotificationMutation(
    ({
      filter,
      operationId
    }: {
      filter: NotificationListQuery;
      operationId: string;
    }) => notificationService.markAllRead(filter, operationId)
  );
}

export function useDeleteNotification() {
  const mutation = useNotificationMutation(
    ({ id, operationId }: { id: string; operationId: string }) =>
      notificationService.delete(id, operationId)
  );
  return { ...mutation, supported: notificationService.supportsDelete === true };
}

export function useNotificationMutation<TVariables, TResult>(
  mutationFn: (
    variables: TVariables
  ) => Promise<{ value: TResult; affectedScopes: readonly string[] }>
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (result) =>
      invalidateNotificationScopes(client, result.affectedScopes)
  });
}

export function notificationScopeToKey(
  scope: string
): readonly unknown[] | null {
  if (
    scope === 'notifications.list' ||
    scope.startsWith('notifications.mark-all')
  )
    return ['notifications', 'list'];
  if (scope === 'notifications.unread') return notificationKeys.unread();
  for (const prefix of [
    'notifications.detail.',
    'notifications.mark-read.',
    'notifications.delete.',
    'notifications.action.'
  ]) {
    if (scope.startsWith(prefix) && scope.length > prefix.length)
      return notificationKeys.detail(scope.slice(prefix.length));
  }
  return null;
}

export async function invalidateNotificationScopes(
  client: QueryClient,
  scopes: readonly string[]
): Promise<void> {
  // A mutation can return both an operation scope and the resource it changed.
  const keys = new Map<string, readonly unknown[]>();
  for (const scope of scopes) {
    const key = notificationScopeToKey(scope);
    if (key) keys.set(JSON.stringify(key), key);
  }
  await Promise.all(
    Array.from(keys.values(), (queryKey) => client.invalidateQueries({ queryKey }))
  );
}
