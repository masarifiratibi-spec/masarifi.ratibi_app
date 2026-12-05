import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { coreFinanceKeys } from '@/features/core-finance/core-finance-queries';
import { translate } from '@/localization/i18n';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { authenticatedSession } from '@/test-utils/app-shell-fixtures';
import {
  fixtureAccounts,
  makeTransaction
} from '@/test-utils/core-finance-fixtures';
import { statementFixture } from '@/test-utils/credit-card-statement-fixture';
import { renderWithQueryData } from '@/test-utils/render';
import { CardStatementOperationsScreen } from './CardStatementOperationsScreen';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), dismissTo: jest.fn() }
}));
const previous = useAppShellStore.getState();
const account = fixtureAccounts[3];
const previousPrivacy = usePreferenceStore.getState().hideBalances;
afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  usePreferenceStore.setState({ hideBalances: previousPrivacy });
  useAppShellStore.setState({
    session: previous.session,
    logoutQuiescingOwnerId: previous.logoutQuiescingOwnerId
  });
});
it('pages all card transactions without statement terms, switches to an unavailable cycle, and returns to its history', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  useAppShellStore.setState({
    session: authenticatedSession,
    logoutQuiescingOwnerId: null
  });
  const first = makeTransaction(41, {
    title: 'Before card terms',
    accountId: account.id,
    destinationAccountId: fixtureAccounts[0].id,
    type: 'transfer'
  });
  const second = makeTransaction(42, {
    title: 'Incoming principal',
    accountId: fixtureAccounts[0].id,
    destinationAccountId: account.id,
    type: 'transfer',
    feeMinor: 200
  });
  const history = jest
    .spyOn(coreFinanceService, 'listTransactions')
    .mockResolvedValueOnce({ items: [first], nextCursor: 'two' })
    .mockResolvedValue({ items: [second], nextCursor: null });
  const snapshot = statementFixture();
  jest.spyOn(coreFinanceService, 'getCreditCardStatement').mockResolvedValue({
    ...snapshot,
    status: 'incomplete',
    reason: 'insufficient_history',
    statement: null
  });
  const cycles = jest.spyOn(coreFinanceService, 'listStatementOperations');
  renderWithQueryData(
    <CardStatementOperationsScreen accountId={account.id} cycle="all" />,
    [[coreFinanceKeys.account(account.id), account]]
  );
  await screen.findByText('Before card terms');
  expect(
    screen.getByTestId('account-transaction-row-' + first.id)
  ).toHaveAccessibilityValue({
    text: translate('designSystem.privacy.hidden')
  });
  expect(
    screen.getByText(
      translate('coreFinance.accounts.statement.outgoingTransfer')
    )
  ).toBeOnTheScreen();
  expect(history).toHaveBeenCalledWith(
    expect.objectContaining({ accountIds: [account.id] }),
    null,
    undefined,
    expect.anything()
  );
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.moreOperations')
    })
  );
  fireEvent.press(
    await screen.findByTestId('account-transaction-row-' + second.id)
  );
  expect(
    screen.getByText(
      translate('coreFinance.accounts.statement.incomingRepayment')
    )
  ).toBeOnTheScreen();
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/transactions/[id]',
    params: { id: second.id, origin: 'card-statement' }
  });
  fireEvent.press(
    screen.getByRole('tab', {
      name: translate('coreFinance.accounts.statement.tabCurrent')
    })
  );
  expect(
    await screen.findByText(
      translate('coreFinance.accounts.statement.unavailable')
    )
  ).toBeOnTheScreen();
  expect(cycles).not.toHaveBeenCalled();
  fireEvent.press(
    screen.getByRole('tab', { name: translate('coreFinance.ledger.quick.all') })
  );
  expect(await screen.findByText('Incoming principal')).toBeOnTheScreen();
});
it('switches from the current cycle to the closed period and returns to the statement it came from', async () => {
  useAppShellStore.setState({
    session: authenticatedSession,
    logoutQuiescingOwnerId: null
  });
  const snapshot = statementFixture();
  jest
    .spyOn(coreFinanceService, 'getCreditCardStatement')
    .mockResolvedValue(snapshot);
  const cycles = jest
    .spyOn(coreFinanceService, 'listStatementOperations')
    .mockResolvedValue({
      items: [],
      nextCursor: null,
      ledgerVersion: snapshot.ledgerVersion
    });
  renderWithQueryData(
    <CardStatementOperationsScreen
      accountId={account.id}
      cycle="next"
      fromStatement
      closingDate={snapshot.statement.closingDate}
    />,
    [[coreFinanceKeys.account(account.id), account]]
  );
  await screen.findByText(
    translate('coreFinance.accounts.statement.noCycleOperations')
  );
  fireEvent.press(
    screen.getByRole('tab', {
      name: translate('coreFinance.accounts.statement.tabCompleted')
    })
  );
  await screen.findByText(
    translate('coreFinance.accounts.statement.noCycleOperations')
  );
  expect(cycles).toHaveBeenCalledWith(
    {
      accountId: account.id,
      from: snapshot.statement.periodStartInclusive,
      before: snapshot.statement.periodEndExclusive,
      closingDate: snapshot.statement.closingDate,
      asOf: snapshot.calculatedAt
    },
    null,
    expect.anything()
  );
  fireEvent.press(
    screen.getByRole('button', { name: translate('appShell.navigation.back') })
  );
  expect(router.dismissTo).toHaveBeenCalledWith(
    { pathname: '/accounts/[id]/statement', params: { id: account.id, closingDate: snapshot.statement.closingDate } }
  );
});
