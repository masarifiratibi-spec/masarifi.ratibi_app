import React from 'react';
import { NavigationContext } from '@react-navigation/native';
import { AppState, Platform } from 'react-native';
import { router } from 'expo-router';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient } from '@tanstack/react-query';

import MoreRoute from '@app/(tabs)/more';
import { FoundationProviders } from '@/state/FoundationProviders';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import {
  authenticatedSession,
  signedOutSession
} from '@/test-utils/app-shell-fixtures';
import { financialPlanningService } from '@/services/financial-planning-service';
import { createLiveFinancialPlanningService } from '@/services/live/financial-planning-service';
import { registerLiveClerkBridge } from '@/services/live/auth-service';
import { localDateInTimeZone } from '@/domain/financial-period';
import { translate } from '@/localization/i18n';
import { SalaryOverviewScreen } from '@/features/salary/SalaryOverviewScreen';
import { ObligationOverviewScreen } from '@/features/obligations/ObligationOverviewScreen';
import { financialPlanningKeys } from './financial-planning-queries';
import { resetRuntimeIdentityData } from '@/storage/runtime-user-data-reset';
import { readRecoveryNetwork } from '@/services/platform/read-recovery-network';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { coreFinanceKeys } from '@/features/core-finance/core-finance-queries';
import { CategoryListScreen } from '@/features/categories/CategoryListScreen';
import { fixtureSalaryProfile } from '@/test-utils/financial-planning-fixtures';
import { fixtureCategories } from '@/test-utils/core-finance-fixtures';

jest.mock('@/services/financial-planning-service', () => ({
  financialPlanningService: {}
}));
jest.mock('@/services/platform/read-recovery-network', () => ({
  readRecoveryNetwork: { available: true, isOnline: jest.fn(async () => true) }
}));
// An empty native secure store returns null; Expo's automatic mock returns undefined.
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined)
}));
const mockFocusCycle = React.createContext(0);
jest.mock('expo-router', () => ({
  router: { prefetch: jest.fn(), push: jest.fn(), navigate: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (callback: () => void) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const cycle = React.useContext(mockFocusCycle);
    React.useEffect(callback, [callback, cycle]);
  }
}));

beforeEach(() => {
  jest
    .spyOn(coreFinanceService, 'listCategories')
    .mockResolvedValue(fixtureCategories);
  jest.mocked(readRecoveryNetwork.isOnline).mockResolvedValue(true);
  useAppShellStore.setState({ session: authenticatedSession });
  usePreferenceStore.setState({ timeZone: 'Asia/Riyadh', hydrated: true });
  registerLiveClerkBridge({
    getSession: async () => ({
      id: 'menu-session',
      userId: authenticatedSession.userId!,
      method: 'phone',
      issuedAt: 1,
      expiresAt: 9999999999999
    }),
    getToken: async () => 'fixture',
    startPhone: jest.fn(),
    verifyPhone: jest.fn(),
    resendPhone: jest.fn(),
    signInWithGoogle: jest.fn(),
    reverifyConflict: jest.fn(),
    signOut: jest.fn()
  });
});

afterEach(() => jest.restoreAllMocks());

it('prepares the category list while More remains usable and reuses it on entry', async () => {
  let release!: (value: typeof fixtureCategories) => void;
  jest.mocked(coreFinanceService.listCategories).mockReturnValue(
    new Promise((resolve) => {
      release = resolve;
    })
  );
  const h = fixture();
  const view = render(h.wrap(<MoreRoute />));
  try {
    expect(
      screen.getByLabelText(translate('coreFinance.action.categories'))
    ).toBeOnTheScreen();
    await waitFor(() =>
      expect(
        h.client.getQueryState(coreFinanceKeys.categories(true))?.fetchStatus
      ).toBe('fetching')
    );
    await act(async () => {
      release(fixtureCategories);
    });
    await waitFor(() =>
      expect(h.client.getQueryData(coreFinanceKeys.categories(true))).toEqual(
        fixtureCategories
      )
    );
    view.rerender(h.wrap(<CategoryListScreen />));
    expect(screen.getByText(fixtureCategories[0].labelAr)).toBeOnTheScreen();
    expect(
      screen.getByLabelText(translate('coreFinance.categories.search'))
    ).toBeEnabled();
  } finally {
    release?.(fixtureCategories);
    view.unmount();
    h.client.clear();
  }
});

