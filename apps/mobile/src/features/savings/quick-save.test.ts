jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
import type { Account } from '@/domain/core-finance';

import { quickSaveRoute, quickSaveSources } from './quick-save';

const goal = {
  id: 'goal-1',
  currencyCode: 'AED',
  linkedAccountId: 'savings'
};

describe('quick save to a goal (T30)', () => {
  it('opens a transfer from the chosen account to the goal account, never moving money itself', () => {
    expect(
      quickSaveRoute({
        goal,
        sourceAccountId: 'salary',
        amountMinor: 10_000,
        title: 'Savings: Car'
      })
    ).toEqual({
      pathname: '/(tabs)/add',
      params: {
        prefillId: expect.any(String),
        type: 'transfer',
        goalId: 'goal-1',
        goalAccountId: 'savings',
        accountId: 'salary',
        amount: '100',
        title: 'Savings: Car'
      }
    });
  });

  it('leaves the amount and account to the form when none was chosen', () => {
    const route = quickSaveRoute({ goal, title: 'Savings: Car' });
    expect(route.params).not.toHaveProperty('amount');
    expect(route.params).not.toHaveProperty('accountId');
    expect(
      quickSaveRoute({ goal, amountMinor: 25_050, title: 't' }).params.amount
    ).toBe('250.5');
  });

  it('offers only open same-currency accounts other than the goal account, default first', () => {
    const account = (patch: Partial<Account>) =>
      ({
        type: 'bank',
        currencyCode: 'AED',
        status: 'active',
        isDefault: false,
        ...patch
      }) as Account;
    const sources = quickSaveSources(goal, [
      account({ id: 'cash', type: 'cash' }),
      account({ id: 'savings' }),
      account({ id: 'usd', currencyCode: 'USD' }),
      account({ id: 'card', type: 'credit_card' }),
      account({ id: 'old', status: 'archived' }),
      account({ id: 'salary', isDefault: true })
    ]);
    expect(sources.map((item) => item.id)).toEqual(['salary', 'cash']);
  });
});
