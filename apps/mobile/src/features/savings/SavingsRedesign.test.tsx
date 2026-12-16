import React from 'react';
import { AppState } from 'react-native';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { financialPlanningKeys } from '@/features/financial-planning/financial-planning-queries';
import { localDateInTimeZone } from '@/domain/financial-period';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { changeLocale, translate } from '@/localization/i18n';
import { ThemeContext } from '@/state/theme-context';
import { resolveTheme } from '@/design-system/theme';
import { colorTokens } from '@/design-system/tokens';
import { financialPlanningService } from '@/services/mocks/financial-planning-service';
import { usePreferenceStore } from '@/state/preferences';
import { renderWithProviders, renderWithQueryData } from '@/test-utils/render';
import { SavingsGoalsScreen } from './SavingsGoalsScreen';
import { SavingsGoalDetailScreen } from './SavingsGoalDetailScreen';
import { SavingsGoalForm } from './SavingsGoalForm';
import { SavingsMovementForm } from './SavingsMovementForm';

jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  randomUUID:
    jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID
}));

jest.mock('@/services/mocks/core-finance-service', () => {
  const actual = jest.requireActual('@/services/mocks/core-finance-service');
  return {
    ...actual,
    coreFinanceService: actual.createSeededCoreFinanceService()
  };
});
jest.mock('@/services/mocks/financial-planning-service', () => {
  const actual = jest.requireActual(
    '@/services/mocks/financial-planning-service'
  );
  return {
    ...actual,
    financialPlanningService: actual.createSeededFinancialPlanningService()
  };
});

beforeEach(async () => {
  changeLocale('en');
  usePreferenceStore.setState({ hideBalances: false, baseCurrencyCode: 'SAR' });
  await financialPlanningService.discardDraft('planning-form-goal:new');
  await financialPlanningService.discardDraft(
    'planning-form-goal-movement:goal-emergency'
  );
});

it('keeps the savings totals readable on the dark green header', async () => {
  const previousTheme = usePreferenceStore.getState().theme;
  usePreferenceStore.setState({ theme: 'dark' });
  const screen = renderWithProviders(<SavingsGoalsScreen />);
  try {
    expect(await screen.findByText(/^Active goals ·/)).toHaveStyle({
      color: colorTokens.surface.white
    });
    expect(screen.getByText(/^Remaining for goals ·/)).toHaveStyle({
      color: colorTokens.surface.white
    });
  } finally {
    screen.unmount();
    usePreferenceStore.setState({ theme: previousTheme });
  }
});

it('shows real progress and keeps completed goals reachable through filters', async () => {
  const screen = renderWithProviders(<SavingsGoalsScreen />);
  expect(await screen.findByText('Total saved')).toBeTruthy();
  const detail = await financialPlanningService.getGoal('goal-emergency');
  await waitFor(() =>
    expect(screen.getAllByRole('progressbar').length).toBeGreaterThan(0)
  );
  if (detail.progress.percentage.status === 'available') {
    const percentage = detail.progress.percentage.value;
    expect(
      screen
        .getAllByRole('progressbar')
        .some(
          (node) =>
            node.props.accessibilityValue?.now === Math.min(100, percentage)
        )
    ).toBe(true);
  }
  fireEvent.press(screen.getByRole('button', { name: 'Completed' }));
  expect(screen.queryByText('Emergency fund')).toBeNull();
  expect(screen.getByRole('button', { name: 'New savings goal' })).toBeTruthy();
});

it('says hidden once on a goal card instead of "hidden of hidden"', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  const screen = renderWithProviders(<SavingsGoalsScreen />);
  expect(await screen.findByText('Emergency fund')).toBeTruthy();
  expect(screen.queryByText(/Values are hidden.*Values are hidden/)).toBeNull();
  expect(
    screen.getAllByText('Values are hidden', { includeHiddenElements: true })
      .some((node) => node.props.accessible === false && node.props.importantForAccessibility === 'no')
  ).toBe(true);
  expect(
    screen.getByRole('button', { name: 'Emergency fund, Values are hidden' })
  ).toBeTruthy();
});

