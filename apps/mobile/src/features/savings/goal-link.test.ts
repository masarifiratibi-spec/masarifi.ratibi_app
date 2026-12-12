import type { Transaction } from '@/domain/core-finance';

import { awaitingSyncTransactions, linkableTransactions } from './goal-link';

const tx = (id: string, patch: Partial<Transaction>) =>
  ({
    id,
    type: 'transfer',
    status: 'posted',
    currencyCode: 'AED',
    amountMinor: 10_000,
    accountId: 'salary',
    destinationAccountId: 'savings',
    occurredAt: 1,
    ...patch
  }) as Transaction;

const goal = { currencyCode: 'AED', linkedAccountId: 'savings' };
const all = [
  tx('in-transfer', { occurredAt: 5 }),
  tx('in-income', { type: 'income', accountId: 'savings', destinationAccountId: null, occurredAt: 4 }),
  tx('other-income', { type: 'income', accountId: 'salary', destinationAccountId: null }),
  tx('out-transfer', { accountId: 'savings', destinationAccountId: 'salary' }),
  tx('out-expense', { type: 'expense', accountId: 'savings', destinationAccountId: null }),
  tx('usd', { currencyCode: 'USD' }),
  tx('pending', { status: 'pending' }),
  tx('used', {})
];

describe('transactions a goal movement can record', () => {
  it('a deposit takes income or transfers into the goal account, newest first', () => {
    expect(
      linkableTransactions(goal, 'contribution', all, new Set(['used'])).map((t) => t.id)
    ).toEqual(['in-transfer', 'in-income']);
  });

  it('a withdrawal takes spending or transfers out of the goal account', () => {
    expect(
      linkableTransactions(goal, 'withdrawal', all, new Set()).map((t) => t.id)
    ).toEqual(['out-transfer', 'out-expense']);
  });

  it('a goal without an account takes any posted transaction of its kind and currency', () => {
    expect(
      linkableTransactions({ ...goal, linkedAccountId: null }, 'contribution', all, new Set(['used']))
        .map((t) => t.id)
        .sort()
    ).toEqual(['in-income', 'in-transfer', 'other-income', 'out-transfer']);
  });

  it('keeps an unsynced transfer out of the choices and reports it as waiting', () => {
    const offline = [tx('offline-in', { syncStatus: 'pending' }), tx('offline-out', { syncStatus: 'pending', accountId: 'savings', destinationAccountId: 'salary' })];
    expect(linkableTransactions(goal, 'contribution', offline, new Set())).toEqual([]);
    expect(awaitingSyncTransactions(goal, 'contribution', offline).map((t) => t.id)).toEqual(['offline-in']);
    expect(awaitingSyncTransactions(goal, 'withdrawal', offline).map((t) => t.id)).toEqual(['offline-out']);
  });
});