it('does not publish a late category preload into the next owner scope', async () => {
  let release!: (value: typeof fixtureCategories) => void;
  jest.mocked(coreFinanceService.listCategories).mockReturnValue(
    new Promise((resolve) => {
      release = resolve;
    })
  );
  const h = fixture();
  const view = render(h.wrap(<MoreRoute />));
  try {
    await waitFor(() =>
      expect(
        h.client.getQueryState(coreFinanceKeys.categories(true))?.fetchStatus
      ).toBe('fetching')
    );
    await act(async () => {
      useAppShellStore.setState({ session: signedOutSession });
      await resetRuntimeIdentityData();
      release(fixtureCategories);
    });
    expect(
      h.client.getQueryData(coreFinanceKeys.categories(true))
    ).toBeUndefined();
  } finally {
    release?.(fixtureCategories);
    view.unmount();
    h.client.clear();
  }
});

it('opens both planning destinations offline on a first visit without requiring a server summary', async () => {
  jest.mocked(readRecoveryNetwork.isOnline).mockResolvedValue(false);
  const h = fixture();
  const view = render(h.wrap(<MoreRoute />));
  const today = localDateInTimeZone(Date.now(), 'Asia/Riyadh');
  try {
    await waitFor(() =>
      expect(
        h.client.getQueryState(
          financialPlanningKeys.salary(today, 'Asia/Riyadh')
        )?.status
      ).toBe('success')
    );
    view.rerender(h.wrap(<SalaryOverviewScreen />));
    expect(
      await screen.findByText(translate('planning.salary.offlineWithoutProfile'))
    ).toBeOnTheScreen();
    expect(screen.queryByText(translate('planning.state.error'))).toBeNull();
    expect(screen.queryByText(translate('planning.salary.setup'))).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
    view.rerender(h.wrap(<ObligationOverviewScreen />));
    expect(await screen.findByTestId('obligations-hero')).toBeOnTheScreen();
    expect(
      screen.getByText(translate('planning.state.offlineRead'))
    ).toBeOnTheScreen();
    expect(h.request).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    h.client.clear();
  }
});

it.each([true, false])('only prepares the Android overview while More stays visible (%s)', (stay) => {
  jest.useFakeTimers();
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.mocked(router.prefetch).mockClear();
  const current = AppState.currentState;
  const idle = global.requestIdleCallback;
  const cancel = global.cancelIdleCallback;
  global.cancelIdleCallback = jest.fn();
  AppState.currentState = 'active';
  global.requestIdleCallback = (callback) => {
    callback({ didTimeout: false, timeRemaining: () => 20 });
    return 1;
  };
  const h = fixture();
  const refresh = jest.spyOn(h.client, 'refetchQueries');
  const menu = (cycle: number) => h.wrap(
    <mockFocusCycle.Provider value={cycle}><MoreRoute /></mockFocusCycle.Provider>
  );
  const view = render(menu(0));
  try {
    expect(refresh).not.toHaveBeenCalled();
    expect(router.prefetch).not.toHaveBeenCalled();
    if (!stay) view.unmount();
    act(() => { jest.advanceTimersByTime(1000); });
    expect(refresh).toHaveBeenCalledTimes(stay ? 1 : 0);
    if (stay) expect(refresh).toHaveBeenCalledWith(
      { queryKey: ['settings', 'profile'], exact: true, type: 'active', stale: true },
      { cancelRefetch: false }
    );
    expect(jest.mocked(router.prefetch).mock.calls).toEqual(stay ? [['/accounts']] : []);
    act(() => { jest.advanceTimersByTime(1500); });
    expect(jest.mocked(router.prefetch).mock.calls).toEqual(stay ? [['/accounts'], ['/categories']] : []);
    act(() => { jest.advanceTimersByTime(4000); });
    expect(jest.mocked(router.prefetch).mock.calls).toEqual(
      stay ? [['/accounts'], ['/categories'], ['/budgets'], ['/salary'], ['/obligations']] : []
    );
    if (stay) {
      jest.mocked(router.prefetch).mockClear();
      fireEvent.press(screen.getByLabelText(translate('planning.salary.title')));
      expect(router.push).toHaveBeenLastCalledWith('/salary');
      view.rerender(menu(1));
      act(() => { jest.advanceTimersByTime(7000); });
      expect(jest.mocked(router.prefetch).mock.calls).toEqual([['/salary']]);
    }
  } finally {
    if (stay) view.unmount();
    AppState.currentState = current;
    global.requestIdleCallback = idle;
    global.cancelIdleCallback = cancel;
    h.client.clear();
    jest.useRealTimers();
  }
});

