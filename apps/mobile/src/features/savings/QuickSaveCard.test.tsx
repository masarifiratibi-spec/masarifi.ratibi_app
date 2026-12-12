import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { Account } from '@/domain/core-finance';
import type { SavingsGoal } from '@/domain/financial-planning';
import { changeLocale, translate } from '@/localization/i18n';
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
const push = router.push as jest.Mock;

describe('QuickSaveCard (T30)', () => {
  beforeEach(() => {
    changeLocale('ar');
    push.mockClear();
  });

  it('+100 opens a filled-in transfer from the default account to the goal account', () => {
    renderWithProviders(<QuickSaveCard goal={goal} accounts={accounts} />);
    fireEvent.press(screen.getByTestId('quick-save-100'));
    expect(push).toHaveBeenCalledWith({
      pathname: '/(tabs)/add',
      params: expect.objectContaining({
        type: 'transfer',
        accountId: 'salary',
        goalId: 'goal-1',
        goalAccountId: 'savings',
        amount: '100'
      })
    });
    expect(
      screen.getByText(translate('planning.savings.quick.hint'))
    ).toBeTruthy();
  });

  it('opens another amount from the chosen account', () => {
    renderWithProviders(<QuickSaveCard goal={goal} accounts={accounts} />);
    fireEvent.press(screen.getByText('cash'));
    fireEvent.press(screen.getByTestId('quick-save-other'));
    fireEvent.changeText(screen.getByLabelText('اكتب المبلغ (AED)'), '250');
    // The button only opens the filled-in transfer; it must not read as moving money.
    expect(screen.getByTestId('quick-save-other-confirm')).toHaveTextContent(
      translate('planning.savings.quick.save')
    );
    fireEvent.press(screen.getByTestId('quick-save-other-confirm'));
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({ accountId: 'cash', amount: '250' })
      })
    );
  });

  it('names the goal account the transfer goes to and keeps the choice compact', () => {
    changeLocale('en');
    renderWithProviders(<QuickSaveCard goal={goal} accounts={accounts} />);
    expect(screen.getByTestId('quick-save-to')).toHaveTextContent(
      'Goes to the goal account: savings'
    );
    expect(screen.getByText('Amount (AED)')).toBeTruthy();
    // The default account starts selected; the goal's own account is not a source.
    expect(screen.getByLabelText('salary')).toHaveAccessibilityState({
      selected: true
    });
    expect(screen.queryByLabelText('savings')).toBeNull();
    const other = screen.getByTestId('quick-save-other');
    expect(other).toHaveAccessibilityState({ expanded: false });
    fireEvent.press(other);
    expect(other).toHaveAccessibilityState({ expanded: true });
    expect(screen.getByText('Continue to transfer')).toBeTruthy();
  });

  it('offers every eligible account, not only the first three', () => {
    renderWithProviders(
      <QuickSaveCard
        goal={goal}
        accounts={[...accounts, account('wallet'), account('family')]}
      />
    );
    fireEvent.press(screen.getByText('family'));
    fireEvent.press(screen.getByTestId('quick-save-500'));
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({ accountId: 'family', amount: '500' })
      })
    );
  });

  it.each([1, 3, 4, 6, 10])('keeps the last of %i eligible sources selectable', (count) => {
    const choices = Array.from({ length: count }, (_, index) =>
      account('source-' + index, { name: 'حساب ادخار طويل الاسم رقم ' + index })
    );
    renderWithProviders(
      <QuickSaveCard goal={goal} accounts={[
        ...choices, account('savings'), account('other', { currencyCode: 'USD' }),
        account('credit', { type: 'credit_card' }), account('closed', { status: 'closed' })
      ]} />
    );
    for (const excluded of ['savings', 'other', 'credit', 'closed'])
      expect(screen.queryByLabelText(excluded)).toBeNull();
    const last = choices[count - 1];
    expect(screen.getByText(last.name).props.numberOfLines).toBeUndefined();
    fireEvent.press(screen.getByLabelText(last.name));
    fireEvent.press(screen.getByLabelText('+100 AED'));
    expect(push).toHaveBeenCalledWith(expect.objectContaining({
      params: expect.objectContaining({ accountId: last.id, amount: '100' })
    }));
  });

  it('asks to link an account when the goal has none', () => {
    renderWithProviders(
      <QuickSaveCard
        goal={{ ...goal, linkedAccountId: null }}
        accounts={accounts}
      />
    );
    expect(
      screen.getByText(translate('planning.savings.quick.needsAccount'))
    ).toBeTruthy();
    expect(screen.queryByTestId('quick-save-100')).toBeNull();
  });
});
