import React from 'react';
import { Platform, ScrollView } from 'react-native';
import { darkThemeColors } from '@/design-system/tokens';
import { act, fireEvent, waitFor, render } from '@testing-library/react-native';
import { notifyManager, QueryClient, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';

import {
  completeCategorySelection,
  getCategorySelectionSession
} from '@/features/categories/category-selection-session';
import { changeLocale, translate } from '@/localization/i18n';
import { financialPlanningService } from '@/services/mocks/financial-planning-service';
import { usePreferenceStore } from '@/state/preferences';
import { renderWithProviders } from '@/test-utils/render';
import { BudgetAllocationEditor } from './BudgetAllocationEditor';
import { BudgetForm } from './BudgetForm';
import { BudgetMoveChanges } from './BudgetMoveChanges';
import { FoundationProviders } from '@/state/FoundationProviders';
import * as progress from './BudgetProgressSummary';
import { financialPlanningKeys } from '@/features/financial-planning/financial-planning-queries';
import { BudgetOverviewScreen } from './BudgetOverviewScreen';
import { HttpError } from '@/services/live/http-client';
import { FinancialPlanningError } from '@/domain/financial-planning';
import { BudgetTransactionsScreen } from './BudgetTransactionsScreen';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }
}));

beforeEach(() => jest.clearAllMocks());

it('explains a missing source exchange rate when the live preview cannot calculate spend', async () => {
  changeLocale('en');
  const preview = jest.spyOn(financialPlanningService, 'previewBudgetMove')
    .mockRejectedValue(new FinancialPlanningError('validation', {reason: 'source_missing_rate'}));
  const view = renderWithProviders(<BudgetAllocationEditor budgetId="budget-jan" from="housing" to="food" initialAmount="100" />);
  try {
    fireEvent.press(await view.findByText('Review allocation move'));
    expect(await view.findByText(/Some expenses have no exchange rate/)).toBeTruthy();
  } finally {
    view.unmount();
    preview.mockRestore();
  }
});

beforeAll(() => {
  notifyManager.setNotifyFunction((callback) => act(callback));
});

afterAll(() => {
  notifyManager.setNotifyFunction((callback) => callback());
});

it.each([
  ['overview', <BudgetOverviewScreen key="overview" />],
  ['new', <BudgetForm key="new" />],
  ['edit', <BudgetForm key="edit" budgetId="budget-jan" />],
  ['allocation', <BudgetAllocationEditor key="allocation" budgetId="budget-jan" />],
  ['transactions', <BudgetTransactionsScreen key="transactions" budgetId="budget-jan" />]
] as const)('uses the app dark theme on the %s budget page', (_, element) => {
  const previous = usePreferenceStore.getState().theme;
  usePreferenceStore.setState({ theme: 'dark' });
  const view = renderWithProviders(element);
  try {
    expect(view.UNSAFE_getByType(ScrollView).props.style).toMatchObject({
      backgroundColor: darkThemeColors.surfaces.page
    });
  } finally {
    view.unmount();
    usePreferenceStore.setState({ theme: previous });
  }
});

it('keeps unchanged cards stable across alert focus changes while respecting privacy updates', async () => {
  changeLocale('en');
  const detail = await financialPlanningService.getBudgetById('budget-jan');
  const rows = Array.from({ length: 4 }, (_, i) => ({
    ...detail, budget: { ...detail.budget, id: `stable-${i}`, name: `Stable ${i}` }
  }));
  const list = jest.spyOn(financialPlanningService, 'listBudgets').mockResolvedValue(rows);
  const format = jest.spyOn(progress, 'budgetProgressView');
  const previous = usePreferenceStore.getState().hideBalances;
  usePreferenceStore.setState({ hideBalances: false });
  let focus!: (id: string) => void;
  function Screen() {
    const [budgetId, setBudgetId] = React.useState<string>();
    focus = setBudgetId;
    return <BudgetOverviewScreen periodKey="2042-08" budgetId={budgetId} />;
  }
  const view = renderWithProviders(<Screen />);
  try {
    await view.findByText('Stable 3');
    expect(format).toHaveBeenCalled();
    format.mockClear();
    for (const row of rows) act(() => focus(row.budget.id));
    expect(format).not.toHaveBeenCalled();
    act(() => usePreferenceStore.setState({ hideBalances: true }));
    expect(view.getAllByText('Values are hidden')).toHaveLength(rows.length);
    expect(view.queryByTestId('budget-featured-summary')).toBeNull();
  } finally {
    view.unmount();
    usePreferenceStore.setState({ hideBalances: previous });
    format.mockRestore();
    list.mockRestore();
  }
});

it('refreshes the budget totals when another alert opens on the mounted overview', async () => {
  changeLocale('en');
  await saveBudget('Alert refresh', '2041-05', 'budget-alert-refresh');
  const list = jest.spyOn(financialPlanningService, 'listBudgets');
  let openAlert: () => void;
  function Screen() {
    const [alertId, setAlertId] = React.useState<string>();
    openAlert = () => setAlertId('next-alert');
    return <BudgetOverviewScreen periodKey="2041-05" budgetId="budget-alert-refresh" alertId={alertId} />;
  }
  const view = renderWithProviders(<Screen />);
  try {
    expect(await view.findByText('Alert refresh')).toBeTruthy();
    list.mockClear();
    act(() => openAlert());
    await waitFor(() => expect(list).toHaveBeenCalledWith('2041-05'));
  } finally {
    view.unmount();
    list.mockRestore();
  }
});
it('masks budget amounts once without formatting the underlying amounts or losing the status', async () => {
  changeLocale('en');
  const detail = await financialPlanningService.getBudgetById('budget-jan');
  const amount = jest.fn(() => 'private amount');
  const masked = progress.budgetProgressView(detail, amount, true);
  expect(masked.spentLine).toBe('Values are hidden');
  expect(masked.limitLine).toBe('');
  expect(masked.balanceLine).toMatch(/^(Over limit|Budget used)$/);
  expect(amount).not.toHaveBeenCalled();
  expect(masked.percentLabel).toBe(progress.budgetProgressView(detail, amount).percentLabel);
});