it('consumes each prepared index once and opens the same flat salary route', () => {
  jest.useFakeTimers();
  jest.replaceProperty(Platform, 'OS', 'android');
  const idle = global.requestIdleCallback;
  const cancel = global.cancelIdleCallback;
  const active = AppState.currentState;
  AppState.currentState = 'active';
  global.cancelIdleCallback = jest.fn();
  global.requestIdleCallback = (callback) => {
    callback({ didTimeout: false, timeRemaining: () => 20 });
    return 1;
  };
  const h = fixture();
  const stack = {
    getState: () => ({ type: 'stack', routeNames: ['accounts', 'categories', 'salary/index'] }),
    dispatch: jest.fn()
  };
  const tab = { getParent: () => stack, isFocused: () => true };
  const view = render(h.wrap(
    <NavigationContext.Provider value={tab as unknown as React.ContextType<typeof NavigationContext>}>
      <MoreRoute />
    </NavigationContext.Provider>
  ));
  try {
    act(() => { jest.advanceTimersByTime(5000); });
    const [accounts, categories, salary] = stack.dispatch.mock.calls.map(([action]) => action);
    expect(accounts.payload.params).not.toBe(categories.payload.params);
    for (const [prepared, name, label] of [
      [accounts, 'accounts', 'appShell.shell.accounts'],
      [categories, 'categories', 'coreFinance.action.categories']
    ] as const) {
      expect(prepared).toMatchObject({
        type: 'PRELOAD', payload: { name, params: { screen: 'index' } }
      });
      const button = screen.getByLabelText(translate(label));
      fireEvent.press(button);
      const pushed = stack.dispatch.mock.lastCall?.[0];
      expect(pushed).toMatchObject({ type: 'PUSH', payload: { name } });
      expect(pushed.payload.params).toBe(prepared.payload.params);
      fireEvent.press(button);
      expect(stack.dispatch.mock.lastCall?.[0].payload.params).not.toBe(prepared.payload.params);
    }
    expect(salary).toMatchObject({ type: 'PRELOAD', payload: { name: 'salary/index' } });
    fireEvent.press(screen.getByLabelText(translate('planning.salary.title')));
    expect(stack.dispatch.mock.lastCall?.[0]).toMatchObject({
      type: 'PUSH', payload: { name: 'salary/index', params: undefined }
    });
  } finally {
    view.unmount();
    AppState.currentState = active;
    global.requestIdleCallback = idle;
    global.cancelIdleCallback = cancel;
    h.client.clear();
    jest.useRealTimers();
  }
});

function fixture() {
  const server = { unavailable: false, pending: null as Promise<void> | null };
  const request = jest.fn(async (url: string | URL | Request) => {
    if (server.pending) await server.pending;
    if (server.unavailable)
      return new Response(JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }), {
        status: 503
      });
    return new Response(
      JSON.stringify(
        String(url).includes('/planning/summary')
          ? {
              period: '2026-10',
              dataState: 'empty',
              ledgerVersion: 0,
              salary: null,
              budgets: [],
              obligations: { payables: [], receivables: [] },
              savings: []
            }
          : { items: [], nextCursor: null }
      ),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  });
  Object.assign(
    financialPlanningService,
    createLiveFinancialPlanningService({
      baseUrl: 'https://inert.invalid',
      request
    })
  );
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, gcTime: Infinity }
    }
  });
  client.setQueryData(['settings', 'profile'], {
    name: 'Menu Owner',
    googleAccount: 'm***@example.test',
    email: 'menu@example.test',
    avatar: 'default',
    phone: null,
    country: 'SA',
    currency: 'SAR',
    timeZone: 'Asia/Riyadh',
    completion: [],
    version: 1
  });
  client.setQueryData(['assistant', 'consent'], { status: 'enabled' });
  client.setQueryData(['assistant', 'availability'], { status: 'available' });
  const wrap = (child: React.ReactNode) => (
    <FoundationProviders client={client}>{child}</FoundationProviders>
  );
  return { request, client, wrap, server };
}

