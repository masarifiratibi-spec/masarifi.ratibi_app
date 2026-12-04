import React from 'react';
import { QueryClient } from '@tanstack/react-query';
import { FoundationProviders } from '@/state/FoundationProviders';
import { act, render, waitFor } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { changeLocale, translate } from '@/localization/i18n';
import { createMockReportsService } from '@/services/mocks/reports-service';
import { createSeededFinancialPlanningService } from '@/services/mocks/financial-planning-service';
import { createSeededCoreFinanceService } from '@/services/mocks/core-finance-service';
import { emptyTransactionFilters } from '@/domain/core-finance';
import * as reportQueries from './report-queries';
import * as planningQueries from '@/features/financial-planning/financial-planning-queries';
import * as coreQueries from '@/features/core-finance/core-finance-queries';
import * as reportDate from './useReportAnchorDate';
import { buildFinancialPeriod, localDateInTimeZone } from '@/domain/financial-period';
import { usePreferenceStore } from '@/state/preferences';
import { within } from '@testing-library/react-native';
import { ReportsScreen } from './ReportsScreen';
import { BudgetTransactionsScreen } from '@/features/budgets/BudgetTransactionsScreen';
import { financialPlanningService } from '@/services/financial-planning-service';
import { coreFinanceService } from '@/services/mocks/core-finance-service';

afterEach(() => jest.restoreAllMocks());
const snapshot = (data: unknown, isError = true) => ({
  data,
  isError,
  error: isError ? Error('offline') : null,
  isPending: false,
  isLoading: false,
  isFetching: false,
  dataUpdatedAt: 100,
  refetch: jest.fn()
});

it.each(['ar', 'en'] as const)(
  'keeps a saved report trend readable with a stale caption after refresh failure in %s',
  async (locale) => {
    changeLocale(locale);
    const report = await createMockReportsService().getReport({
      kind: 'monthly',
      anchorDate: '2026-01-15',
      currencyCode: 'SAR',
      timeZone: 'Asia/Riyadh',
      monthStartDay: 1
    });
    jest
      .spyOn(reportQueries, 'useReport')
      .mockReturnValue(snapshot(report, false) as never);
    jest.spyOn(reportQueries, 'useNetWorthTrend').mockReturnValue(
      snapshot([
        { at: Date.UTC(2026, 0, 1), minorUnits: 10000 },
        { at: Date.UTC(2026, 0, 15), minorUnits: 12000 }
      ]) as never
    );
    const view = renderWithProviders(<ReportsScreen />);
    expect(view.getByTestId('reports-trend-dates')).toBeTruthy();
    expect(view.queryByText(translate('reports.state.error'))).toBeNull();
    expect(
      view.getByText(translate('coreFinance.state.refreshFailedSnapshot'))
    ).toBeTruthy();
    view.unmount();
  }
);

it('retains the exact saved budget and its transaction/category reads during a transport failure', async () => {
  changeLocale('en');
  const planning = createSeededFinancialPlanningService();
  const budgets = await planning.listBudgets('2026-01');
  const finance = createSeededCoreFinanceService();
  const source = await finance.listTransactions(emptyTransactionFilters);
  const expense = { ...source.items[0], type: 'expense' as const,
    categoryId: budgets[0].categories[0].categoryId, title: 'Saved budget expense' };
  const ledger = jest.spyOn(coreFinanceService, 'listTransactions')
    .mockResolvedValueOnce({ ...source, items: [expense], nextCursor: null })
    .mockRejectedValue(Error('offline'));
  const categories = await finance.listCategories(true);
  jest
    .spyOn(planningQueries, 'useBudgetById')
    .mockReturnValue(snapshot(budgets[0]) as never);
  jest
    .spyOn(coreQueries, 'useCategories')
    .mockReturnValue(snapshot(categories) as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const view = render(<FoundationProviders client={client}>
    <BudgetTransactionsScreen budgetId={budgets[0].budget.id} />
  </FoundationProviders>);
  expect(await view.findByText(expense.title)).toBeTruthy();
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['core-finance', 'transactions'] });
  });
  expect(ledger).toHaveBeenCalledTimes(2);
  expect(view.queryByText(translate('planning.state.error'))).toBeNull();
  expect(view.getByText(expense.title)).toBeTruthy();
  expect(
    view.getByText(translate('coreFinance.state.refreshFailedSnapshot'))
  ).toBeTruthy();
  view.unmount();
  client.clear();
});

