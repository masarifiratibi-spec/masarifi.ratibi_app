import { useSyncExternalStore } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient
} from '@tanstack/react-query';

import type {
  MockFinancialEventInput,
  TrackingMode
} from '@/domain/automatic-tracking';
import { automaticTrackingService } from '@/services/automatic-tracking-service';
import {
  getAutomaticTrackingSyncState,
  subscribeAutomaticTrackingSyncState
} from '@/services/automatic-tracking-coordinator';
import { createTrackingPermissionService } from '@/services/platform/tracking-permission-service';
import { bankNotificationService } from '@/services/platform/bank-notification-service';
import { trackingSourcePreferences } from '@/services/tracking-source-preferences';
import {
  automaticTrackingKeys,
  automaticTrackingReadKey
} from '@/state/automatic-tracking-view-state';
import { useAppShellStore } from '@/state/app-shell';
import {
  captureTrackingAdmission,
  useTrackingAdmission
} from '@/state/tracking-admission';
import { TrackingError } from '@/services/contracts/automatic-tracking-service';
import { withReadContext } from '@/services/live/read-context';
import { listPendingReviews } from './pending-reviews';

function assertTrackingReadOwner(ownerId: string | null) {
  if ((useAppShellStore.getState().session?.userId ?? null) !== ownerId)
    throw new TrackingError('permission_required');
}

export async function prefetchTrackingKeywords(
  client: QueryClient,
  ownerId: string
) {
  if (
    !useTrackingAdmission.getState().ready ||
    useAppShellStore.getState().session?.userId !== ownerId
  )
    return;
  await client.prefetchQuery({
    queryKey: automaticTrackingReadKey(
      automaticTrackingKeys.keywords(),
      ownerId
    ),
    queryFn: () =>
      withReadContext(undefined, async () => {
        const assertAdmission = captureTrackingAdmission(ownerId);
        assertTrackingReadOwner(ownerId);
        const rules = await automaticTrackingService.listKeywordRules();
        assertAdmission();
        assertTrackingReadOwner(ownerId);
        return rules;
      })
  });
}

function useTrackingRead<T>({
  queryKey,
  queryFn,
  enabled = true,
  refetchOnMount
}: {
  queryKey: readonly unknown[];
  queryFn: () => Promise<T>;
  enabled?: boolean;
  refetchOnMount?: 'always';
}) {
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  const admitted = useTrackingAdmission((state) => state.ready);
  return useQuery({
    queryKey: automaticTrackingReadKey(queryKey, ownerId),
    enabled: enabled && admitted,
    refetchOnMount,
    queryFn: () =>
      withReadContext(undefined, async () => {
        assertTrackingReadOwner(ownerId);
        const assertAdmission = captureTrackingAdmission(ownerId ?? undefined);
        const data = await queryFn();
        assertTrackingReadOwner(ownerId);
        assertAdmission();
        return data;
      })
  });
}

export function useSmsHistoryProgress(ownerId: string | null, runId: string | undefined, found: number) {
  const admitted = useTrackingAdmission(state => state.ready);
  return useQuery({
    queryKey: automaticTrackingReadKey(['tracking', 'sms-history', runId], ownerId),
    enabled: Boolean(admitted && ownerId && runId && automaticTrackingService.smsHistoryProgress),
    queryFn: () => automaticTrackingService.smsHistoryProgress!(ownerId!, runId!),
    refetchInterval: query => (query.state.data?.processed ?? 0) < found ? 10_000 : false
  });
}

export function useTrackingStatus() {
  return useTrackingRead({
    queryKey: automaticTrackingKeys.status,
    queryFn: () =>
      withReadContext(undefined, async () => {
        const [status, permission, notificationAccess, sources] =
          await Promise.all([
            automaticTrackingService.getStatus(),
            createTrackingPermissionService().getState(),
            bankNotificationService.getAccessState(),
            trackingSourcePreferences.load()
          ]);
        if (status.platform !== 'android') return status;
        const sourceGranted =
          permission.status === 'granted' || notificationAccess === 'granted';
        const sourcesUnavailable =
          permission.status === 'unavailable' &&
          notificationAccess === 'unavailable';
        return {
          ...status,
          permissionStatus: sourceGranted
            ? ('granted' as const)
            : permission.status === 'unavailable'
              ? notificationAccess
              : permission.status,
          smsPermissionStatus: permission.status,
          notificationAccessStatus: notificationAccess,
          smsTrackingEnabled: sources.smsEnabled,
          notificationTrackingEnabled: sources.notificationEnabled,
          serviceState: sourcesUnavailable
            ? ('unavailable' as const)
            : status.serviceState
        };
      }),
    refetchOnMount: 'always'
  });
}

export function useAutomaticTrackingSyncState() {
  return useSyncExternalStore(
    subscribeAutomaticTrackingSyncState,
    getAutomaticTrackingSyncState,
    getAutomaticTrackingSyncState
  );
}