it('renders budget overview, form, allocation, and transaction states', async () => {
  changeLocale('en');
  usePreferenceStore.setState({ hideBalances: false });
  const form = renderWithProviders(<BudgetForm />);
  expect(await form.findByLabelText('Budget name')).toBeTruthy();
  expect(form.queryByLabelText('Income target')).toBeNull();
  expect(form.queryByLabelText('Savings target')).toBeNull();
  expect(await form.findByLabelText(/Category Housing/)).toBeTruthy();
  fireEvent.changeText(form.getByLabelText('Budget name'), 'Client budget');
  fireEvent.changeText(form.getByLabelText('Expense limit'), '5000');
  fireEvent.press(form.getByText('Save'));
  expect(await form.findByText('Saved')).toBeTruthy();
  form.unmount();

  const overview = renderWithProviders(<BudgetOverviewScreen />);
  expect(await overview.findByText('Budgets')).toBeTruthy();
  expect(await overview.findByText('Client budget')).toBeTruthy();
  expect(overview.getByText('Create budget')).toBeTruthy();
  overview.unmount();

  const allocation = renderWithProviders(
    <BudgetAllocationEditor budgetId="budget-jan" />
  );
  fireEvent.changeText(
    await allocation.findByLabelText('Amount to move'),
    '100'
  );
  fireEvent.press(allocation.getByText('Review allocation move'));
  expect(await allocation.findByLabelText('Housing: 1,400.00 SAR')).toBeTruthy();
  fireEvent.press(allocation.getByText('Confirm allocation move'));
  expect(await allocation.findByText('Saved')).toBeTruthy();
  // The fixture repository now holds the new limits while the review still
  // shows the delta against the limits it previewed.
  const refreshed = await financialPlanningService.getBudgetById('budget-jan');
  expect(refreshed.categories.find(item => item.categoryId === 'housing')?.limitMinor).toBe(140_000);
  expect(allocation.getByText('⁦−100.00 SAR⁩')).toBeTruthy();
  expect(allocation.getByText('⁦+100.00 SAR⁩')).toBeTruthy();
  allocation.unmount();
  const transactions = renderWithProviders(
    <BudgetTransactionsScreen budgetId="budget-jan" />
  );
  expect(await transactions.findByText('Budget transactions')).toBeTruthy();
  expect(await transactions.findByText('January 2026')).toBeTruthy();
  transactions.unmount();
});

it('uses the account month after midnight in Riyadh while UTC is still in October', async () => {
  const previousTimeZone = usePreferenceStore.getState().timeZone;
  jest.useFakeTimers({
    now: new Date('2026-10-31T22:00:00Z'),
    doNotFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'setImmediate',
      'clearImmediate',
      'nextTick',
      'queueMicrotask',
      'performance'
    ]
  });
  usePreferenceStore.setState({ timeZone: 'Asia/Riyadh' });
  const list = jest
    .spyOn(financialPlanningService, 'listBudgets')
    .mockResolvedValue([]);
  const view = renderWithProviders(<BudgetOverviewScreen />);
  try {
    await waitFor(() => expect(list).toHaveBeenCalledWith('2026-11'));
  } finally {
    view.unmount();
    list.mockRestore();
    usePreferenceStore.setState({ timeZone: previousTimeZone });
    jest.useRealTimers();
  }
});

it('opens the creation form directly when the selected month is empty', async () => {
  changeLocale('en');
  const screen = renderWithProviders(
    <BudgetOverviewScreen periodKey="2040-12" />
  );

  expect(await screen.findByLabelText('Budget name')).toBeTruthy();
  expect(screen.queryByText('No planning records yet')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Save' }).props.accessibilityState
  ).toMatchObject({
    disabled: false
  });
  fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(
    await screen.findAllByText(
      'Complete the required fields with valid values.'
    )
  ).not.toHaveLength(0);
});

it('saves a limit entered for the displayed default category without requiring the picker', async () => {
  changeLocale('en');
  const form = renderWithProviders(<BudgetForm initialPeriodKey="2042-09" />);
  fireEvent.changeText(
    await form.findByLabelText('Budget name'),
    'Typed category'
  );
  fireEvent.changeText(form.getByLabelText('Expense limit'), '1000');
  expect(form.getByLabelText(/Category Housing/)).toBeTruthy();
  fireEvent.changeText(form.getByLabelText('Category limit'), '125');
  fireEvent.press(form.getByText('Save'));
  expect(await form.findByText('Saved')).toBeTruthy();
  expect(router.dismissTo).toHaveBeenCalledWith({
    pathname: '/budgets',
    params: { periodKey: '2042-09' }
  });
  expect(
    (await financialPlanningService.getBudget('2042-09'))?.categories
  ).toEqual([
    expect.objectContaining({ categoryId: 'housing', limitMinor: 12500 })
  ]);
});