it('waits for the actual budget scope instead of requesting a fictitious1970 transaction period', async () => {
  const budgets =
    await createSeededFinancialPlanningService().listBudgets('2026-01');
  let release!: (budget: (typeof budgets)[number]) => void;
  jest.spyOn(financialPlanningService, 'getBudgetById').mockImplementation(
    () =>
      new Promise((resolve) => {
        release = resolve;
      })
  );
  const transactions = jest.spyOn(coreFinanceService, 'listTransactions');
  const view = renderWithProviders(
    <BudgetTransactionsScreen budgetId={budgets[0].budget.id} />
  );
  try {
    await waitFor(() =>
      expect(financialPlanningService.getBudgetById).toHaveBeenCalledTimes(1)
    );
    expect(transactions).not.toHaveBeenCalled();
    await act(async () => release(budgets[0]));
    await waitFor(() => expect(transactions).toHaveBeenCalledTimes(1));
    const period = buildFinancialPeriod({preset: 'calendar_month', anchorDate: '2026-01-01',
      monthStartDay: 1, timeZone: usePreferenceStore.getState().timeZone});
    expect(transactions.mock.calls[0][0]).toMatchObject({
      periodStart: period.startInstant, periodEnd: period.endInstant,
      types: ['expense', 'refund'], statuses: ['posted']
    });
  } finally {
    await act(async () => release?.(budgets[0]));
    view.unmount();
  }
});

it.each(['today', 'past', 'denied', 'partial', 'expired', 'expires-while-pending'] as const)(
  'uses an available Home amount during report loading only for a readable matching scope (%s)',
  (scenario) => {
    if (scenario === 'expires-while-pending') jest.useFakeTimers();
    changeLocale('en');
    const today = localDateInTimeZone(Date.now(), usePreferenceStore.getState().timeZone);
    jest.spyOn(reportDate, 'useReportAnchorDate').mockReturnValue(scenario === 'past' ? '2021-01-01' : today);
    jest.spyOn(reportQueries, 'useReport').mockReturnValue({
      ...snapshot(undefined, false), isPending: true
    } as never);
    jest.spyOn(reportQueries, 'useNetWorthTrend').mockReturnValue({
      ...snapshot(undefined, false), isPending: true
    } as never);
    jest.spyOn(coreQueries, 'useHomeBalanceSummary').mockReturnValue({
      ...snapshot({
        currencyCode: usePreferenceStore.getState().baseCurrencyCode,
        dataState: scenario === 'partial' ? 'partial' : 'ready',
        totalBalanceMinor: -12345, isEstimated: true
      }, scenario === 'denied'),
      error: scenario === 'denied' ? { status: 403 } : null,
      dataUpdatedAt: Date.now() - (scenario === 'expired' ? 61_000 : scenario === 'expires-while-pending' ? 59_000 : 0),
      isFetching: true
    } as never);
    const view = renderWithProviders(<ReportsScreen />);
    try {
      const card = within(view.getByTestId('reports-net-worth'));
      if (scenario === 'today' || scenario === 'expires-while-pending') {
        expect(card.getByText(/123\.45/)).toBeOnTheScreen();
        expect(card.getByText(translate('reports.state.estimated'))).toBeOnTheScreen();
        expect(card.getByText(translate('coreFinance.state.refreshingSnapshot'))).toBeOnTheScreen();
        if (scenario === 'expires-while-pending') {
          act(() => jest.advanceTimersByTime(1_000));
          expect(card.queryByText(/123\.45/)).toBeNull();
        }
      } else {
        expect(card.queryByText(/123\.45/)).toBeNull();
      }
    } finally {
      view.unmount();
      if (scenario === 'expires-while-pending') jest.useRealTimers();
    }
  }
);