export function useTrackingHistory() {
  return useTrackingRead({
    queryKey: automaticTrackingKeys.history(),
    queryFn: () => automaticTrackingService.listHistory()
  });
}

export function useReviewItems() {
  return usePendingReviews(automaticTrackingKeys.review(), { allowPartial: true });
}

export function useIosPendingReviewItems() {
  return usePendingReviews(
    automaticTrackingKeys.review({ status: 'pending', pageScope: 'all' }),
    { refetchOnMount: 'always' }
  );
}

// Only compare against a pending event already loaded by this owner's queue.
export function useCachedDuplicateReview(eventId?: string) {
  const queue = usePendingReviews(automaticTrackingKeys.review(), { allowPartial: true, enabled: false });
  const ios = usePendingReviews(
    automaticTrackingKeys.review({ status: 'pending', pageScope: 'all' }),
    { enabled: false }
  );
  if (!eventId) return undefined;
  const sources = [queue, ios].sort((a, b) => b.dataUpdatedAt - a.dataUpdatedAt);
  for (const source of sources) {
    if (source.isError) continue;
    const match = source.data?.items.find(item => item.detectedEventId === eventId);
    if (match) return match.status === 'pending' ? match : undefined;
  }
  return undefined;
}

function usePendingReviews(
  queryKey: readonly unknown[],
  { allowPartial, refetchOnMount, enabled }: { allowPartial?: boolean; refetchOnMount?: 'always'; enabled?: boolean }
) {
  return useTrackingRead({
    queryKey,
    enabled,
    refetchOnMount,
    queryFn: () => {
      const owner = useAppShellStore.getState().session?.userId ?? null;
      const assertAdmission = captureTrackingAdmission(owner ?? undefined);
      return listPendingReviews({
        allowPartial,
        list: (query) => automaticTrackingService.listReviewItems(query),
        assertCurrent: () => {
          assertAdmission();
          assertTrackingReadOwner(owner);
        }
      });
    }
  });
}

export function useReviewItem(id: string) {
  return useTrackingRead({
    queryKey: automaticTrackingKeys.reviewItem(id),
    queryFn: () => automaticTrackingService.getReviewItem(id),
    enabled: Boolean(id)
  });
}

export function useDuplicateCandidate(id: string) {
  return useTrackingRead({
    queryKey: automaticTrackingKeys.duplicate(id),
    queryFn: () => automaticTrackingService.getDuplicate(id),
    enabled: Boolean(id)
  });
}

export function useDuplicateCandidates() {
  return useTrackingRead({
    queryKey: automaticTrackingKeys.duplicates(),
    queryFn: () => automaticTrackingService.listDuplicates()
  });
}

export function useKeywordRules() {
  return useTrackingRead({
    queryKey: automaticTrackingKeys.keywords(),
    queryFn: () => automaticTrackingService.listKeywordRules()
  });
}

export function useSenderRules(search = '') {
  return useTrackingRead({
    queryKey: automaticTrackingKeys.senders({ search }),
    queryFn: () => automaticTrackingService.listSenderRules({ search })
  });
}

export function useTrackingMutation<TVariables, TResult>(
  mutationFn: (
    variables: TVariables
  ) => Promise<{ value: TResult; affectedScopes: readonly string[] }>
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async (result) => {
      await invalidateTrackingScopes(client, result.affectedScopes);
    }
  });
}

export function useProcessMockEvent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: MockFinancialEventInput) =>
      automaticTrackingService.processMockEvent(input),
    onSuccess: async (result) => {
      await invalidateTrackingScopes(client, result.affectedScopes);
    }
  });
}

export function useSetTrackingMode() {
  return useTrackingMutation((mode: TrackingMode) =>
    automaticTrackingService.setMode(mode).then((value) => ({
      value,
      affectedScopes: ['tracking.status']
    }))
  );
}

export function scopeToKey(scope: string): readonly unknown[] {
  const [, kind, id] = scope.split('.');
  if (scope.startsWith('tracking.status')) return automaticTrackingKeys.status;
  if (scope.startsWith('tracking.history'))
    return automaticTrackingKeys.history();
  if (scope.startsWith('tracking.review'))
    return automaticTrackingKeys.review();
  if (scope.startsWith('tracking.keywords'))
    return automaticTrackingKeys.keywords();
  if (scope.startsWith('tracking.senders'))
    return automaticTrackingKeys.senders();
  if (scope.startsWith('home')) return ['core-finance', 'home'];
  if (scope.startsWith('transactions.detail') && kind === 'detail' && id)
    return ['core-finance', 'transaction', id];
  if (scope.startsWith('transactions')) return ['core-finance', 'transactions'];
  return ['automatic-tracking'];
}

export async function invalidateTrackingScopes(
  client: QueryClient,
  scopes: readonly string[]
): Promise<void> {
  const keys = scopes.map(scopeToKey);
  // Processing can be complete even while the owner still has open reviews.
  if (scopes.some((scope) => scope === 'tracking.reviews' || scope === 'tracking.duplicates'))
    keys.push(['tracking', 'sms-history']);
  await Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}