it('shows a budget created in the current month on the same overview', async () => {
  changeLocale('en');
  const clock = jest
    .spyOn(Date, 'now')
    .mockReturnValue(Date.UTC(2043, 5, 15, 12));
  const discard = jest.spyOn(financialPlanningService, 'discardDraft');
  const view = renderWithProviders(<BudgetOverviewScreen />);
  try {
    fireEvent.changeText(
      await view.findByLabelText('Budget name'),
      'Current month expenses'
    );
    expect(view.getByRole('button', { name: 'Budget month June 2043' })).toBeTruthy();
    fireEvent.changeText(view.getByLabelText('Expense limit'), '150');
    fireEvent.press(view.getByText('Save'));
    expect(await view.findByText('Current month expenses')).toBeTruthy();
    await waitFor(() => expect(discard).toHaveBeenCalledWith('planning-form-budget:new'));
    expect(router.replace).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    discard.mockRestore();
    clock.mockRestore();
  }
});

it('clears the saved budget draft even when the form unmounts during save', async () => {
  changeLocale('en');
  const view = renderWithProviders(<BudgetForm initialPeriodKey="2046-05" />);
  const save = financialPlanningService.saveBudget.bind(financialPlanningService);
  const mutation = jest.spyOn(financialPlanningService, 'saveBudget').mockImplementationOnce(async (...args) => {
    const result = await save(...args);
    view.unmount();
    return result;
  });
  const discard = jest.spyOn(financialPlanningService, 'discardDraft');
  try {
    fireEvent.changeText(await view.findByLabelText('Budget name'), 'Saved before refresh');
    fireEvent.changeText(view.getByLabelText('Expense limit'), '123');
    fireEvent.press(view.getByText('Save'));
    await waitFor(() => expect(discard).toHaveBeenCalledWith('planning-form-budget:new'));
  } finally {
    mutation.mockRestore();
    discard.mockRestore();
  }
});

it('opens January after changing the month in the empty December overview', async () => {
  changeLocale('en');
  const view = renderWithProviders(
    <BudgetOverviewScreen periodKey="2043-12" />
  );
  fireEvent.changeText(
    await view.findByLabelText('Budget name'),
    'January expenses'
  );
  fireEvent.press(view.getByRole('button', { name: 'Budget month December 2043' }));
  fireEvent.press(view.getByRole('button', { name: 'Next year' }));
  fireEvent.press(view.getByRole('button', { name: 'January 2044' }));
  fireEvent.changeText(view.getByLabelText('Expense limit'), '150');
  fireEvent.press(view.getByText('Save'));
  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/budgets',
      params: { periodKey: '2044-01' }
    })
  );
});

it('opens the confirmed month after moving an existing budget', async () => {
  changeLocale('en');
  const { value: budget } = await saveBudget(
    'Move to January',
    '2044-12',
    'move-across-year'
  );
  const form = renderWithProviders(<BudgetForm budgetId={budget.id} />);
  fireEvent.press(await form.findByRole('button', { name: 'Budget month December 2044' }));
  fireEvent.press(form.getByRole('button', { name: 'Next year' }));
  fireEvent.press(form.getByRole('button', { name: 'January 2045' }));
  fireEvent.press(form.getByText('Save'));
  await waitFor(() =>
    expect(router.dismissTo).toHaveBeenCalledWith({
      pathname: '/budgets',
      params: { periodKey: '2045-01' }
    })
  );
  expect(
    (await financialPlanningService.getBudgetById(budget.id)).budget.periodKey
  ).toBe('2045-01');
});

it('keeps the form open after a save conflict', async () => {
  changeLocale('en');
  const save = jest
    .spyOn(financialPlanningService, 'saveBudget')
    .mockRejectedValueOnce(new FinancialPlanningError('conflict'));
  const form = renderWithProviders(<BudgetForm initialPeriodKey="2046-02" />);
  try {
    fireEvent.changeText(
      await form.findByLabelText('Budget name'),
      'Keep on conflict'
    );
    fireEvent.changeText(form.getByLabelText('Expense limit'), '150');
    fireEvent.press(form.getByText('Save'));
    expect(await form.findByRole('alert')).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    expect(form.getByDisplayValue('Keep on conflict')).toBeTruthy();
  } finally {
    form.unmount();
    save.mockRestore();
  }
});

it('assigns a category without requiring an optional category limit', async () => {
  changeLocale('en');
  const form = renderWithProviders(<BudgetForm initialPeriodKey="2042-05" />);
  fireEvent.changeText(await form.findByLabelText('Budget name'), 'Home');
  fireEvent.changeText(form.getByLabelText('Expense limit'), '1000');
  fireEvent.press(form.getByLabelText(/Category Housing/));
  const route = jest.mocked(router.push).mock.calls.at(-1)?.[0] as unknown as {
    params: { requestId: string };
  };
  act(() => completeCategorySelection(route.params.requestId, 'housing'));
  fireEvent.press(form.getByText('Save'));

  expect(await form.findByText('Saved')).toBeTruthy();
  expect(
    (await financialPlanningService.getBudget('2042-05'))?.categories
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ categoryId: 'housing', limitMinor: 0 })
    ])
  );
});

it('shows a localized duplicate-name error', async () => {
  changeLocale('en');
  await saveBudget('Home', '2042-06', 'duplicate-name-existing');
  const form = renderWithProviders(<BudgetForm initialPeriodKey="2042-06" />);
  fireEvent.changeText(await form.findByLabelText('Budget name'), ' home ');
  fireEvent.changeText(form.getByLabelText('Expense limit'), '1000');
  fireEvent.press(form.getByText('Save'));

  expect(await form.findByRole('alert')).toHaveTextContent(
    'A budget with this name already exists this month.'
  );
});

