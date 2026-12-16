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
import { CardOperationReceiptScreen } from './CardOperationReceiptScreen';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: jest.fn() }
}));
const previousSession = useAppShellStore.getState().session;
const card = fixtureAccounts[3];
function renderReceipt(options: Parameters<typeof makeTransaction>[1] = {}, fromStatement = false) {
  const operation = makeTransaction(20, {
    type: 'expense',
    accountId: card.id,
    currencyCode: card.currencyCode,
    amountMinor: 4599,
    status: 'posted',
    reviewStatus: 'none',
    syncStatus: 'synced',
    title: 'Stationery',
    ...options
  });
  useAppShellStore.setState({
    session: authenticatedSession,
    logoutQuiescingOwnerId: null
  });
  const readStatement = jest
    .spyOn(coreFinanceService, 'getCreditCardStatement')
    .mockResolvedValue({
      ...statementFixture(),
      estimatedAvailableMinor: 324567
    });
  renderWithQueryData(
    <CardOperationReceiptScreen id={card.id} transactionId={operation.id} fromStatement={fromStatement} />,
    [
      [coreFinanceKeys.account(card.id), card],
      [coreFinanceKeys.transaction(operation.id), operation]
    ]
  );
  return { operation, readStatement };
}
afterEach(() => {
  jest.restoreAllMocks();
  useAppShellStore.setState({ session: previousSession });
  usePreferenceStore.setState({ hideBalances: false });
});

it('shows the saved purchase amount and refreshed capacity and opens the exact operation', async () => {
  const { operation } = renderReceipt();
  expect(await screen.findByLabelText(/3,245\.67\s+SAR/)).toBeOnTheScreen();
  expect(screen.getByLabelText(/45\.99\s+SAR/)).toBeOnTheScreen();
  expect(screen.getByText('Stationery')).toBeOnTheScreen();
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.journey.viewOperation')
    })
  );
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/transactions/[id]',
    params: { id: operation.id }
  });
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.journey.returnCard')
    })
  );
  expect(router.dismissTo).toHaveBeenCalledWith(`/accounts/${card.id}`);
});
it('shows a locally queued repayment as pending without calculating capacity and masks the amount', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  const { readStatement } = renderReceipt({
    type: 'transfer',
    accountId: fixtureAccounts[0].id,
    destinationAccountId: card.id,
    syncStatus: 'pending'
  });
  expect(
    await screen.findByText(
      translate('coreFinance.accounts.journey.pendingReceipt')
    )
  ).toBeOnTheScreen();
  expect(
    screen.getByLabelText(translate('designSystem.privacy.hidden'))
  ).toBeOnTheScreen();
  expect(screen.queryByLabelText(/45\.99\s+SAR/)).toBeNull();
  expect(readStatement).not.toHaveBeenCalled();
});
it('rejects a receipt deep link for a transaction belonging to another card', () => {
  const { readStatement } = renderReceipt({ accountId: 'other-card' });
  expect(screen.queryByTestId('card-operation-receipt')).toBeNull();
  expect(screen.queryByLabelText(/45\.99\s+SAR/)).toBeNull();
  expect(readStatement).not.toHaveBeenCalled();
});


it('opens a historical receipt without implying a new payment or duplicating the detail screen', async () => {
  jest.mocked(router.canGoBack).mockReturnValueOnce(true);
  renderReceipt({}, true);
  expect(await screen.findByText(translate('coreFinance.receipt.purchase'))).toBeOnTheScreen();
  expect(await screen.findByText(translate('coreFinance.receipt.currentAvailable'))).toBeOnTheScreen();
  expect(screen.getByText(translate('coreFinance.transaction.date'))).toBeOnTheScreen();
  fireEvent.press(screen.getByText(translate('coreFinance.accounts.journey.viewOperation')));
  expect(router.back).toHaveBeenCalled();
});
