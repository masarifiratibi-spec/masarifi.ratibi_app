import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { Account } from '@/domain/core-finance';
import type { SavingsGoal } from '@/domain/financial-planning';
import { changeLocale, translate } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { usePreferenceStore } from '@/state/preferences';
import { renderWithProviders } from '@/test-utils/render';

import { QuickSaveCard } from './QuickSaveCard';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const goal = {
  id: 'goal-1',
  title: 'Car',
  currencyCode: 'AED',
  linkedAccountId: 'savings',
  status: 'active'
} as SavingsGoal;
const account = (id: string, patch: Partial<Account> = {}) =>
  ({
    id,
    name: id,
    type: 'bank',
    currencyCode: 'AED',
    status: 'active',
    isDefault: false,
    ...patch
  }) as Account;
const accounts = [
  account('savings'),
  account('salary', { isDefault: true }),
  account('cash', { type: 'cash' })
];

describe('QuickSaveCard (T30)', () => {
  beforeEach(() => {
    changeLocale('ar');
    usePreferenceStore.setState({ timeZone: 'Asia/Dubai' });
  });
  afterEach(() => jest.restoreAllMocks());

  function spies() {
    return {
      create: jest
        .spyOn(coreFinanceService, 'createTransaction')
        .mockResolvedValue({
          value: { id: 'tx-1' },
          affectedScopes: []
        } as never),
      remove: jest
        .spyOn(coreFinanceService, 'deleteTransaction')
        .mockResolvedValue({
          value: { id: 'tx-1' },
          affectedScopes: [],
          undoExpiresAt: 0
        } as never),
      preview: jest
        .spyOn(financialPlanningService, 'previewGoalMovement')
        .mockResolvedValue({
          previewId: 'p1',
          goalId: 'goal-1',
          kind: 'contribution',
          amountMinor: 10_000
        }),
      confirm: jest
        .spyOn(financialPlanningService, 'confirmGoalMovement')
        .mockResolvedValue({
          value: { movement: { id: 'm1' } },
          affectedScopes: []
        } as never),
      reverse: jest
        .spyOn(financialPlanningService, 'reverseGoalMovement')
        .mockResolvedValue({ value: {}, affectedScopes: [] } as never)
    };
  }

  it('+100 transfers 100 from the default account to the goal, then undo takes both back', async () => {
    const s = spies();
    renderWithProviders(
      <QuickSaveCard goal={goal} accounts={accounts} hidden={false} />
    );

    fireEvent.press(screen.getByTestId('quick-save-100'));
    await waitFor(() =>
      expect(screen.getByTestId('quick-save-undo')).toBeTruthy()
    );
    expect(s.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'transfer',
        amountMinor: 10_000,
        accountId: 'salary',
        destinationAccountId: 'savings',
        currencyCode: 'AED'
      }),
      expect.any(String)
    );
    expect(s.preview).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'contribution',
        amountMinor: 10_000,
        linkedTransactionId: 'tx-1'
      })
    );

    fireEvent.press(screen.getByTestId('quick-save-undo'));
    await waitFor(() =>
      expect(
        screen.getByText(translate('planning.savings.quick.undone'))
      ).toBeTruthy()
    );
    expect(s.reverse).toHaveBeenCalledWith('m1', expect.any(String));
    expect(s.remove).toHaveBeenCalledWith('tx-1');
  });

  it('saves another amount from the chosen account', async () => {
    const s = spies();
    renderWithProviders(
      <QuickSaveCard goal={goal} accounts={accounts} hidden={false} />
    );
    fireEvent.press(screen.getByText('cash'));
    fireEvent.press(screen.getByTestId('quick-save-other'));
    fireEvent.changeText(
      screen.getByLabelText(translate('planning.savings.movementAmount')),
      '250'
    );
    fireEvent.press(screen.getByTestId('quick-save-other-confirm'));
    await waitFor(() => expect(s.confirm).toHaveBeenCalled());
    expect(s.create).toHaveBeenCalledWith(
      expect.objectContaining({ amountMinor: 25_000, accountId: 'cash' }),
      expect.any(String)
    );
  });

  it('asks to link an account when the goal has none', () => {
    renderWithProviders(
      <QuickSaveCard
        goal={{ ...goal, linkedAccountId: null }}
        accounts={accounts}
        hidden={false}
      />
    );
    expect(
      screen.getByText(translate('planning.savings.quick.needsAccount'))
    ).toBeTruthy();
    expect(screen.queryByTestId('quick-save-100')).toBeNull();
  });
});
