import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { coreFinanceKeys } from '@/features/core-finance/core-finance-queries';
import { currentLocale, translate } from '@/localization/i18n';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { authenticatedSession } from '@/test-utils/app-shell-fixtures';
import { fixtureAccounts } from '@/test-utils/core-finance-fixtures';
import { statementFixture } from '@/test-utils/credit-card-statement-fixture';
import { renderWithQueryData } from '@/test-utils/render';
import { formatDate } from '@/utils/format-financial-value';
import { CardStatementDetailScreen } from './CardStatementDetailScreen';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), dismissTo: jest.fn() }
}));
const account = fixtureAccounts[3];
const previousSession = useAppShellStore.getState().session;
const previousQuiescing = useAppShellStore.getState().logoutQuiescingOwnerId;
const previousPrivacy = usePreferenceStore.getState().hideBalances;
afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  useAppShellStore.setState({
    session: previousSession,
    logoutQuiescingOwnerId: previousQuiescing
  });
  usePreferenceStore.setState({ hideBalances: previousPrivacy });
});
function show(archived = false, closingDate?: string) {
  useAppShellStore.setState({
    session: authenticatedSession,
    logoutQuiescingOwnerId: null
  });
  const statement = statementFixture();
  const request = jest
    .spyOn(coreFinanceService, 'getCreditCardStatement')
    .mockResolvedValue({
      ...statement,
      statement: {
        ...statement.statement,
        repaymentsAppliedMinor: 10000,
        otherCreditsAppliedMinor: 5000,
        remainingDueMinor: 305000
      }
    });
  renderWithQueryData(<CardStatementDetailScreen accountId={account.id} closingDate={closingDate} />, [
    [
      coreFinanceKeys.account(account.id),
      { ...account, status: archived ? 'archived' : 'active' }
    ]
  ]);
  return request;
}

it('shows the amount due first and keeps the statement figures behind the breakdown', async () => {
  show();
  await screen.findByTestId('credit-card-statement-detail');
  const locale = currentLocale();
  const period = [Date.UTC(2026, 9, 6), Date.UTC(2026, 10, 5)]
    .map((d) => formatDate(d, locale, 'UTC'))
    .join(' – ');
  expect(screen.queryByText(period)).toBeNull();
  expect(screen.getByLabelText(/3,050\.00\s+SAR/)).toBeOnTheScreen();
  expect(screen.queryByLabelText(/3,200\.00\s+SAR/)).toBeNull();
  expect(screen.queryByLabelText(/100\.00\s+SAR/)).toBeNull();
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.breakdown'),
      expanded: false
    })
  );
  expect(screen.getByText(period)).toBeOnTheScreen();
  for (const value of [
    /3,200\.00\s+SAR/,
    /100\.00\s+SAR/,
    /(?:^|[^\d,])50\.00\s+SAR/,
    /3,050\.00\s+SAR/
  ])
    expect(screen.getByLabelText(value)).toBeOnTheScreen();
  expect(
    screen.getByText(translate('coreFinance.accounts.statement.carryover'))
  ).toBeOnTheScreen();
  expect(screen.getByLabelText(/800\.00\s+SAR/)).toBeOnTheScreen();
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.inside')
    })
  );
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/accounts/[id]/statement-operations',
    params: { id: account.id, cycle: 'completed', origin: 'statement' }
  });
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.recordPayment')
    })
  );
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/accounts/[id]/repayment',
    params: { id: account.id }
  });
  fireEvent.press(
    screen.getByRole('button', { name: translate('appShell.navigation.back') })
  );
  expect(router.dismissTo).toHaveBeenCalledWith(`/accounts/${account.id}`);
});

it('preserves the selected reminder period when opening its transactions', async () => {
  const closingDate = '2026-11-05';
  show(false, closingDate);
  await screen.findByTestId('credit-card-statement-detail');
  fireEvent.press(screen.getByRole('button', { name: translate('coreFinance.accounts.statement.inside') }));
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/accounts/[id]/statement-operations',
    params: { id: account.id, cycle: 'completed', origin: 'statement', closingDate }
  });
});

it('masks primary and expanded amounts on an archived card, with read-only history still available', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  show(true);
  await screen.findByTestId('credit-card-statement-detail');
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.breakdown')
    })
  );
  expect(
    screen.getAllByLabelText(translate('designSystem.privacy.hidden')).length
  ).toBeGreaterThanOrEqual(7);
  expect(screen.queryByLabelText(/(?:3,200|3,050|800)\.00\s+SAR/)).toBeNull();
  expect(
    screen.queryByRole('button', {
      name: translate('coreFinance.accounts.statement.recordPayment')
    })
  ).toBeNull();
  expect(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.inside')
    })
  ).toBeOnTheScreen();
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.revealAmounts')
    })
  );
  expect(screen.getByLabelText(/3,050\.00\s+SAR/)).toBeOnTheScreen();
});
