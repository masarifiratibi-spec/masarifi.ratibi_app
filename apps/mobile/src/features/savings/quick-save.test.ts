import type { Account } from '@/domain/core-finance';

import { quickSaveSources, quickSaveToGoal, undoQuickSave } from './quick-save';

const goal = {
  id: 'goal-1',
  title: 'Car',
  currencyCode: 'AED',
  linkedAccountId: 'savings'
};

function fakeServices(options: { failMovement?: boolean } = {}) {
  const balances: Record<string, number> = { bank: 1_000_00, savings: 0 };
  let goalProgress = 0;
  const transfers = new Map<
    string,
    { from: string; to: string; amount: number }
  >();
  const movements = new Map<string, number>();
  const finance = {
    createTransaction: jest.fn(
      async (input: {
        accountId: string;
        destinationAccountId?: string | null;
        amountMinor: number;
        type: string;
      }) => {
        expect(input.type).toBe('transfer');
        const id = `tx-${transfers.size + 1}`;
        transfers.set(id, {
          from: input.accountId,
          to: input.destinationAccountId ?? '',
          amount: input.amountMinor
        });
        balances[input.accountId] -= input.amountMinor;
        balances[input.destinationAccountId ?? ''] += input.amountMinor;
        return { value: { id }, affectedScopes: [] };
      }
    ),
    deleteTransaction: jest.fn(async (id: string) => {
      const transfer = transfers.get(id)!;
      balances[transfer.from] += transfer.amount;
      balances[transfer.to] -= transfer.amount;
      transfers.delete(id);
      return { value: { id }, affectedScopes: [], undoExpiresAt: 0 };
    })
  };
  const planning = {
    previewGoalMovement: jest.fn(
      async (input: {
        amountMinor: number;
        linkedTransactionId?: string | null;
      }) => {
        expect(input.linkedTransactionId).toMatch(/^tx-/);
        return {
          previewId: 'p1',
          goalId: goal.id,
          kind: 'contribution' as const,
          amountMinor: input.amountMinor
        };
      }
    ),
    confirmGoalMovement: jest.fn(async () => {
      if (options.failMovement) throw new Error('stale_preview');
      goalProgress += 100_00;
      movements.set('m1', 100_00);
      return { value: { movement: { id: 'm1' } }, affectedScopes: [] };
    }),
    reverseGoalMovement: jest.fn(async (id: string) => {
      goalProgress -= movements.get(id) ?? 0;
      return { value: {}, affectedScopes: [] };
    })
  };
  return {
    services: { finance, planning } as never,
    finance,
    planning,
    state: () => ({ ...balances, goalProgress })
  };
}

describe('quick save to a goal (T30)', () => {
  it('+100 moves 100 from the account into the goal and undo puts both back', async () => {
    const fake = fakeServices();
    const receipt = await quickSaveToGoal(
      {
        goal,
        sourceAccountId: 'bank',
        amountMinor: 100_00,
        title: 'Save',
        today: '2026-12-10'
      },
      fake.services
    );
    expect(fake.state()).toEqual({
      bank: 900_00,
      savings: 100_00,
      goalProgress: 100_00
    });
    expect(receipt).toEqual({
      goalId: 'goal-1',
      transactionId: 'tx-1',
      movementId: 'm1',
      amountMinor: 100_00
    });

    await undoQuickSave(receipt, fake.services);
    expect(fake.state()).toEqual({
      bank: 1_000_00,
      savings: 0,
      goalProgress: 0
    });
  });

  it('removes the transfer again when the goal deposit is refused', async () => {
    const fake = fakeServices({ failMovement: true });
    await expect(
      quickSaveToGoal(
        {
          goal,
          sourceAccountId: 'bank',
          amountMinor: 100_00,
          title: 'Save',
          today: '2026-12-10'
        },
        fake.services
      )
    ).rejects.toThrow('stale_preview');
    expect(fake.state()).toEqual({
      bank: 1_000_00,
      savings: 0,
      goalProgress: 0
    });
  });

  it('needs a linked account and a positive amount', async () => {
    const fake = fakeServices();
    await expect(
      quickSaveToGoal(
        {
          goal: { ...goal, linkedAccountId: null },
          sourceAccountId: 'bank',
          amountMinor: 100,
          title: 'x',
          today: '2026-12-10'
        },
        fake.services
      )
    ).rejects.toThrow('goal_not_linked');
    await expect(
      quickSaveToGoal(
        {
          goal,
          sourceAccountId: 'bank',
          amountMinor: 0,
          title: 'x',
          today: '2026-12-10'
        },
        fake.services
      )
    ).rejects.toThrow('invalid_amount');
    expect(fake.finance.createTransaction).not.toHaveBeenCalled();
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
