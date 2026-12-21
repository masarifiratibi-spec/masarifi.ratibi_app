import React, { type PropsWithChildren } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { buildFinancialReport, money, resolveReportPeriod } from '@/domain/reports';
import { reportsService } from '@/services/reports-service';
import { useAppShellStore } from '@/state/app-shell';
import { reportKeys, useReport } from './report-queries';

jest.mock('@/services/reports-service', () => ({ reportsService: { getReport: jest.fn() } }));
const input = { kind: 'monthly' as const, anchorDate: '2026-10-29' as const, timeZone: 'Asia/Riyadh', currencyCode: 'SAR', accountIds: ['account-A'] };
const report = buildFinancialReport({ period: resolveReportPeriod({ ...input, now: Date.now() }), transactions: [], categories: [], currencyCode: 'SAR' });
const local = { ...report, dataState: 'offline' as const, localData: { pendingSyncCount: 0, excludedCount: 0, empty: true } };
const owner = (userId: string) => ({ userId, status: 'authenticated' as const, restoration: 'restored' as const, method: 'google' as const, issuedAt: 1, expiresAt: 9999999999999 });
function setup(cached?: typeof report, focused = true) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  if (cached) client.setQueryData(reportKeys.live(input, 'owner-A'), cached);
  return { client, ...renderHook(({ active }: { active: boolean }) => {
    const { data, isError } = useReport(input, active);
    return { data, isError };
  }, { wrapper, initialProps: { active: focused } }) };
}
beforeAll(() => notifyManager.setNotifyFunction(callback => act(callback)));
afterAll(() => notifyManager.setNotifyFunction(callback => callback()));
beforeEach(() => { jest.mocked(reportsService.getReport).mockReset(); useAppShellStore.setState({ session: owner('owner-A') }); });
afterEach(() => { cleanup(); jest.useRealTimers(); useAppShellStore.setState({ session: null }); });

test('reopening a cached month reads the latest total without switching periods', async () => {
  const monthly = (minorUnits: number) => ({
    ...report,
    summary: {
      ...report.summary,
      expense: { status: 'available' as const, value: money(minorUnits, 'SAR') }
    }
  });
  const cached = monthly(9434);
  const latest = monthly(10134);
  jest.mocked(reportsService.getReport).mockResolvedValue(latest);
  const view = setup(cached);
  try {
    expect(view.result.current.data).toEqual(cached);
    await waitFor(() => expect(view.result.current.data).toEqual(latest));
    view.rerender({ active: true });
    expect(reportsService.getReport).toHaveBeenCalledTimes(1);
    expect(jest.mocked(reportsService.getReport).mock.calls[0]?.[0]).toEqual(input);
  } finally {
    view.unmount();
    view.client.clear();
  }
});

test('rechecks a retained tab once on return without refreshing on each render', async () => {
  const latest = { ...report, summary: { ...report.summary, expense: { status: 'available' as const, value: money(10134, 'SAR') } } };
  jest.mocked(reportsService.getReport).mockResolvedValueOnce(report).mockResolvedValue(latest);
  const view = setup();
  try {
    await waitFor(() => expect(view.result.current.data).toEqual(report));
    view.rerender({ active: false });
    expect(reportsService.getReport).toHaveBeenCalledTimes(1);
    view.rerender({ active: true });
    await waitFor(() => expect(view.result.current.data).toEqual(latest));
    view.rerender({ active: true });
    expect(reportsService.getReport).toHaveBeenCalledTimes(2);
    expect(jest.mocked(reportsService.getReport).mock.calls[1]?.[0]).toEqual(input);
  } finally {
    view.unmount();
    view.client.clear();
  }
});

test('a read started before leaving cannot replace the newer amount on return', async () => {
  let complete!: (value: typeof report) => void;
  const pending = new Promise<typeof report>((resolve) => { complete = resolve; });
  jest.mocked(reportsService.getReport).mockReturnValueOnce(pending).mockResolvedValue(report);
  const view = setup();
  try {
    expect(reportsService.getReport).toHaveBeenCalledTimes(1);
    view.rerender({ active: false });
    view.rerender({ active: true });
    await act(async () => { complete(local); await pending; });
    await waitFor(() => expect(view.result.current.data).toEqual(report));
    expect(reportsService.getReport).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
    view.client.clear();
  }
});

test('preloading the inactive tab waits for focus to read the month', async () => {
  jest.mocked(reportsService.getReport).mockResolvedValue(report);
  const view = setup(undefined, false);
  try {
    expect(reportsService.getReport).not.toHaveBeenCalled();
    view.rerender({ active: true });
    await waitFor(() => expect(view.result.current.data).toEqual(report));
    expect(reportsService.getReport).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    view.client.clear();
  }
});

test('automatically replaces the local projection with the recovered server read without changing the selected scope', async () => {
  jest.useFakeTimers();
  let online = false;
  jest.mocked(reportsService.getReport).mockImplementation(async () => online ? report : local);
  const view = setup();
  await waitFor(() => expect(view.result.current.data?.dataState).toBe('offline'));
  online = true;
  await act(async () => { await jest.advanceTimersByTimeAsync(10_000); });
  await waitFor(() => expect(view.result.current.data?.dataState).toBe(report.dataState));
  expect(jest.mocked(reportsService.getReport).mock.calls.every(([query]) => JSON.stringify(query) === JSON.stringify(input))).toBe(true);
  view.unmount(); view.client.clear();
});

test('retains the last valid report on a failed refresh and never reuses it for another owner', async () => {
  jest.mocked(reportsService.getReport).mockResolvedValue(local);
  const view = setup();
  await waitFor(() => expect(view.result.current.data).toEqual(local));
  jest.mocked(reportsService.getReport).mockRejectedValue(Error('service unavailable'));
  await act(async () => { await view.client.refetchQueries({ queryKey: ['reports'] }); });
  await waitFor(() => expect(view.result.current.isError).toBe(true));
  expect(view.result.current.data).toEqual(local);
  act(() => useAppShellStore.setState({ session: owner('owner-B') }));
  await waitFor(() => expect(view.result.current.isError).toBe(true));
  expect(view.result.current.data).toBeUndefined();
  view.unmount(); view.client.clear();
});
