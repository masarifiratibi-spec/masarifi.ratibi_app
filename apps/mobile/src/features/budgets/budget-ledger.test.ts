import { budgetLedgerPeriod, readBudgetLedger } from './budget-ledger';
import { budgetWireFixture } from '@/test-utils/financial-planning-api-fixtures';
import { mapBudgetFromApi } from '@/services/live/financial-planning-api-mapping';
import type { Transaction } from '@/domain/core-finance';

it('reads the full owner-local interval for a budget spanning two months', () => {
  const budget = mapBudgetFromApi({ ...budgetWireFixture, periodStart: '2026-11-14', periodEnd: '2026-12-17' });
  expect(budgetLedgerPeriod(budget, 'Asia/Riyadh')).toEqual({
    periodStart: Date.parse('2026-11-13T21:00:00Z'),
    periodEnd: Date.parse('2026-12-17T20:59:59.999Z')
  });
});

it('includes later pages and attributes an uncategorized refund to its original expense', async () => {
  const original = { id: 'expense', categoryId: 'food', type: 'expense' } as Transaction;
  const refund = { id: 'refund', categoryId: null, type: 'refund', originalTransactionId: 'expense' } as Transaction;
  const service = {
    listTransactions: jest.fn().mockResolvedValueOnce({items: [], nextCursor: 'next'})
      .mockResolvedValueOnce({items: [refund, {...original, categoryId: 'other'}], nextCursor: null}),
    getTransaction: jest.fn().mockResolvedValue(original)
  };
  const rows = await readBudgetLedger(service, {periodStart: 1, periodEnd: 2}, ['food']);
  expect(rows).toEqual([{...refund, categoryId: 'food'}]);
  expect(service.listTransactions.mock.calls[0][0]).toMatchObject({types: ['expense', 'refund'], statuses: ['posted']});
});

it('uses the chosen start day when a legacy budget has no stored dates', () => {
  const budget = { ...mapBudgetFromApi(budgetWireFixture), periodKey: '2027-02',
    periodStart: undefined, periodEnd: undefined };
  expect(budgetLedgerPeriod(budget, 'Asia/Dubai', 31)).toEqual({
    periodStart: Date.parse('2027-02-27T20:00:00Z'),
    periodEnd: Date.parse('2027-03-30T19:59:59.999Z')
  });
});
