import React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { SalaryOverviewScreen } from './SalaryOverviewScreen';
import * as monthly from './monthly-salary-plan';
import {
  financialPlanningService as planning,
  createMockFinancialPlanningService
} from '@/services/mocks/financial-planning-service';
import { available, money } from '@/domain/financial-planning';
import {
  fixtureSalaryProfile,
  fixtureSalaryReceipt,
  fixtureSalaryTransaction
} from '@/test-utils/financial-planning-fixtures';
import { renderWithProviders } from '@/test-utils/render';
import { changeLocale, translate } from '@/localization/i18n';

it.each([false, true])('confirms once without duplicating income (relink %s)', async (relink) => {
  changeLocale('en');
  let paid = false;
  const profile = { ...fixtureSalaryProfile, frequency: 'monthly' as const };
  const cycle = await createMockFinancialPlanningService().getSalaryOverview({
    today: '2026-11-30',
    timeZone: 'Asia/Riyadh'
  });
  jest
    .spyOn(planning, 'getSalaryOverview')
    .mockResolvedValue({
      ...cycle,
      profileId: profile.id,
      startReceiptId: null
    });
  jest.spyOn(planning, 'getSalaryProfile').mockResolvedValue(profile);
  const value = available(money(profile.expectedAmountMinor, 'SAR'));
  jest.spyOn(monthly, 'readMonthlyPlan').mockImplementation(async () => ({
    received: paid,
    posted: paid || relink ? fixtureSalaryTransaction : undefined,
    expected: '2026-11-30',
    ambiguous: false,
    projectedNextSalaryDate: '2026-12-30',
    daysRemaining: 30,
    income: value,
    expenses: available(money(0, 'SAR')),
    reservedObligations: available(money(0, 'SAR')),
    remaining: value,
    suggestedDaily: available(money(40000, 'SAR'))
  }));
  const post = jest
    .spyOn(monthly, 'postMonthlyIncome')
    .mockResolvedValue({ value: fixtureSalaryTransaction, affectedScopes: [] });
  jest.spyOn(planning, 'getSalaryReceiptReview').mockResolvedValue(
    relink ? { ...fixtureSalaryReceipt, status: 'undone' } : null
  );
  const link = jest
    .spyOn(planning, 'confirmSalaryReceipt')
    .mockImplementation(async () => {
      paid = true;
      return {
        value: { profile, receipt: fixtureSalaryReceipt, cycle },
        affectedScopes: []
      };
    });
  const screen = renderWithProviders(<SalaryOverviewScreen />);
  try {
    const label = translate('planning.salary.confirmReceipt');
    await waitFor(() => expect(screen.getByRole('button', { name: label })).toBeEnabled());
    fireEvent.press(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(link).toHaveBeenCalledTimes(1));
    const received = await screen.findByRole('button', {
      name: translate('planning.salary.received')
    });
    expect(received).toBeDisabled();
    fireEvent.press(received);
    expect(post).toHaveBeenCalledTimes(relink ? 0 : 1);
    if (relink) expect(link).toHaveBeenCalledWith(
      expect.objectContaining({ transactionId: fixtureSalaryTransaction.id }),
      `salary-relink:${fixtureSalaryReceipt.id}:${fixtureSalaryReceipt.version}`
    );
    expect(link).toHaveBeenCalledTimes(1);
  } finally {
    screen.unmount();
    jest.restoreAllMocks();
  }
});