it('identifies and excludes categories owned by another monthly budget', async () => {
  changeLocale('en');
  await financialPlanningService.saveBudget(
    {
      name: 'Home',
      periodKey: '2042-07',
      currencyCode: 'SAR',
      configuredExpenseLimitMinor: 1_000_00,
      incomeTargetMinor: 0,
      savingsTargetMinor: 0,
      categories: [categoryBudget('housing', 500_00)]
    },
    'category-owner-home'
  );
  const form = renderWithProviders(<BudgetForm initialPeriodKey="2042-07" />);

  const owners = await form.findByRole('button', { name: 'Already in another budget: 1' });
  expect(form.queryByText('Housing — Home')).toBeNull();
  fireEvent.press(owners);
  expect(form.getByText('Housing — Home')).toBeTruthy();
  fireEvent.press(owners);
  expect(form.queryByText('Housing — Home')).toBeNull();
  fireEvent.press(form.getByLabelText(/Category Food/));
  const route = jest.mocked(router.push).mock.calls.at(-1)?.[0] as unknown as {
    params: { requestId: string };
  };
  expect(
    getCategorySelectionSession(route.params.requestId)?.excludedIds
  ).toEqual(expect.arrayContaining(['housing']));
});

it('selects a localized budget month across the year boundary without a text field', async () => {
  changeLocale('en');
  const form = renderWithProviders(<BudgetForm initialPeriodKey="2037-12" />);
  const trigger = await form.findByRole('button', { name: 'Budget month December 2037' });
  fireEvent.press(trigger);
  expect(form.getByRole('button', { name: 'December 2037', selected: true })).toBeTruthy();
  fireEvent.press(form.getByRole('button', { name: 'Next year' }));
  fireEvent.press(form.getByRole('button', { name: 'January 2038' }));
  expect(form.getByRole('button', { name: 'Budget month January 2038' })).toHaveAccessibilityState({ expanded: false });

  fireEvent.changeText(form.getByLabelText('Budget name'), 'New year');
  fireEvent.changeText(form.getByLabelText('Expense limit'), '1000');
  fireEvent.press(form.getByRole('button', { name: 'Save' }));
  expect(await form.findByText('Saved')).toBeTruthy();
  expect((await financialPlanningService.getBudget('2038-01'))?.budget.name).toBe('New year');
});

it('lets the user choose a month by its Arabic name', async () => {
  changeLocale('ar');
  const form = renderWithProviders(<BudgetForm initialPeriodKey="2039-12" />);
  fireEvent.press(await form.findByRole('button', { name: /^شهر الميزانية.*ديسمبر/ }));
  fireEvent.press(form.getByRole('button', { name: 'السنة التالية' }));
  fireEvent.press(form.getByRole('button', { name: /^يناير/ }));
  expect(form.getByRole('button', { name: /^شهر الميزانية.*يناير/ })).toHaveAccessibilityState({ expanded: false });
});

it('shows validation when saving an incomplete month', async () => {
  changeLocale('en');
  const form = renderWithProviders(<BudgetForm initialPeriodKey="2042-" />);

  fireEvent.changeText(await form.findByLabelText('Budget name'), 'Incomplete');
  fireEvent.changeText(form.getByLabelText('Expense limit'), '1000');
  expect(
    form.getByRole('button', { name: 'Save' }).props.accessibilityState
  ).toMatchObject({ disabled: false });
  fireEvent.press(form.getByRole('button', { name: 'Save' }));
  expect(
    await form.findAllByText('Complete the required fields with valid values.')
  ).not.toHaveLength(0);
  expect(form.getByRole('button', { name: 'Budget month Choose a month' })).toBeTruthy();
});

it('renders every budget saved in the selected month', async () => {
  changeLocale('en');
  await saveBudget('Home', '2041-03', 'budget-list-home');
  await saveBudget('Personal', '2041-03', 'budget-list-personal');

  const screen = renderWithProviders(
    <BudgetOverviewScreen periodKey="2041-03" />
  );

  expect(await screen.findByText('Home')).toBeTruthy();
  expect(screen.getByText('Personal')).toBeTruthy();
});

it('requires confirmation before deleting a saved budget', async () => {
  changeLocale('en');
  await saveBudget(
    'Delete confirmation',
    '2041-04',
    'budget-delete-confirmation'
  );
  const deleteBudget = jest.spyOn(financialPlanningService, 'deleteBudget');
  try {
    const screen = renderWithProviders(
      <BudgetOverviewScreen periodKey="2041-04" />
    );

    fireEvent.press(
      await screen.findByLabelText('Delete confirmation options')
    );
    fireEvent.press(screen.getByRole('button', { name: 'Delete budget' }));
    expect(
      await screen.findByText(
        'This budget and its category allocations will be deleted.'
      )
    ).toBeTruthy();
    expect(deleteBudget).not.toHaveBeenCalled();

    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(
      screen.queryByText(
        'This budget and its category allocations will be deleted.'
      )
    ).toBeNull();
    expect(deleteBudget).not.toHaveBeenCalled();

    fireEvent.press(screen.getByLabelText('Delete confirmation options'));
    fireEvent.press(screen.getByRole('button', { name: 'Delete budget' }));
    fireEvent.press(
      screen.getAllByRole('button', { name: 'Delete budget' }).at(-1)!
    );
    await waitFor(() => expect(deleteBudget).toHaveBeenCalledTimes(1));
  } finally {
    deleteBudget.mockRestore();
  }
});

