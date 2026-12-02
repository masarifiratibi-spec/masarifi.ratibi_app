import React from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  usePlanningOverview,
  useSalaryOverview
} from './financial-planning-queries';
import { financialPlanningService } from '@/services/financial-planning-service';
import { HttpError } from '@/services/live/http-client';
import { deriveSalaryCycle } from '@/domain/financial-planning';
import { fixtureSalaryProfile } from '@/test-utils/financial-planning-fixtures';
import { referenceCycleForecast } from '@/test-utils/cycle-forecast-fixture';
import { createLiveFinancialPlanningService } from '@/services/live/financial-planning-service';
import {
  registerLiveClerkBridge,
  type LiveClerkBridge
} from '@/services/live/auth-service';

jest.mock('@/services/financial-planning-service', () => ({
  financialPlanningService: {}
}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn()
}));

it('shares one summary across salary and two currency projections', async () => {
  registerLiveClerkBridge({
    getSession: async () => ({
      id: 'session',
      userId: 'owner',
      method: 'google',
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
  } satisfies LiveClerkBridge);
  const request = jest.fn(
    async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          period: '2026-10',
          dataState: 'empty',
          ledgerVersion: 0,
          salary: null,
          budgets: [],
          obligations: { payables: [], receivables: [] },
          savings: []
        })
      }) as Response
  );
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
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(
    () => ({
      salary: useSalaryOverview('2026-10-17', 'Asia/Riyadh'),
      sar: usePlanningOverview('SAR', '2026-10-17', 'Asia/Riyadh'),
      usd: usePlanningOverview('USD', '2026-10-17', 'Asia/Riyadh')
    }),
    { wrapper }
  );
  try {
    await waitFor(() =>
      expect({
        usd: view.result.current.usd.status,
        sar: view.result.current.sar.status,
        salary: view.result.current.salary.status,
        salaryError: view.result.current.salary.error
      }).toEqual({
        usd: 'success',
        sar: 'success',
        salary: 'success',
        salaryError: null
      })
    );
    expect(view.result.current.usd.data?.obligationsDueMinor).toMatchObject({
      status: 'available',
      value: { currencyCode: 'USD', minorUnits: 0 }
    });
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    client.clear();
  }
});


it('uses the saved owner salary forecast after a transport failure without a native offline probe', async () => {
  const today = '2026-10-17';
  const timeZone = 'Asia/Riyadh';
  const cachedSalary = {
    ...deriveSalaryCycle({ profile: fixtureSalaryProfile, receipts: [], transactions: [], today, timeZone }),
    dataState: 'offline',
    cycleForecast: { ...referenceCycleForecast, status: null }
  };
  const summary = jest.fn().mockRejectedValue(new HttpError('provider_unavailable', 0, undefined, undefined, 'network'));
  const saved = jest.fn().mockResolvedValue(cachedSalary);
  Object.assign(financialPlanningService, {
    getPlanningSnapshot: summary,
    getSalaryOverview: saved
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = renderHook(() => useSalaryOverview(today, timeZone), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  });
  try {
    await waitFor(() => expect(view.result.current.data).toEqual(cachedSalary));
    expect(saved).toHaveBeenCalledWith({ today, timeZone, cachedOnly: true }, expect.any(Object));
  } finally {
    view.unmount();
    client.clear();
  }
});
