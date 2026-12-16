import { isConfirmedTransaction, type Account, type Transaction } from './core-finance';

export function receiptCardId(operation: Transaction) {
  if (operation.type === 'expense') return operation.accountId;
  if (operation.type === 'transfer' && operation.destinationAccountId !== operation.accountId) {
    return operation.destinationAccountId;
  }
  return null;
}

export function statementReceiptCard(operation: Transaction, accounts: Account[]) {
  if (!isConfirmedTransaction(operation) || operation.syncStatus !== 'synced') return undefined;
  const cardId = receiptCardId(operation);
  return accounts.find(account =>
    account.id === cardId &&
    account.type === 'credit_card' &&
    account.currencyCode === operation.currencyCode
  );
}
