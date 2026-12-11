import React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { HttpError } from '@/services/live/http-client';
import { router } from 'expo-router';
import { changeLocale } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { usePreferenceStore } from '@/state/preferences';
import { fixtureBudget } from '@/test-utils/financial-planning-fixtures';
import { useAppShellStore } from '@/state/app-shell';
import { renderWithQueryData, renderWithProviders } from '@/test-utils/render';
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
    await view.findByLabelText(/After moving: Food 2,100\sSAR · Shopping 1,300\sSAR/)).toBeTruthy();
  fireEvent.press(view.getByLabelText('Change amount or source'));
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
  fireEvent.press(view.getByLabelText('Move 300 SAR'));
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
  const review = await view.findByLabelText('Show and move');
  expect(view.queryByText(/2,100/)).toBeNull();
  fireEvent.press(review);
  expect(financialPlanningService.actOnBudgetAlert).not.toHaveBeenCalled();
  expect(await view.findByLabelText('Move 300 SAR')).toBeTruthy();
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
    await view.findByText('No other category has enough room to move this month.')
  ).toBeTruthy();
  fireEvent.press(view.getByLabelText('Dismiss'));
  await waitFor(() =>
    expect(financialPlanningService.actOnBudgetAlert).toHaveBeenCalledWith(
      fixtureBudget.id,
      warning,
      'dismiss'
    )
  );
});

it('omits the manual move and hint for a single-category budget', async () => {
  jest.mocked(financialPlanningService.getBudgetAlerts!).mockResolvedValue({
    ...data,
    items: [data.items[0]],
    alerts: [{ ...alert, donorId: null, amount: null }]
  });
  const view = renderWithProviders(<BudgetCategoryAlerts budget={fixtureBudget} />);
  expect(await view.findByLabelText('Dismiss')).toBeTruthy();
  expect(view.queryByLabelText('Choose a category to move from')).toBeNull();
  expect(view.queryByText('You can pick a category yourself and move a smaller amount.')).toBeNull();
});

it('shows the poster figures, then the result of the move from the server read', async () => {
  const view = renderWithProviders(<BudgetCategoryAlerts budget={fixtureBudget} />);
  expect(await view.findByText('Food budget is running low')).toBeTruthy();
  expect(view.getAllByText('1,520 / 1,800').length).toBeGreaterThan(0);
  expect(view.getByText('84%')).toBeTruthy();
  expect(view.getByText(/12 days left this month\. At this pace you will go over by about 680\sSAR\./)).toBeTruthy();
  expect(view.getByText('Move 300 SAR from “Shopping” to “Food”')).toBeTruthy();
  expect(view.getByText('40% used')).toBeTruthy();
  expect(view.getByText(/does not cover all of it/)).toBeTruthy();

  fireEvent.press(view.getByLabelText('Move 300 SAR'));
  expect(await view.findByText('Moved 300 SAR from Shopping to Food')).toBeTruthy();
  expect(
    view.getByText('The Food limit is now 2,100 SAR. At this pace, the expected overspend drops to about 380 SAR.')
  ).toBeTruthy();
  expect(view.getByText('Your budget total and recorded spending did not change.')).toBeTruthy();
});

it('keeps the card and explains a refreshed suggestion when the figures changed', async () => {
  jest
    .mocked(financialPlanningService.actOnBudgetAlert!)
    .mockRejectedValueOnce(Object.assign(new Error('conflict'), { status: 409 }));
  const view = renderWithProviders(<BudgetCategoryAlerts budget={fixtureBudget} />);
  fireEvent.press(await view.findByLabelText('Move 300 SAR'));
  expect(await view.findByText('The figures changed. This is the updated suggestion.')).toBeTruthy();
  expect(view.queryByText(/^Moved /)).toBeNull();
  expect(HttpError).toBeDefined();
});

it('says an opened alert has ended instead of offering a move on it', async () => {
  jest
    .mocked(financialPlanningService.getBudgetAlerts!)
    .mockResolvedValue({ ...data, alerts: [] });
  const view = renderWithProviders(
    <BudgetCategoryAlerts budget={fixtureBudget} focus="old-alert" />
  );
  expect(await view.findByText('This alert has ended')).toBeTruthy();
  expect(view.queryByLabelText(/^Move /)).toBeNull();
  expect(view.getAllByText('1,520 / 1,800').length).toBeGreaterThan(0);
});

it('offers no automatic move before three completed days', async () => {
  const early = { ...alert, overrun: null, donorId: null, amount: null };
  jest
    .mocked(financialPlanningService.getBudgetAlerts!)
    .mockResolvedValue({ ...data, alerts: [early] });
  const view = renderWithProviders(<BudgetCategoryAlerts budget={fixtureBudget} />);
  expect(await view.findByText(/We need at least 3 days of spending to estimate\./)).toBeTruthy();
  expect(view.queryByLabelText(/^Move \d/)).toBeNull();
  expect(view.getByLabelText('Choose a category to move from')).toBeTruthy();
});

it('renders the Arabic card with the poster wording', async () => {
  changeLocale('ar');
  const view = renderWithProviders(<BudgetCategoryAlerts budget={fixtureBudget} />);
  expect(await view.findByText('ميزانية مطاعم قربت تخلص')).toBeTruthy();
  expect(view.getByText('انقل 300 SAR من «تسوق» لـ«مطاعم»')).toBeTruthy();
  expect(view.getByLabelText('تجاهل هالتنبيه')).toBeTruthy();
});

it('refreshes a cached budget before declaring an incoming alert expired', async () => {
  const owner = useAppShellStore.getState().session?.userId;
  const view = renderWithQueryData(
    <BudgetCategoryAlerts budget={fixtureBudget} focus={alert.id} />,
    [[['planning', 'category-alerts', owner, fixtureBudget.id], { ...data, alerts: [] }]]
  );
  expect(view.queryByText('This alert has ended')).toBeNull();
  expect(await view.findByLabelText('Move 300 SAR')).toBeTruthy();
});

it('starts as one line when several budgets share the screen, then opens the card', async () => {
  const view = renderWithProviders(
    <BudgetCategoryAlerts budget={fixtureBudget} collapsed />
  );
  const summary = await view.findByTestId('budget-category-alert-summary');
  expect(view.queryByTestId('budget-category-alert')).toBeNull();
  expect(view.queryByLabelText(/^Move \d/)).toBeNull();
  fireEvent.press(summary);
  expect(await view.findByTestId('budget-category-alert')).toBeTruthy();
  expect(view.getByLabelText('Move 300 SAR')).toBeTruthy();
  fireEvent.press(view.getByLabelText('Collapse alert details'));
  expect(view.queryByTestId('budget-category-alert')).toBeNull();
  fireEvent.press(view.getByTestId('budget-category-alert-summary'));
  expect(view.getByLabelText('Move 300 SAR')).toBeTruthy();
});