it('keeps budget values while selecting a category on the canonical screen', async () => {
  changeLocale('en');
  const form = renderWithProviders(<BudgetForm />);
  fireEvent.changeText(await form.findByLabelText('Expense limit'), '5000');
  fireEvent.press(await form.findByLabelText(/Category Housing/));

  const route = jest.mocked(router.push).mock.calls.at(-1)?.[0] as unknown as {
    params: { requestId: string };
  };
  const session = getCategorySelectionSession(route.params.requestId);
  expect(session?.excludedIds).toEqual(['salary', 'other-income', 'transfers']);
  fireEvent.changeText(form.getByLabelText('Expense limit'), '5000');
  act(() => completeCategorySelection(route.params.requestId, 'food'));

  expect(await form.findByLabelText(/Category Food/)).toBeTruthy();
  expect(form.getByDisplayValue('5000')).toBeTruthy();
});

it.each([
  ['JPY', '2031-01', '12345'],
  ['SAR', '2031-02', '123.45'],
  ['OMR', '2031-03', '12.345']
])(
  'round-trips %s budget create and edit amounts without changing minor units',
  async (currencyCode, periodKey, majorAmount) => {
    changeLocale('en');
    usePreferenceStore.setState({ baseCurrencyCode: currencyCode });
    const createForm = renderWithProviders(<BudgetForm initialPeriodKey={periodKey} />);

    fireEvent.changeText(
      await createForm.findByLabelText('Budget name'),
      `${currencyCode} precision`
    );
    fireEvent.changeText(
      createForm.getByLabelText('Expense limit'),
      majorAmount
    );
    fireEvent.press(createForm.getByText('Save'));
    expect(await createForm.findByText('Saved')).toBeTruthy();
    createForm.unmount();

    const created = await financialPlanningService.getBudget(periodKey);
    expect(created?.budget).toMatchObject({
      currencyCode,
      configuredExpenseLimitMinor: 12_345,
      incomeTargetMinor: 0,
      savingsTargetMinor: 0
    });

    const editForm = renderWithProviders(
      <BudgetForm budgetId={created?.budget.id} />
    );
    await waitFor(() =>
      expect(editForm.getByDisplayValue(majorAmount)).toBeTruthy()
    );
    fireEvent.press(editForm.getByText('Save'));
    expect(await editForm.findByText('Saved')).toBeTruthy();

    const updated = await financialPlanningService.getBudgetById(
      created!.budget.id
    );
    expect(updated.budget).toMatchObject({
      currencyCode,
      configuredExpenseLimitMinor: 12_345,
      incomeTargetMinor: 0,
      savingsTargetMinor: 0
    });
  }
);

it('uses the budget currency when previewing a three-decimal allocation move', async () => {
  changeLocale('en');
  const saved = await financialPlanningService.saveBudget(
    {
      name: 'OMR allocation',
      periodKey: '2031-04',
      currencyCode: 'OMR',
      configuredExpenseLimitMinor: 50_000,
      incomeTargetMinor: 50_000,
      savingsTargetMinor: 10_000,
      categories: [
        categoryBudget('housing', 20_000),
        categoryBudget('food', 10_000)
      ]
    },
    'budget-allocation-precision-setup'
  );
  const editor = renderWithProviders(
    <BudgetAllocationEditor budgetId={saved.value.id} />
  );

  fireEvent.changeText(await editor.findByLabelText('Amount to move'), '1.234');
  fireEvent.press(editor.getByText('Review allocation move'));

  expect(await editor.findByLabelText('Housing: 18.766\u00a0OMR')).toBeTruthy();
  expect(editor.getByLabelText('Food: 11.234\u00a0OMR')).toBeTruthy();
});

it('uses the fresh preview limits even if the editor initially showed an older allocation', async () => {
  changeLocale('en');
  const detail = await financialPlanningService.getBudgetById('budget-jan');
  const [source, destination] = detail.categories;
  const preview = jest.spyOn(financialPlanningService, 'previewBudgetMove')
    .mockResolvedValue({budgetId: detail.budget.id, previewId: 'fresh',
      categories: [{ ...source, limitMinor: 210_000 }, { ...destination, limitMinor: 120_000 }]});
  const view = renderWithProviders(<BudgetAllocationEditor budgetId="budget-jan" from={source.categoryId} to={destination.categoryId} initialAmount="100" />);
  try {
    fireEvent.press(await view.findByText('Review allocation move'));
    expect(await view.findByText('⁦2,200.00 SAR⁩')).toBeTruthy();
    expect(view.getByText('⁦1,100.00 SAR⁩')).toBeTruthy();
  } finally {
    view.unmount();
    preview.mockRestore();
  }
});

function categoryBudget(categoryId: string, limitMinor: number) {
  return {
    id: `precision-${categoryId}`,
    version: 1,
    syncStatus: 'pending' as const,
    createdAt: 1,
    updatedAt: 1,
    budgetId: 'pending',
    categoryId,
    limitMinor,
    alertThresholds: [80, 90, 100],
    status: 'active' as const
  };
}

async function saveBudget(
  name: string,
  periodKey: string,
  operationId: string
) {
  return financialPlanningService.saveBudget(
    {
      name,
      periodKey,
      currencyCode: 'SAR',
      configuredExpenseLimitMinor: 1_000_00,
      incomeTargetMinor: 0,
      savingsTargetMinor: 0,
      categories: []
    },
    operationId
  );
}


