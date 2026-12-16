import { fixtureAccounts, makeTransaction } from '@/test-utils/core-finance-fixtures';
import { statementReceiptCard } from './card-receipt';

const card = fixtureAccounts[3];
const purchase = makeTransaction(125, {
  type: 'expense',
  accountId: card.id,
  status: 'posted',
  reviewStatus: 'none',
  syncStatus: 'synced',
  currencyCode: card.currencyCode
});

it('links the original credit card for a settled purchase or incoming payment', () => {
  expect(statementReceiptCard(purchase, [card])).toBe(card);
  expect(statementReceiptCard({
    ...purchase,
    type: 'transfer',
    accountId: fixtureAccounts[0].id,
    destinationAccountId: card.id
  }, [card])).toBe(card);
});

it('does not offer a receipt for unrelated, incomplete or unconfirmed operations', () => {
  const changes: Partial<typeof purchase>[] = [
    { status: 'deleted' },
    { status: 'pending' },
    { reviewStatus: 'required' },
    { syncStatus: 'pending' },
    { accountId: 'another-card' },
    { currencyCode: 'USD' },
    { type: 'income' },
    { type: 'refund' },
    { type: 'transfer', destinationAccountId: card.id }
  ];
  for (const change of changes) {
    expect(statementReceiptCard({ ...purchase, ...change }, [card])).toBeUndefined();
  }
  expect(statementReceiptCard(purchase, [{ ...card, type: 'bank' }])).toBeUndefined();
});