it('prepares salary and obligations while the menu is visible, then opens each without a blocking read', async () => {
  const h = fixture();
  const view = render(h.wrap(<MoreRoute />));
  const today = localDateInTimeZone(Date.now(), 'Asia/Riyadh');
  try {
    await waitFor(() =>
      expect(
        h.client.getQueryData(
          financialPlanningKeys.salary(today, 'Asia/Riyadh')
        )
      ).toBeDefined()
    );
    await waitFor(() =>
      expect(
        h.client.getQueryData([
          ...financialPlanningKeys.obligations(),
          'overview'
        ])
      ).toBeDefined()
    );
    const requestsBeforeOpening = h.request.mock.calls.length;
    view.rerender(h.wrap(<SalaryOverviewScreen />));
    expect(screen.queryByText(translate('planning.state.loading'))).toBeNull();
    expect(
      screen.getByText(translate('planning.salary.setup'))
    ).toBeOnTheScreen();
    view.rerender(h.wrap(<ObligationOverviewScreen />));
    expect(screen.queryByText(translate('planning.state.loading'))).toBeNull();
    expect(screen.getByTestId('obligations-hero')).toBeOnTheScreen();
    expect(h.request.mock.calls).toHaveLength(requestsBeforeOpening);
  } finally {
    view.unmount();
    h.client.clear();
  }
});

it('does not start personal planning reads from the menu while signed out', async () => {
  useAppShellStore.setState({ session: signedOutSession });
  const h = fixture();
  const view = render(h.wrap(<MoreRoute />));
  try {
    await waitFor(() =>
      expect(
        screen.getByLabelText(translate('appShell.shell.profile'))
      ).toBeOnTheScreen()
    );
    expect(h.request).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    h.client.clear();
  }
});

it('retries a failed menu preload when the salary screen opens', async () => {
  const h = fixture();
  h.server.unavailable = true;
  const today = localDateInTimeZone(Date.now(), 'Asia/Riyadh');
  const key = financialPlanningKeys.salary(today, 'Asia/Riyadh');
  const view = render(h.wrap(<MoreRoute />));
  try {
    await waitFor(() =>
      expect(h.client.getQueryState(key)?.status).toBe('error')
    );
    h.server.unavailable = false;
    view.rerender(h.wrap(<SalaryOverviewScreen />));
    expect(
      await screen.findByText(translate('planning.salary.setup'))
    ).toBeOnTheScreen();
    expect(screen.queryByText(translate('planning.state.error'))).toBeNull();
  } finally {
    view.unmount();
    h.client.clear();
  }
});

it('refreshes a cached salary through the server and retries a temporary failure with one read', async () => {
  const h = fixture();
  const view = render(h.wrap(<SalaryOverviewScreen />));
  const today = localDateInTimeZone(Date.now(), 'Asia/Riyadh');
  const key = financialPlanningKeys.salary(today, 'Asia/Riyadh');
  try {
    await screen.findByText(translate('planning.salary.setup'));
    const initialReads = h.request.mock.calls.length;
    h.server.unavailable = true;
    await act(async () => { await h.client.refetchQueries({ queryKey: key, exact: true }); });
    await screen.findByText(translate('coreFinance.state.refreshFailedSnapshot'));
    expect(h.request).toHaveBeenCalledTimes(initialReads + 1);
    h.server.unavailable = false;
    fireEvent.press(screen.getByText(translate('planning.action.retry')));
    await waitFor(() => {
      expect(h.client.getQueryState(key)?.status).toBe('success');
      expect(screen.queryByText(translate('coreFinance.state.refreshFailedSnapshot'))).toBeNull();
    });
    expect(h.request).toHaveBeenCalledTimes(initialReads + 2);
  } finally {
    view.unmount();
    h.client.clear();
  }
});