it.each(['2026-13', '2026-', ''])('keeps editable draft fields when the month is invalid: %s', async (invalidPeriod) => {
  changeLocale('en');
  const listOriginal = financialPlanningService.listBudgets.bind(financialPlanningService);
  const list = jest.spyOn(financialPlanningService, 'listBudgets').mockImplementation(async period => {
    if (['2026-13', '2026-', ''].includes(period)) throw new Error('Live budget endpoint rejects invalid month');
    return listOriginal(period);
  });
  let mountedForm: ReturnType<typeof renderWithProviders> | undefined;
  try {
    await financialPlanningService.discardDraft('planning-form-budget:new');
    const form = renderWithProviders(<BudgetForm initialPeriodKey={invalidPeriod} />);
    mountedForm = form;
    fireEvent.changeText(await form.findByLabelText('Budget name'), 'Retained correction');
    fireEvent.changeText(form.getByLabelText('Expense limit'), '1000');
    fireEvent.changeText(form.getByLabelText('Category limit'), '125');
    await waitFor(() => {
      expect(list).not.toHaveBeenCalledWith(invalidPeriod);
      expect(form.getByRole('button', { name: 'Budget month Choose a month' })).toBeTruthy();
      expect(form.getByLabelText('Budget name')).toHaveProp('value', 'Retained correction');
      expect(form.getByLabelText('Expense limit')).toHaveProp('value', '1000');
      expect(form.getByLabelText('Category limit')).toHaveProp('value', '125');
    });
    fireEvent.press(form.getByText('Save'));
    expect(await form.findAllByText('Complete the required fields with valid values.')).not.toHaveLength(0);
    fireEvent.press(form.getByRole('button', { name: 'Budget month Choose a month' }));
    fireEvent.press(form.getByRole('button', { name: /^May [0-9]{4}$/ }));
    await waitFor(() => expect(list).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-05$/)));
    expect(form.getByLabelText('Budget name')).toHaveProp('value', 'Retained correction');
    expect(form.getByLabelText('Category limit')).toHaveProp('value', '125');
  } finally {
    mountedForm?.unmount();
    await financialPlanningService.discardDraft('planning-form-budget:new');
    list.mockRestore();
  }
});


it('recovers an invalid retained month even when a prior query failure is cached', async () => {
  changeLocale('en');
  await financialPlanningService.discardDraft('planning-form-budget:new');
  usePreferenceStore.setState({ locale: 'en', direction: 'ltr', hydrated: true });
  await financialPlanningService.saveDraft({ id: 'planning-form-budget:new', kind: 'budget', entityId: null, payload: { name: 'Retained invalid month', periodKey: '2026-13', expenseLimit: '1000', categoryLimits: { housing: '125' }, selectedCategoryIds: ['housing'], rolloverEnabled: true, copiedFromBudgetId: null }, status: 'editing', updatedAt: 1 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } });
  await expect(client.fetchQuery({
    queryKey: ['planning', 'budgets', '2026-13'],
    queryFn: async () => { throw new Error('Previous invalid month request'); }
  })).rejects.toThrow('Previous invalid month request');
  const form = render(<FoundationProviders client={client}><BudgetForm initialPeriodKey="2026-13" /></FoundationProviders>);
  try {
    expect(await form.findByLabelText('Budget name')).toHaveProp('value', 'Retained invalid month');
    expect(form.getByRole('button', { name: 'Budget month Choose a month' })).toBeTruthy();
    expect(form.getByLabelText('Expense limit')).toHaveProp('value', '1000');
    expect(form.getByLabelText('Category limit')).toHaveProp('value', '125');
    fireEvent.press(form.getByRole('button', { name: 'Budget month Choose a month' }));
    fireEvent.press(form.getByRole('button', { name: 'June 2026' }));
    await waitFor(() => expect(form.getByLabelText('Budget name')).toHaveProp('value', 'Retained invalid month'));
    expect(form.getByLabelText('Expense limit')).toHaveProp('value', '1000');
  } finally {
    form.unmount();
    client.clear();
    await financialPlanningService.discardDraft('planning-form-budget:new');
  }
});


it.each([
  ['en', 'Resume saved draft', null, '/budgets/new'],
  ['ar', 'متابعة المسودة المحفوظة', null, '/budgets/new'],
  ['en', 'Resume saved draft', 'retained-edit', '/budgets/edit/retained-edit'],
  [
    'ar',
    'متابعة المسودة المحفوظة',
    'retained-edit',
    '/budgets/edit/retained-edit'
  ]
] as const)(
  'recovers an existing draft from an unavailable budget list in %s without claiming the list is empty',
  async (locale, label, entityId, destination) => {
    changeLocale(locale);
    const id = `planning-form-budget:${entityId ?? 'new'}`;
    await financialPlanningService.saveDraft({
      id,
      kind: 'budget',
      entityId,
      payload: {
        name: 'Saved draft',
        periodKey: '2026-13',
        expenseLimit: '1000'
      },
      status: 'editing',
      updatedAt: 1
    });
    const original = await financialPlanningService.loadDraft(id);
    const list = jest
      .spyOn(financialPlanningService, 'listBudgets')
      .mockRejectedValue(new HttpError('provider_unavailable', 503));
    const view = renderWithProviders(<BudgetOverviewScreen />);
    try {
      const button = await view.findByRole('button', {
        name: `${label}: Saved draft`
      });
      expect(
        view.getByText(
          locale === 'ar' ? 'التخطيط غير متاح' : 'Planning is unavailable'
        )
      ).toBeTruthy();
      expect(
        view.queryByLabelText(locale === 'ar' ? 'اسم الميزانية' : 'Budget name')
      ).toBeNull();
      fireEvent.press(button);
      expect(router.push).toHaveBeenCalledWith(destination);
      expect(await financialPlanningService.loadDraft(id)).toEqual(original);
    } finally {
      view.unmount();
      list.mockRestore();
      await financialPlanningService.discardDraft(id);
    }
  }
);

