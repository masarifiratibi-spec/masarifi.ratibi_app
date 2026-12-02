import React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { changeLocale } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { usePreferenceStore } from '@/state/preferences';
import { fixtureBudget } from '@/test-utils/financial-planning-fixtures';
import { renderWithProviders } from '@/test-utils/render';
import { BudgetCategoryAlerts } from './BudgetCategoryAlerts';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/services/financial-planning-service', () => ({
  financialPlanningService: {
    getBudgetAlerts: jest.fn(),
    actOnBudgetAlert: jest.fn()
  }
}));
const alert = {
  id: 'alert',
  categoryId: 'food',
  threshold: 80,
  daysLeft: 12,
  overrun: 68000,
  donorId: 'shopping',
  amount: 30000,
  revision: 'revision'
};
const data = {
  salaryDays: null,
  alerts: [alert],
  items: [
    {
      categoryId: 'food',
      ar: 'مطاعم',
      en: 'Food',
      spent: 152000,
      limit: 180000,
      partial: false
    },
    {
      categoryId: 'shopping',
      ar: 'تسوق',
      en: 'Shopping',
      spent: 64000,
      limit: 160000,
      partial: false
    }
  ]
};
beforeEach(() => {
  jest.clearAllMocks();
  changeLocale('en');
  usePreferenceStore.setState({ hideBalances: false });
  jest
    .mocked(financialPlanningService.getBudgetAlerts!)
    .mockResolvedValue(data);
  jest
    .mocked(financialPlanningService.actOnBudgetAlert!)
    .mockResolvedValue({ value: 'alert', affectedScopes: ['planning.budget'] });
});

it('previews both limits, opens the prefilled editor, and submits the displayed revision', async () => {
  const view = renderWithProviders(
    <BudgetCategoryAlerts budget={fixtureBudget} />
  );
  expect(
    await view.findByText(/After moving: Food 2,100.00.*Shopping 1,300.00/)
  ).toBeTruthy();
  fireEvent.press(view.getByText('Change amount or source'));
  expect(router.push).toHaveBeenCalledWith(
    expect.objectContaining({
      params: {
        budgetId: fixtureBudget.id,
        from: 'shopping',
        to: 'food',
        amount: '300'
      }
    })
  );
  expect(financialPlanningService.actOnBudgetAlert).not.toHaveBeenCalled();
  fireEvent.press(view.getByText(/Move 300.00/));
  await waitFor(() =>
    expect(financialPlanningService.actOnBudgetAlert).toHaveBeenCalledWith(
      fixtureBudget.id,
      alert,
      'apply'
    )
  );
});

it('reveals masked amounts before allowing a move', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  const view = renderWithProviders(
    <BudgetCategoryAlerts budget={fixtureBudget} />
  );
  const review = await view.findByText('Reveal amounts to review the move');
  expect(view.queryByText(/2,100.00/)).toBeNull();
  fireEvent.press(review);
  expect(financialPlanningService.actOnBudgetAlert).not.toHaveBeenCalled();
  expect(await view.findByText(/Move 300.00/)).toBeTruthy();
});

it('keeps dismissal available without a donor', async () => {
  const warning = { ...alert, donorId: null, amount: null };
  jest
    .mocked(financialPlanningService.getBudgetAlerts!)
    .mockResolvedValue({ ...data, alerts: [warning] });
  const view = renderWithProviders(
    <BudgetCategoryAlerts budget={fixtureBudget} />
  );
  expect(
    await view.findByText('No suitable transfer is available right now')
  ).toBeTruthy();
  fireEvent.press(view.getByText('Dismiss'));
  await waitFor(() =>
    expect(financialPlanningService.actOnBudgetAlert).toHaveBeenCalledWith(
      fixtureBudget.id,
      warning,
      'dismiss'
    )
  );
});
