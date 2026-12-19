import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { emptyTransactionFilters, matchesFilters } from '@/domain/core-finance';
import { todayPeriod } from '@/features/filters/date-period';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import type { HomeTodayActivity } from '@/services/contracts/core-finance-service';
import { usePreferenceStore } from '@/state/preferences';

export function useHomeTodayActivity(accountId: string | null) {
  const client = useQueryClient();
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const [now, setNow] = useState(Date.now);
  const period = useMemo(
    () => todayPeriod(now, { timeZone, monthStartDay: 1 }),
    [now, timeZone]
  );
  const filters = useMemo(
    () => ({
      ...emptyTransactionFilters,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      accountIds: accountId ? [accountId] : []
    }),
    [period.periodStart, period.periodEnd, accountId]
  );
  const cachedDay = () => {
    if (!accountId) return;
    const state = client.getQueryState<HomeTodayActivity[]>([
      'core-finance',
      'transactions',
      'home-today',
      timeZone,
      { ...filters, accountIds: [] }
    ]);
    return state?.status === 'success' && !state.isInvalidated
      ? state
      : undefined;
  };
  const queryKey = useMemo(
    () => ['core-finance', 'transactions', 'home-today', timeZone, filters] as const,
    [filters, timeZone]
  );
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      coreFinanceService.getHomeTodayActivity(filters, signal),
    initialData: () =>
      cachedDay()?.data?.filter((row) =>
        matchesFilters(row.transaction, filters)
      ),
    initialDataUpdatedAt: () => cachedDay()?.dataUpdatedAt,
    staleTime: 0,
    refetchOnMount: 'always'
  });
  const { refetch } = query;
  const mountedFocus = useRef(false);
  const activeKey = useRef(queryKey);
  activeKey.current = queryKey;
  const currentPeriod = useRef(period);
  currentPeriod.current = period;
  const reconcileDay = useCallback(() => {
    const nextNow = Date.now();
    // These inclusive boundaries already account for local midnight and DST.
    const { periodStart, periodEnd } = currentPeriod.current;
    if (nextNow >= periodStart && nextNow <= periodEnd) return false;
    setNow(nextNow);
    return true;
  }, []);
  const refresh = useCallback(() => {
    // A new day changes the key and fetches itself; never restart yesterday.
    // Within the same day, refreshing needs no extra date-state render.
    if (!reconcileDay()) void refetch({ cancelRefetch: false });
  }, [refetch, reconcileDay]);
  useFocusEffect(
    useCallback(() => {
      // refetchOnMount already owns the initial visit.
      if (!mountedFocus.current) {
        mountedFocus.current = true;
        reconcileDay();
        return;
      }
      if (reconcileDay()) return;
      // Keep the current snapshot visible during Android navigation. Missing,
      // failed and invalidated reads still refresh immediately. A changed
      // account or day owns its own fetch and must not inherit this timer.
      if (Platform.OS === 'android') {
        const key = activeKey.current;
        const snapshot = client.getQueryState(key);
        if (snapshot?.status === 'success' && !snapshot.isInvalidated) {
          const timer = setTimeout(() => {
            if (activeKey.current === key && client.getQueryState(key)?.dataUpdatedAt === snapshot.dataUpdatedAt)
              refresh();
          }, 200);
          return () => clearTimeout(timer);
        }
      }
      void refetch({ cancelRefetch: false });
    }, [client, refetch, refresh, reconcileDay])
  );
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => listener.remove();
  }, [refresh]);
  useEffect(() => {
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.max(1, period.periodEnd + 1 - Date.now())
    );
    return () => clearTimeout(timer);
  }, [period.periodEnd]);
  return query;
}