it.each([
  ['forbidden', 403],
  ['session_expired', 401]
] as const)(
  'withholds saved-draft recovery when the budget list denies access: %s',
  async (code, status) => {
    changeLocale('en');
    await financialPlanningService.saveDraft({
      id: 'planning-form-budget:new',
      kind: 'budget',
      entityId: null,
      payload: { name: 'Private draft', periodKey: '2026-13' },
      status: 'editing',
      updatedAt: 1
    });
    const list = jest
      .spyOn(financialPlanningService, 'listBudgets')
      .mockRejectedValue(new HttpError(code, status));
    const view = renderWithProviders(<BudgetOverviewScreen />);
    try {
      await view.findByText('Planning is unavailable');
      expect(
        view.queryByRole('button', { name: /^Resume saved draft/ })
      ).toBeNull();
    } finally {
      view.unmount();
      list.mockRestore();
      await financialPlanningService.discardDraft('planning-form-budget:new');
    }
  }
);

it('recovers an existing-budget edit draft while its canonical record is unavailable, without saving or rewriting it', async () => {
  changeLocale('en');
  const id = 'planning-form-budget:missing-live-budget';
  const original = await financialPlanningService.saveDraft({
    id,
    kind: 'budget',
    entityId: 'missing-live-budget',
    payload: {
      name: 'Retained edit',
      periodKey: '2026-13',
      expenseLimit: '1234',
      categoryLimits: { housing: '125' },
      selectedCategoryIds: ['housing'],
      rolloverEnabled: true,
      copiedFromBudgetId: null
    },
    status: 'editing',
    updatedAt: 1
  });
  const get = jest
    .spyOn(financialPlanningService, 'getBudgetById')
    .mockRejectedValue(new HttpError('provider_unavailable', 503));
  const view = renderWithProviders(
    <BudgetForm budgetId="missing-live-budget" />
  );
  try {
    expect(await view.findByLabelText('Budget name')).toHaveProp(
      'value',
      'Retained edit'
    );
    expect(view.getByRole('button', { name: 'Budget month Choose a month' })).toBeTruthy();
    expect(view.getByLabelText('Expense limit')).toHaveProp('value', '1234');
    expect(view.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(await financialPlanningService.loadDraft(id)).toEqual(original);
  } finally {
    view.unmount();
    get.mockRestore();
    await financialPlanningService.discardDraft(id);
  }
});

it('withdraws a visible local edit draft when its canonical budget denies access', async () => {
  changeLocale('en');
  const id = 'planning-form-budget:denied-budget';
  await financialPlanningService.saveDraft({
    id,
    kind: 'budget',
    entityId: 'denied-budget',
    payload: { name: 'Private edit', periodKey: '2026-13' },
    status: 'editing',
    updatedAt: 1
  });
  let deny!: (error: Error) => void;
  const pending = new Promise<never>((_, reject) => {
    deny = reject;
  });
  const get = jest
    .spyOn(financialPlanningService, 'getBudgetById')
    .mockReturnValue(pending);
  const view = renderWithProviders(<BudgetForm budgetId="denied-budget" />);
  try {
    expect(await view.findByLabelText('Budget name')).toHaveProp(
      'value',
      'Private edit'
    );
    await act(async () => deny(new HttpError('forbidden', 403)));
    await view.findByText('Planning is unavailable');
    expect(view.queryByLabelText('Budget name')).toBeNull();
  } finally {
    view.unmount();
    get.mockRestore();
    await financialPlanningService.discardDraft(id);
  }
});

it('cancels a delete prompt when the featured budget changes', async () => {
  changeLocale('en');
  const detail = await financialPlanningService.getBudgetById('budget-jan');
  const rows = ['A', 'B'].map(id => ({
    ...detail, budget: { ...detail.budget, status: 'active' as const, id, name: 'Budget ' + id }
  }));
  const del = jest.spyOn(financialPlanningService, 'deleteBudget')
    .mockRejectedValue(new Error('Test double: no write'));
  const list = jest.spyOn(financialPlanningService, 'listBudgets').mockResolvedValue(rows);
  let client!: QueryClient;
  function Screen() {
    client = useQueryClient();
    return <BudgetOverviewScreen periodKey="2041-04" />;
  }
  const view = renderWithProviders(<Screen />);
  try {
    fireEvent.press(await view.findByLabelText('Budget A options'));
    fireEvent.press(view.getByRole('button', { name: 'Delete budget' }));
    const message = 'This budget and its category allocations will be deleted.';
    expect(await view.findByText(message)).toBeTruthy();
    act(() => client.setQueryData(financialPlanningKeys.budgetList('2041-04'), [rows[1]]));
    // A failed toBeNull on a mounted test instance serializes its entire React
    // tree, blocking the queued query notification. Poll only the match count.
    await waitFor(() =>
      expect(view.queryAllByText('Budget A', { includeHiddenElements: true }).length).toBe(0)
    );
    expect(view.queryByText('Budget A', { includeHiddenElements: true })).toBeNull();
    expect(view.getByText('Budget B', { includeHiddenElements: true })).toBeTruthy();
    expect(view.queryByText(message)).toBeNull();
    expect(del).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    list.mockRestore();
    del.mockRestore();
  }
});

it('counts alerts, not the number of budgets carrying them', async () => {
  changeLocale('en');
  const detail = await financialPlanningService.getBudgetById('budget-jan');
  const list = jest.spyOn(financialPlanningService, 'listBudgets')
    .mockResolvedValue([{ ...detail, budget: { ...detail.budget, status: 'active' } }]);
  const previous = financialPlanningService.getBudgetAlerts;
  const alerts = ['a', 'b', 'c'].map(id => ({
    id, categoryId: id, threshold: 80, daysLeft: 1, overrun: null,
    donorId: null, amount: null, revision: '0'.repeat(32)
  }));
  financialPlanningService.getBudgetAlerts = async () => ({ alerts, salaryDays: null, items: [] });
  const view = renderWithProviders(<BudgetOverviewScreen periodKey="2041-04" />);
  try {
    expect(await view.findByText('Budget alerts (3)')).toBeTruthy();
  } finally {
    view.unmount();
    list.mockRestore();
    if (previous) financialPlanningService.getBudgetAlerts = previous;
    else delete financialPlanningService.getBudgetAlerts;
  }
});

it('masks both directions of a budget move visually and for screen readers', () => {
  const money = jest.fn(String);
  const view = renderWithProviders(
    <BudgetMoveChanges
      hidden
      money={money}
      rows={[
        { id: 'a', name: 'Food', beforeMinor: 400, afterMinor: 300 },
        { id: 'b', name: 'Bills', beforeMinor: 100, afterMinor: 200 }
      ]}
    />
  );
  expect(view.getAllByText('••••')).toHaveLength(2);
  expect(view.getByLabelText(`Food: ${translate('planning.state.hidden')}`)).toBeTruthy();
  expect(view.getByLabelText(`Bills: ${translate('planning.state.hidden')}`)).toBeTruthy();
  expect(money).not.toHaveBeenCalled();
});

it('protects stored and copied limits until local reveal without replacing values on save', async () => {
  changeLocale('en');
  const { hideBalances, baseCurrencyCode } = usePreferenceStore.getState();
  usePreferenceStore.setState({ hideBalances: true, baseCurrencyCode: 'SAR' });
  await financialPlanningService.discardDraft('planning-form-budget:new');
  const reveal = translate('coreFinance.accounts.statement.revealAmounts');
  const conceal = translate('coreFinance.accounts.statement.hideAmounts');
  try {
    const create = renderWithProviders(<BudgetForm initialPeriodKey="2049-03" />);
    fireEvent.changeText(await create.findByLabelText('Budget name'), 'Protected limits');
    fireEvent.changeText(create.getByLabelText('Expense limit'), '1234.56');
    fireEvent.changeText(create.getByLabelText('Category limit'), '234.56');
    fireEvent.press(create.getByText('Save'));
    await create.findByText('Saved');
    create.unmount();
    const source = await financialPlanningService.getBudget('2049-03');
    const edit = renderWithProviders(<BudgetForm budgetId={source!.budget.id} />);
    await edit.findByDisplayValue('Protected limits');
    for (const label of ['Expense limit', 'Category limit']) {
      const input = edit.getByLabelText(label);
      expect(input).toHaveProp('value', '••••');
      expect(input).toHaveProp('editable', false);
      expect(input).toHaveProp('accessibilityValue', { text: translate('planning.state.hidden') });
    }
    expect(edit.queryByDisplayValue('1234.56')).toBeNull();
    expect(edit.queryByDisplayValue('234.56')).toBeNull();
    fireEvent.press(edit.getByText(reveal));
    expect(edit.getByDisplayValue('1234.56')).toHaveProp('editable', true);
    fireEvent.changeText(edit.getByDisplayValue('234.56'), '235.67');
    fireEvent.press(edit.getByText(conceal));
    expect(edit.getAllByDisplayValue('••••')).toHaveLength(2);
    fireEvent.press(edit.getByText('Save'));
    await edit.findByText('Saved');
    edit.unmount();
    const saved = await financialPlanningService.getBudgetById(source!.budget.id);
    expect(saved.budget.configuredExpenseLimitMinor).toBe(123456);
    expect(saved.categories[0].limitMinor).toBe(23567);

    const copy = renderWithProviders(<BudgetForm initialPeriodKey="2049-04" />);
    fireEvent.press(await copy.findByText('Copy previous month'));
    await copy.findByDisplayValue('Protected limits');
    expect(copy.getAllByDisplayValue('••••')).toHaveLength(2);
    fireEvent.press(copy.getByText(reveal));
    expect(copy.getByDisplayValue('235.67')).toBeTruthy();
    fireEvent.press(copy.getByText('Copy previous month'));
    expect(copy.getAllByDisplayValue('••••')).toHaveLength(2);
    copy.unmount();
  } finally {
    act(() => usePreferenceStore.setState({ hideBalances, baseCurrencyCode }));
    await financialPlanningService.discardDraft('planning-form-budget:new');
  }
});

it('keeps the featured budget, row actions and pinned footer with a long Android list', async () => {
  changeLocale('en');
  const detail = await financialPlanningService.getBudgetById('budget-jan');
  const rows = Array.from({ length: 15 }, (_, i) => ({
    ...detail,
    budget: { ...detail.budget, status: 'active' as const, id: 'row-' + i, name: 'Budget ' + i }
  }));
  const drafts = jest.spyOn(financialPlanningService, 'listDrafts');
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  const list = jest.spyOn(financialPlanningService, 'listBudgets').mockResolvedValue(rows);
  const view = renderWithProviders(<BudgetOverviewScreen periodKey="2041-05" />);
  try {
    expect(await view.findByTestId('planning-card-list')).toBeTruthy();
    expect(view.getByTestId('planning-screen-footer')).toBeTruthy();
    expect(view.getByLabelText('Budget 0 options')).toBeTruthy();
    expect(drafts).not.toHaveBeenCalled();
    fireEvent.press(view.getByLabelText('Budget 1 options'));
    expect(await view.findByRole('button', { name: 'Delete budget' })).toBeTruthy();
  } finally {
    view.unmount();
    list.mockRestore();
    drafts.mockRestore();
    os.restore();
  }
});