it('masks savings progress as well as amounts when balances are hidden', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  const screen = renderWithProviders(
    <SavingsGoalDetailScreen goalId="goal-emergency" />
  );
  expect(await screen.findByText('Emergency fund')).toBeTruthy();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.queryByText(/\d+%/)).toBeNull();
  // Hidden words are set as a title, not in the 36pt figure style.
  expect(screen.getByTestId('savings-header-amount')).toHaveTextContent(
    'Values are hidden'
  );
  expect(screen.getByTestId('savings-header-amount')).not.toHaveStyle({
    fontSize: 36
  });
  // History rows: a short neutral mask, read out as hidden, never a signed amount.
  const rows = screen.getAllByTestId(/^savings-movement-amount-/);
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row).toHaveTextContent('••••');
    expect(row.props.accessibilityLabel).toBe('Values are hidden');
    expect(row).not.toHaveStyle({ color: colorTokens.financial.positive });
  }
  fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
  expect(screen.getByRole('button', { name: 'Pause goal' })).toBeTruthy();
});

it.each(['ar', 'en'] as const)('offers an optional linked account for a new goal in %s', async (locale) => {
  changeLocale(locale);
  const screen = renderWithProviders(<SavingsGoalForm />);
  fireEvent.press(await screen.findByRole('button', {
    name: translate('planning.savings.optionalDetails')
  }));
  const placeholder = translate('planning.savings.chooseAccount');
  fireEvent.press(screen.getByText(placeholder));
  expect(screen.queryByText(translate('planning.obligation.form.noAccount'))).toBeNull();
  fireEvent.press(await screen.findByText(translate('planning.savings.noLinkedAccount')));
  expect(screen.getByText(placeholder)).toBeOnTheScreen();
});

it('saves a localized goal with optional fields and removes the draft', async () => {
  changeLocale('ar');
  const screen = renderWithProviders(<SavingsGoalForm />);
  fireEvent.changeText(
    await screen.findByLabelText('اسم الهدف'),
    'هدف التجربة المعزول'
  );
  fireEvent.changeText(screen.getByLabelText('المبلغ المستهدف'), '١٢٣٫٤٥');
  fireEvent.press(screen.getByRole('button', { name: 'تفاصيل اختيارية' }));
  fireEvent.changeText(screen.getByLabelText('المبلغ المدخر حاليًا'), '٢٣٫٤٥');
  fireEvent.press(screen.getByRole('button', { name: 'حفظ الهدف' }));
  expect(
    await screen.findByText(translate('planning.state.saved'))
  ).toBeTruthy();
  const goal = (await financialPlanningService.listGoals({})).find(
    (g) => g.title === 'هدف التجربة المعزول'
  );
  expect(goal).toMatchObject({ targetMinor: 12345, openingTrackedMinor: 2345 });
  await waitFor(async () =>
    expect(
      await financialPlanningService.loadDraft('planning-form-goal:new')
    ).toBeNull()
  );
});

it.each([false, true])(
  'saves once after a lost response (reopen draft: %s)',
  async (reopen) => {
    const title = `Lost receipt ${reopen}`;
    const create = financialPlanningService.createGoal.bind(
      financialPlanningService
    );
    const attempts = jest
      .spyOn(financialPlanningService, 'createGoal')
      .mockImplementationOnce(async (input, operationId) => {
        await create(input, operationId);
        throw new Error('response lost after commit');
      });
    let form = renderWithProviders(<SavingsGoalForm />);
    try {
      fireEvent.changeText(await form.findByLabelText('Goal name'), title);
      fireEvent.changeText(form.getByLabelText('Target amount'), '50');
      fireEvent.press(form.getByRole('button', { name: 'Save goal' }));
      await form.findByText(translate('planning.state.error'));
      if (reopen) {
        form.unmount();
        form = renderWithProviders(<SavingsGoalForm />);
        await form.findByDisplayValue(title);
      }
      fireEvent.press(form.getByRole('button', { name: 'Save goal' }));
      await form.findByText(translate('planning.state.saved'));
      expect(
        (await financialPlanningService.listGoals({})).filter(
          (goal) => goal.title === title
        )
      ).toHaveLength(1);
      expect(attempts.mock.calls[1][1]).toBe(attempts.mock.calls[0][1]);
    } finally {
      attempts.mockRestore();
      form.unmount();
    }
  }
);