it('checks the summary again after an offline salary read even with a warm online snapshot', async () => {
  const h = fixture();
  const view = render(h.wrap(<SalaryOverviewScreen />));
  const today = localDateInTimeZone(Date.now(), 'Asia/Riyadh');
  const key = financialPlanningKeys.salary(today, 'Asia/Riyadh');
  try {
    await screen.findByText(translate('planning.salary.setup'));
    const initialReads = h.request.mock.calls.length;
    jest.mocked(readRecoveryNetwork.isOnline).mockResolvedValue(false);
    await act(async () => { await h.client.refetchQueries({ queryKey: key, exact: true }); });
    await screen.findByText(translate('planning.salary.offlineWithoutProfile'));
    expect(h.request).toHaveBeenCalledTimes(initialReads);
    jest.mocked(readRecoveryNetwork.isOnline).mockResolvedValue(true);
    h.server.unavailable = true;
    fireEvent.press(screen.getByText(translate('planning.action.retry')));
    await screen.findByText(translate('planning.state.error'));
    expect(screen.queryByText(translate('planning.salary.offlineWithoutProfile'))).toBeNull();
    h.server.unavailable = false;
    fireEvent.press(screen.getByText(translate('planning.action.retry')));
    await screen.findByText(translate('planning.salary.setup'));
    expect(h.request).toHaveBeenCalledTimes(initialReads + 2);
  } finally {
    view.unmount();
    h.client.clear();
  }
});

it.each([400, 401, 403, 503])('reports HTTP %s on first salary read and recovers on retry', async (status) => {
  const h = fixture();
  h.request.mockResolvedValueOnce(new Response('{}', { status }));
  const view = render(h.wrap(<SalaryOverviewScreen />));
  try {
    await screen.findByText(translate('planning.state.error'));
    expect(screen.queryByText(translate('planning.salary.editSettings'))).toBeNull();
    expect(screen.queryByText(translate('planning.salary.setup'))).toBeNull();
    expect(screen.queryByText('—')).toBeNull();
    fireEvent.press(screen.getByText(translate('planning.action.retry')));
    await screen.findByText(translate('planning.salary.setup'));
    expect(h.request).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
    h.client.clear();
  }
});

it('discards a late menu preload when the authenticated identity is reset', async () => {
  const h = fixture();
  let release!: () => void;
  h.server.pending = new Promise((resolve) => {
    release = resolve;
  });
  const view = render(h.wrap(<MoreRoute />));
  try {
    await waitFor(() => expect(h.request).toHaveBeenCalled());
    await act(async () => {
      useAppShellStore.setState({ session: signedOutSession });
      await resetRuntimeIdentityData();
      release();
    });
    expect(
      h.client
        .getQueriesData({ queryKey: ['planning'] })
        .every(([, data]) => data === undefined)
    ).toBe(true);
  } finally {
    release();
    view.unmount();
    h.client.clear();
  }
});

it('loads the configured monthly totals on More and reuses them for the first salary render', async () => {
  const h = fixture();
  const profile = { ...fixtureSalaryProfile, frequency: 'monthly' as const };
  const snapshot = financialPlanningService.getPlanningSnapshot!;
  jest.spyOn(financialPlanningService, 'getPlanningSnapshot').mockImplementation(async (input, context) => {
    const result = await snapshot(input, context);
    return { ...result, salary: { ...result.salary, profileId: profile.id } };
  });
  jest.spyOn(financialPlanningService, 'getSalaryProfile').mockResolvedValue(profile);
  const ledger = jest.spyOn(coreFinanceService, 'listTransactions').mockResolvedValue({ items: [], nextCursor: null });
  const receipts = jest.spyOn(financialPlanningService, 'readSalaryReceipts').mockResolvedValue({ expectedDates: [], receipts: [] });
  const view = render(h.wrap(<MoreRoute />));
  try {
    await waitFor(() => expect(h.client.getQueriesData({ queryKey: ['planning', 'monthly-salary'] })[0]?.[1]).toMatchObject({
      remaining: { value: { minorUnits: profile.expectedAmountMinor } }
    }));
    view.rerender(h.wrap(<SalaryOverviewScreen />));
    expect(screen.getAllByText(/12,000.00.*SAR/).length).toBeGreaterThan(0);
    expect(ledger).toHaveBeenCalledTimes(1);
    expect(receipts).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    h.client.clear();
  }
});
