import type { Transaction } from './core-finance';
import { topExpenses } from './top-expenses';

const base: Transaction = {
  id: 'x',
  type: 'expense',
  amountMinor: 0,
  currencyCode: 'AED',
  accountId: 'a1',
  destinationAccountId: null,
  feeMinor: 0,
  categoryId: null,
  title: 'x',
  merchant: null,
  paymentMethod: null,
  occurredAt: 100,
  source: 'manual',
  status: 'posted',
  reviewStatus: 'none',
  syncStatus: 'synced',
  originalTransactionId: null,
  obligationId: null,
  notes: null,
  version: 1,
  adjustmentSign: 1,
  deletedAt: null,
  undoExpiresAt: null,
  createdAt: 1,
  updatedAt: 1
};
const tx = (patch: Partial<Transaction>): Transaction => ({
  ...base,
  ...patch
});
const range = { start: 0, endExclusive: 1000, currencyCode: 'AED' };

describe('topExpenses', () => {
  it('ranks single expenses, nets refunds and drops card payoffs and transfers', () => {
    const list = [
      tx({ id: 'tv', amountMinor: 300_000 }),
      tx({
        id: 'refund-tv',
        type: 'refund',
        amountMinor: 250_000,
        originalTransactionId: 'tv',
        occurredAt: 2000
      }),
      tx({ id: 'rent', type: 'obligation_payment', amountMinor: 200_000 }),
      tx({
        id: 'payoff',
        type: 'transfer',
        transferPurpose: 'card_payoff',
        amountMinor: 900_000
      }),
      tx({ id: 'salary', type: 'income', amountMinor: 1_000_000 }),
      tx({ id: 'food', amountMinor: 8_000 })
    ];
    expect(
      topExpenses(list, range).map((i) => [i.transaction.id, i.netMinor])
    ).toEqual([
      ['rent', 200_000],
      ['tv', 50_000],
      ['food', 8_000]
    ]);
  });

  it('keeps only ten, outside the cycle, reversed, review or other-currency items excluded', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      tx({ id: `e${i}`, amountMinor: (i + 1) * 100 })
    );
    const extra = [
      tx({ id: 'old', amountMinor: 99_999, occurredAt: 1000 }),
      tx({ id: 'usd', amountMinor: 99_999, currencyCode: 'USD' }),
      tx({ id: 'review', amountMinor: 99_999, reviewStatus: 'required' }),
      tx({ id: 'gone', amountMinor: 99_999 }),
      tx({
        id: 'rev',
        type: 'reversal',
        amountMinor: 99_999,
        originalTransactionId: 'gone'
      })
    ];
    const result = topExpenses([...many, ...extra], range);
    expect(result).toHaveLength(10);
    expect(result[0]?.transaction.id).toBe('e11');
    expect(result.map((i) => i.transaction.id)).not.toEqual(
      expect.arrayContaining(['old', 'usd', 'review', 'gone'])
    );
  });

  it('drops a fully refunded purchase', () => {
    const list = [
      tx({ id: 'p', amountMinor: 500, status: 'refunded' }),
      tx({
        id: 'r',
        type: 'refund',
        amountMinor: 500,
        originalTransactionId: 'p'
      })
    ];
    expect(topExpenses(list, range)).toEqual([]);
  });
});