it('reviews an Arabic contribution without committing it before confirmation', async () => {
  changeLocale('ar');
  const before = await financialPlanningService.getGoal('goal-emergency');
  const screen = renderWithProviders(
    <SavingsMovementForm goalId="goal-emergency" />
  );
  fireEvent.changeText(await screen.findByLabelText('مبلغ الحركة'), '٥٠');
  fireEvent.press(screen.getByRole('button', { name: 'مراجعة الحركة' }));
  expect(
    await screen.findByRole('button', { name: 'تأكيد الحركة' })
  ).toBeTruthy();
  expect(await financialPlanningService.getGoal('goal-emergency')).toEqual(
    before
  );
  expect(
    screen.getByText(translate('planning.savings.trackingOnly'))
  ).toBeTruthy();
});

it('keeps missing progress unavailable rather than assuming an opening balance or zero', async () => {
  const goals = await financialPlanningService.listGoals({});
  const timeZone = usePreferenceStore.getState().timeZone;
  const today = localDateInTimeZone(Date.now(), timeZone);
  const summary = await financialPlanningService.getPlanningOverview({
    currencyCode: 'SAR',
    today,
    timeZone
  });
  const screen = renderWithQueryData(<SavingsGoalsScreen />, [
    [financialPlanningKeys.goals(), goals],
    [
      financialPlanningKeys.overview('SAR', today, timeZone),
      { ...summary, savings: [] }
    ]
  ]);
  expect(await screen.findByText('Total saved')).toBeTruthy();
  expect(screen.getAllByText(/Unavailable/).length).toBeGreaterThan(0);
  const header = screen.getByTestId('savings-header-amount');
  expect(header).toHaveTextContent(/Unavailable/);
  expect(header).not.toHaveStyle({ fontSize: 36 });
  expect(screen.queryByRole('progressbar')).toBeNull();
});

it('preserves the icon when renaming an existing goal', async () => {
  const { value: goal } = await financialPlanningService.createGoal(
    {
      title: 'Goal with an icon',
      targetMinor: 10000,
      openingTrackedMinor: 2500,
      currencyCode: 'SAR',
      targetDate: '2027-01-01',
      iconKey: 'shield'
    },
    'goal-icon-setup'
  );
  const form = renderWithProviders(<SavingsGoalForm goalId={goal.id} />);
  fireEvent.changeText(
    await form.findByDisplayValue(goal.title),
    'Renamed goal'
  );
  fireEvent.press(form.getByRole('button', { name: 'Save goal' }));
  await form.findByText(translate('planning.state.saved'));
  expect((await financialPlanningService.getGoal(goal.id)).goal).toMatchObject({
    title: 'Renamed goal',
    iconKey: 'shield'
  });
});

it('restores a legacy draft and waits for its creation ID to be saved before posting', async () => {
  const draftId = 'planning-form-goal:new';
  await financialPlanningService.saveDraft({
    id: draftId,
    kind: 'goal',
    entityId: null,
    status: 'editing',
    updatedAt: 1,
    payload: { title: 'Restored goal', target: '50' }
  });
  const write = jest
    .spyOn(financialPlanningService, 'saveDraft')
    .mockRejectedValue(new Error('disk unavailable'));
  const create = jest.spyOn(financialPlanningService, 'createGoal');
  const form = renderWithProviders(<SavingsGoalForm />);
  try {
    await form.findByDisplayValue('Restored goal');
    fireEvent.press(form.getByRole('button', { name: 'Save goal' }));
    await form.findByText(translate('planning.state.error'));
    expect(create).not.toHaveBeenCalled();
    write.mockRestore();
    fireEvent.press(form.getByRole('button', { name: 'Save goal' }));
    await form.findByText(translate('planning.state.saved'));
    expect(create).toHaveBeenCalledTimes(1);
  } finally {
    form.unmount();
    write.mockRestore();
    create.mockRestore();
  }
});

