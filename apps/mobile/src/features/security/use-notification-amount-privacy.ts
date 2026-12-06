import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { isFixtureModeEnabled } from '@/config/demo-mode';
import { readNotificationAmountPrivacy, updateNotificationAmountPrivacy } from '@/services/live/auth-service';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';

type Patch = Parameters<typeof updateNotificationAmountPrivacy>[1];

export function useNotificationAmountPrivacy(readSettings = false) {
  const owner = useAppShellStore(s => s.session?.status === 'authenticated' ? s.session.userId : null);
  const liveOwner = isFixtureModeEnabled() ? null : owner;
  const localHide = usePreferenceStore(s => s.hideBalances);
  const client = useQueryClient();
  const queryKey = ['notification-amount-privacy', liveOwner] as const;
  const settings = useQuery({
    queryKey, enabled: Boolean(liveOwner && readSettings), staleTime: 0,
    queryFn: () => readNotificationAmountPrivacy(liveOwner!)
  });
  useEffect(() => {
    if (liveOwner && readSettings && settings.data?.hideBalances === true &&
        useAppShellStore.getState().session?.userId === liveOwner && !usePreferenceStore.getState().hideBalances)
      usePreferenceStore.getState().toggleHideBalances();
  }, [liveOwner, readSettings, settings.data?.hideBalances]);

  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: async (patch: Patch) => {
      if (!liveOwner || useAppShellStore.getState().session?.userId !== liveOwner)
        throw new Error('Notification preference owner changed');
      if (patch.hideAmountsOnLockScreen === false && usePreferenceStore.getState().hideBalances)
        throw new Error('Balances are hidden');
      return updateNotificationAmountPrivacy(liveOwner, patch, randomUUID());
    },
    onSuccess: (confirmed, patch) => {
      if (useAppShellStore.getState().session?.userId !== liveOwner) return;
      client.setQueryData(queryKey, confirmed);
      if (patch.hideAmountsOnLockScreen === undefined && patch.hideBalances === false && confirmed.hideBalances === false && usePreferenceStore.getState().hideBalances)
        usePreferenceStore.getState().toggleHideBalances();
    },
    onError: () => {
      if (liveOwner && readSettings && useAppShellStore.getState().session?.userId === liveOwner)
        void settings.refetch();
    }
  });

  const setBalancesHidden = (hidden: boolean) => {
    // Immediately mask cached data. Reveal only once the account write is acknowledged.
    if ((hidden || !liveOwner) && usePreferenceStore.getState().hideBalances !== hidden)
      usePreferenceStore.getState().toggleHideBalances();
    if (liveOwner) mutation.mutate({ hideBalances: hidden });
  };
  const balancesHidden = localHide || settings.data?.hideBalances === true;
  const lockScreenAllowed = settings.data?.hideAmountsOnLockScreen === false;
  return {
    liveOwner, balancesHidden, lockScreenAllowed, settings, mutation, setBalancesHidden,
    setLockScreenAllowed: (allowed: boolean) => {
      if (allowed && (balancesHidden || !settings.isSuccess)) return;
      mutation.mutate(allowed ? { hideBalances: false, hideAmountsOnLockScreen: false } : { hideAmountsOnLockScreen: true });
    }
  };
}