it('retries a failed draft read before it can issue a new creation ID', async () => {
  const creationId = 'b7da8cf6-645f-4c24-8bd7-f724fcee8501';
  await financialPlanningService.saveDraft({
    id: 'planning-form-goal:new',
    kind: 'goal',
    entityId: null,
    status: 'editing',
    updatedAt: 1,
    payload: { creationId, title: 'Pending save', target: '50' }
  });
  const read = jest
    .spyOn(financialPlanningService, 'loadDraft')
    .mockRejectedValueOnce(new Error('busy'));
  const create = jest.spyOn(financialPlanningService, 'createGoal');
  const form = renderWithProviders(<SavingsGoalForm />);
  try {
    const retry = await form.findByRole('button', {
      name: translate('planning.action.retry')
    });
    expect(form.queryByRole('button', { name: 'Save goal' })).toBeNull();
    fireEvent.press(retry);
    await form.findByDisplayValue('Pending save');
    fireEvent.press(form.getByRole('button', { name: 'Save goal' }));
    await form.findByText(translate('planning.state.saved'));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Pending save' }),
      creationId
    );
  } finally {
    form.unmount();
    read.mockRestore();
    create.mockRestore();
  }
});

it('masks both amounts on edit and preserves their values on a private rename', async () => {
  const { value: goal } = await financialPlanningService.createGoal(
    {
      title: 'Private goal',
      targetMinor: 12345,
      openingTrackedMinor: 678,
      currencyCode: 'SAR',
      targetDate: '2028-01-01'
    },
    'private-edit-setup'
  );
  usePreferenceStore.setState({ hideBalances: true });
  const form = renderWithProviders(<SavingsGoalForm goalId={goal.id} />);
  const title = await form.findByDisplayValue(goal.title);
  expect(form.getAllByDisplayValue('••••')).toHaveLength(2);
  expect(form.queryByDisplayValue('123.45')).toBeNull();
  expect(form.queryByDisplayValue('6.78')).toBeNull();
  fireEvent.press(form.getByText(translate('coreFinance.accounts.statement.revealAmounts')));
  expect(form.getByDisplayValue('123.45')).toHaveProp('editable', true);
  expect(form.getByDisplayValue('6.78')).toHaveProp('editable', false);
  fireEvent.press(form.getByText(translate('coreFinance.accounts.statement.hideAmounts')));
  expect(form.getAllByDisplayValue('••••')).toHaveLength(2);
  fireEvent.changeText(title, 'Updated private goal');
  fireEvent.press(form.getByRole('button', { name: 'Save goal' }));
  await form.findByText(translate('planning.state.saved'));
  expect((await financialPlanningService.getGoal(goal.id)).goal).toMatchObject({
    title: 'Updated private goal',
    targetMinor: 12345,
    openingTrackedMinor: 678
  });
});

it('shows the original opening amount as read-only when editing', async () => {
  const form = renderWithProviders(<SavingsGoalForm goalId="goal-emergency" />);
  expect(
    await form.findByLabelText(translate('planning.savings.openingAmount'))
  ).toHaveProp('editable', false);
});

it('does not overwrite another edit after a background goal refresh', async () => {
  const original = (await financialPlanningService.getGoal('goal-emergency'))
    .goal;
  let queryClient: QueryClient;
  function Editor() {
    queryClient = useQueryClient();
    return <SavingsGoalForm goalId={original.id} />;
  }
  const screen = renderWithProviders(<Editor />);
  const input = await screen.findByDisplayValue(original.title);
  fireEvent.changeText(input, 'Unsaved local goal title');
  await financialPlanningService.updateGoal(
    original.id,
    original.version,
    {
      title: 'Updated elsewhere',
      targetMinor: original.targetMinor + 10000,
      openingTrackedMinor: original.openingTrackedMinor,
      currencyCode: original.currencyCode,
      targetDate: original.targetDate,
      linkedAccountId: original.linkedAccountId,
      emergencyFund: original.emergencyFund
    },
    'external-update-version-test'
  );
  await act(async () => {
    await queryClient!.invalidateQueries({
      queryKey: financialPlanningKeys.goal(original.id)
    });
  });
  expect(screen.getByDisplayValue('Unsaved local goal title')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Save goal' }));
  expect(
    await screen.findByText(translate('planning.state.error'))
  ).toBeTruthy();
  expect((await financialPlanningService.getGoal(original.id)).goal.title).toBe(
    'Updated elsewhere'
  );
});

it.each([
  ['reversal', 12300, 'Reversal', ''],
  ['correction', -12300, 'Correction', '−']
] as const)(
  'preserves the financial direction of a %s history row',
  async (kind, amountMinor, label, sign) => {
    const preview = await financialPlanningService.previewGoalMovement({
      goalId: 'goal-emergency',
      kind: 'contribution',
      amountMinor: 12300,
      movementDate: '2026-10-17'
    });
    const posted = await financialPlanningService.confirmGoalMovement(
      preview.previewId,
      'savings-review-contribution'
    );
    const detail = await financialPlanningService.getGoal('goal-emergency');
    const reversal = {
      ...posted.value.movement,
      id: 'history-reversal',
      kind,
      replacesMovementId: posted.value.movement.id
    };
    const screen = renderWithQueryData(
      <SavingsGoalDetailScreen goalId="goal-emergency" />,
      [
        [
          financialPlanningKeys.goal('goal-emergency'),
          {
            ...detail,
            movements: [{ ...reversal, amountMinor }]
          }
        ]
      ]
    );
    expect(await screen.findByText(label)).toBeTruthy();
    const amount = formatMinorAmount(
      Math.abs(reversal.amountMinor),
      detail.goal.currencyCode,
      'en'
    );
    expect(screen.getByText(`${sign}\u2066${amount}\u2069`)).toBeTruthy();
    expect(screen.queryByText(`+${amount}`)).toBeNull();
  }
);

it('keeps the goal action on the primary dark theme surface', async () => {
  changeLocale('en');
  const theme = resolveTheme('dark');
  const form = renderWithProviders(
    <ThemeContext.Provider value={{ theme }}>
      <SavingsGoalForm />
    </ThemeContext.Provider>
  );
  expect(await form.findByRole('button', { name: 'Save goal' })).toHaveStyle({
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
    minHeight: 56
  });
});

it('protects restored targets and remasks local edits when leaving the app', async () => {
  const id = 'planning-form-goal:new';
  await financialPlanningService.saveDraft({
    id, kind: 'goal', entityId: null, status: 'editing', updatedAt: 1,
    payload: { title: 'Private restored goal', target: '456.78', opening: '12.34' }
  });
  const previous = usePreferenceStore.getState().hideBalances;
  usePreferenceStore.setState({ hideBalances: true });
  const listener = jest.spyOn(AppState, 'addEventListener');
  const form = renderWithProviders(<SavingsGoalForm />);
  const reveal = translate('coreFinance.accounts.statement.revealAmounts');
  try {
    await form.findByDisplayValue('Private restored goal');
    expect(form.queryByDisplayValue('456.78')).toBeNull();
    expect(form.getByLabelText(translate('planning.savings.targetAmount'))).toHaveProp('editable', false);
    fireEvent.press(form.getByText(reveal));
    fireEvent.changeText(form.getByDisplayValue('456.78'), '654.32');
    act(() => {
      for (const [event, callback] of listener.mock.calls) {
        if (event === 'change') callback('background');
      }
    });
    expect(form.getByTestId('privacy-shield')).toBeTruthy();
    act(() => {
      for (const [event, callback] of listener.mock.calls) {
        if (event === 'change') callback('active');
      }
    });
    expect(form.queryByDisplayValue('654.32')).toBeNull();
    fireEvent.press(form.getByText(reveal));
    expect(form.getByDisplayValue('654.32')).toBeTruthy();
  } finally {
    form.unmount();
    listener.mockRestore();
    usePreferenceStore.setState({ hideBalances: previous });
    await financialPlanningService.discardDraft(id);
  }
});
