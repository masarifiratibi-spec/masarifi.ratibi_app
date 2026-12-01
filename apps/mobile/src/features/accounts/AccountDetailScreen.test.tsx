import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Button, PixelRatio, Platform } from 'react-native';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';

import { emptyTransactionFilters } from '@/domain/core-finance';
import {
  coreFinanceKeys,
  invalidateCoreFinanceScopes,
  useCoreFinanceMutation
} from '@/features/core-finance/core-finance-queries';
import {
  changeLocale,
  currentLocale,
  translate,
  translateDynamic
} from '@/localization/i18n';
import {
  fixtureAccounts,
  fixtureCategories,
  fixtureTransactions,
  makeTransaction
} from '@/test-utils/core-finance-fixtures';
import { renderWithProviders, renderWithQueryData } from '@/test-utils/render';
import { AccountDetailScreen } from './AccountDetailScreen';
import { CardStatementOperationsScreen } from './CardStatementOperationsScreen';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import {
  CoreFinanceError,
  type CreditCardStatementResponse
} from '@/services/contracts/core-finance-service';
import { formatDate } from '@/utils/format-financial-value';
import { elevation, lightThemeColors } from '@/design-system/tokens';
import { authenticatedSession } from '@/test-utils/app-shell-fixtures';

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
    dismissTo: jest.fn()
  }
}));

const originalPlatform = Platform.OS;
const previousSession = useAppShellStore.getState().session;
const previousQuiescing = useAppShellStore.getState().logoutQuiescingOwnerId;

afterEach(() => {
  jest.restoreAllMocks();
  usePreferenceStore.setState({
    hideBalances: false,
    locale: 'en',
    direction: 'ltr'
  });
  useAppShellStore.setState({
    session: previousSession,
    logoutQuiescingOwnerId: previousQuiescing
  });
  Object.defineProperty(Platform, 'OS', {
    configurable: true,
    value: originalPlatform
  });
});

function openPayoffCalculator() {
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.payoff.title')
    })
  );
}

function openCardSettings() {
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.settings')
    })
  );
}

it('shows the account shell before its first record read without editable invented data', () => {
  jest
    .spyOn(coreFinanceService, 'getAccount')
    .mockImplementation(() => new Promise(() => {}));
  const view = renderWithProviders(
    <AccountDetailScreen id={fixtureAccounts[0].id} />
  );
  try {
    expect(view.getByTestId('account-detail-masthead')).toBeOnTheScreen();
    expect(
      view.queryByText(translate('coreFinance.accounts.missing'))
    ).toBeNull();
    expect(view.queryByText(translate('coreFinance.accounts.edit'))).toBeNull();
  } finally {
    view.unmount();
  }
});

it('shows known account details before its separate balance read finishes', () => {
  const balances = jest
    .spyOn(coreFinanceService, 'listAccountBalances')
    .mockImplementation(() => new Promise(() => {}));
  const account = fixtureAccounts[0];
  const view = renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account]
  ]);
  try {
    expect(view.getByTestId('account-detail-masthead-title')).toHaveTextContent(
      account.name
    );
    expect(view.getByTestId('account-detail-hero')).toBeOnTheScreen();
    expect(view.getByTestId('financial-pulse-statement')).not.toHaveTextContent(
      '0.00'
    );
  } finally {
    view.unmount();
    balances.mockRestore();
  }
});

it('calculates entered payoff values immediately without a network request', async () => {
  const remote = jest
    .spyOn(coreFinanceService, 'calculateCreditCardPayoff')
    .mockRejectedValue(new CoreFinanceError('offline'));
  const account = fixtureAccounts[3];
  renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account],
    [coreFinanceKeys.accountBalances(true), []]
  ]);
  openCardSettings();
  openPayoffCalculator();
  fireEvent.changeText(
    screen.getByLabelText(translate('coreFinance.accounts.payoff.balance')),
    '100'
  );
  fireEvent.changeText(
    screen.getByLabelText(
      translate('coreFinance.accounts.payoff.rateBasisPoints')
    ),
    '100'
  );
  fireEvent.changeText(
    screen.getByLabelText(translate('coreFinance.accounts.payoff.payment')),
    '30'
  );
  fireEvent.press(
    screen.getByText(translate('coreFinance.accounts.payoff.calculate'))
  );

  expect(
    await screen.findByText(
      translateDynamic('coreFinance.accounts.payoff.months', { months: 4 })
    )
  ).toBeTruthy();
  expect(remote).not.toHaveBeenCalled();
});

it('hides the saved minimum payment when financial privacy is enabled', () => {
  usePreferenceStore.setState({ hideBalances: true });
  const account = { ...fixtureAccounts[3], minimumPaymentMinor: 12_345 };
  const rendered = renderWithQueryData(
    <AccountDetailScreen id={account.id} />,
    [
      [coreFinanceKeys.account(account.id), account],
      [coreFinanceKeys.accountBalances(true), []]
    ]
  );
  openCardSettings();
  expect(screen.queryByText(/123[.,]45/)).toBeNull();
  expect(
    screen.getByText(
      translate('coreFinance.accounts.statement.revealForPayoff')
    )
  ).toBeOnTheScreen();
  rendered.unmount();
  usePreferenceStore.setState({ hideBalances: false });
});

it('shows derived balance and account management actions', () => {
  const account = fixtureAccounts[0];
  renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account],
    [
      coreFinanceKeys.accountBalances(true),
      [
        {
          accountId: account.id,
          balanceMinor: account.openingBalanceMinor,
          currencyCode: account.currencyCode
        }
      ]
    ]
  ]);
  expect(screen.getAllByText(account.name).length).toBeGreaterThan(0);
  expect(
    screen.getByText(translate('coreFinance.accounts.balanceCurrent'))
  ).toBeTruthy();
  expect(screen.getByText(translate('coreFinance.accounts.edit'))).toBeTruthy();
  expect(
    screen.getByTestId('account-detail-hero').props.accessibilityLabel
  ).toContain(translate('coreFinance.accounts.automaticTrackingEnabled'));
  expect(
    screen.getByText(translate('coreFinance.action.transfer'))
  ).toBeTruthy();
  expect(screen.getByTestId('account-detail-masthead-title')).toHaveTextContent(
    account.name
  );
  expect(
    screen.queryByLabelText(translate('appShell.navigation.back'))
  ).toBeNull();
  expect(screen.getByTestId('account-detail-masthead')).toHaveStyle({
    paddingBottom: 8,
    paddingTop: 8
  });
  expect(screen.getByTestId('account-detail-hero')).toHaveStyle({
    borderRadius: 16,
    marginBottom: 14,
    minHeight: 129,
    padding: 20
  });
  expect(screen.queryByTestId('account-detail-metadata')).toBeNull();
  expect(screen.queryByTestId('account-row')).toBeNull();
});

it('keeps the minus sign on a negative account balance', () => {
  const account = fixtureAccounts[0];
  renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account],
    [
      coreFinanceKeys.accountBalances(true),
      [
        {
          accountId: account.id,
          balanceMinor: -12_345,
          currencyCode: account.currencyCode
        }
      ]
    ]
  ]);

  expect(screen.getByTestId('financial-pulse-statement')).toHaveTextContent(
    '-123.45 SAR'
  );
});

it('shows when automatic tracking is disabled for the account', () => {
  const account = { ...fixtureAccounts[0], automaticTrackingEnabled: false };
  renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account],
    [coreFinanceKeys.accountBalances(true), []]
  ]);
  expect(
    screen.getByTestId('account-detail-hero').props.accessibilityLabel
  ).toContain(translate('coreFinance.accounts.automaticTrackingDisabled'));
});

it('keeps closed accounts read-only', () => {
  const account = { ...fixtureAccounts[0], status: 'closed' as const };
  renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account],
    [coreFinanceKeys.accountBalances(true), []]
  ]);

  expect(screen.queryByText(translate('coreFinance.accounts.edit'))).toBeNull();
  expect(
    screen.queryByText(translate('coreFinance.accounts.archive'))
  ).toBeNull();
  expect(
    screen.queryByText(translate('coreFinance.accounts.restore'))
  ).toBeNull();
  expect(
    screen.queryByText(translate('coreFinance.action.transfer'))
  ).toBeNull();
});

it('opens account activity in transaction details', () => {
  const account = fixtureAccounts[0];
  const transaction = fixtureTransactions[0];
  renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account],
    [
      coreFinanceKeys.accountBalances(true),
      [
        {
          accountId: account.id,
          balanceMinor: account.openingBalanceMinor,
          currencyCode: account.currencyCode
        }
      ]
    ],
    [
      coreFinanceKeys.transactions({
        ...emptyTransactionFilters,
        accountIds: [account.id]
      }),
      { items: [transaction], nextCursor: null, total: 1 }
    ],
    [coreFinanceKeys.categories(true), fixtureCategories]
  ]);

  fireEvent.press(screen.getByText(transaction.title));
  expect(router.push).toHaveBeenCalledWith(`/transactions/${transaction.id}`);
});

// Build8 showed +100 for an outgoing transfer while the account balance fell by 100.
it.each([
  ['ios', 0, '-100.00 SAR'],
  ['ios', 1, '+100.00 SAR'],
  ['android', 0, '+100.00 SAR']
] as const)(
  'shows the transfer from the %s account %i perspective',
  (platform, accountIndex, amount) => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: platform
    });
    const source = fixtureAccounts[0];
    const destination = fixtureAccounts[1];
    const account = fixtureAccounts[accountIndex];
    const transaction = makeTransaction(1, {
      type: 'transfer',
      title: 'QA transfer',
      amountMinor: 10_000,
      accountId: source.id,
      destinationAccountId: destination.id,
      categoryId: null
    });
    renderWithQueryData(<AccountDetailScreen id={account.id} />, [
      [coreFinanceKeys.account(account.id), account],
      [coreFinanceKeys.accountBalances(true), []],
      [
        coreFinanceKeys.transactions({
          ...emptyTransactionFilters,
          accountIds: [account.id]
        }),
        { items: [transaction], nextCursor: null, total: 1 }
      ]
    ]);

    expect(
      screen.getByTestId(`account-transaction-amount-${transaction.id}`)
    ).toHaveTextContent(amount);
  }
);

it('reuses the RTL transaction card for recent account activity', () => {
  jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1);
  usePreferenceStore.setState({ direction: 'rtl', locale: 'ar' });
  const account = fixtureAccounts[0];
  const transaction = fixtureTransactions[0];
  const rendered = renderWithQueryData(
    <AccountDetailScreen id={account.id} />,
    [
      [coreFinanceKeys.account(account.id), account],
      [coreFinanceKeys.accountBalances(true), []],
      [
        coreFinanceKeys.transactions({
          ...emptyTransactionFilters,
          accountIds: [account.id]
        }),
        { items: [transaction], nextCursor: null, total: 1 }
      ]
    ]
  );

  expect(
    screen.getByTestId(`account-transaction-row-${transaction.id}`)
  ).toHaveStyle({ direction: 'ltr', flexDirection: 'row-reverse' });
  expect(
    screen.getByTestId(`account-transaction-amount-${transaction.id}`)
  ).toHaveStyle({
    alignItems: 'flex-start',
    flexShrink: 0,
    maxWidth: '45%'
  });
  expect(screen.getByTestId('account-detail-activity-header')).toHaveStyle({
    direction: 'ltr',
    flexDirection: 'row-reverse'
  });
  expect(screen.getByTestId('account-detail-activity-card')).toHaveStyle({
    backgroundColor: lightThemeColors.surfaces.card,
    borderColor: lightThemeColors.borders.default,
    borderRadius: 16,
    overflow: 'hidden',
    shadowOpacity: elevation.card.shadowOpacity
  });

  rendered.unmount();
  usePreferenceStore.setState({ direction: 'ltr', locale: 'en' });
});

it('shows card terms and calculates an integer-safe payoff', async () => {
  const account = {
    ...fixtureAccounts[3],
    statementDay: 7,
    paymentDueDay: 21,
    monthlyInterestRateBasisPoints: 100,
    minimumPaymentMinor: 3_000
  };
  renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account],
    [coreFinanceKeys.accountBalances(true), []]
  ]);

  expect(
    screen.queryByText(translate('coreFinance.accounts.setup.statementDay'))
  ).toBeNull();
  fireEvent.press(
    within(screen.getByTestId('account-detail-masthead')).getByRole('button', {
      name: translate('coreFinance.accounts.statement.headerSettings')
    })
  );
  expect(
    screen.queryByLabelText(translate('coreFinance.accounts.payoff.balance'))
  ).toBeNull();
  openPayoffCalculator();

  expect(
    screen.getByText(translate('coreFinance.accounts.setup.statementDay'))
  ).toBeTruthy();
  expect(
    screen.getByText(translate('coreFinance.accounts.setup.dueDay'))
  ).toBeTruthy();
  fireEvent.changeText(
    screen.getByLabelText(translate('coreFinance.accounts.payoff.balance')),
    '100'
  );
  fireEvent.changeText(
    screen.getByLabelText(
      translate('coreFinance.accounts.payoff.rateBasisPoints')
    ),
    '100'
  );
  fireEvent.changeText(
    screen.getByLabelText(translate('coreFinance.accounts.payoff.payment')),
    '30'
  );
  fireEvent.press(
    screen.getByText(translate('coreFinance.accounts.payoff.calculate'))
  );

  await screen.findByText(
    translateDynamic('coreFinance.accounts.payoff.months', { months: 4 })
  );
  fireEvent.changeText(
    screen.getByLabelText(translate('coreFinance.accounts.payoff.payment')),
    '60'
  );
  expect(
    screen.queryByText(translateDynamic('coreFinance.accounts.payoff.months', { months: 4 }))
  ).toBeNull();
  fireEvent.press(screen.getByText(translate('coreFinance.accounts.payoff.calculate')));
  expect(
    screen.getByText(translateDynamic('coreFinance.accounts.payoff.months', { months: 2 }))
  ).toBeOnTheScreen();
});

it.each(['١٠٠', '۱۰۰'])(
  'calculates the payoff from a localized basis-point rate: %s',
  async (rate) => {
    const calculate = jest
      .spyOn(coreFinanceService, 'calculateCreditCardPayoff')
      .mockRejectedValue(new CoreFinanceError('offline'));
    const account = fixtureAccounts[3];
    renderWithQueryData(<AccountDetailScreen id={account.id} />, [
      [coreFinanceKeys.account(account.id), account],
      [coreFinanceKeys.accountBalances(true), []]
    ]);
    openCardSettings();
    openPayoffCalculator();
    fireEvent.changeText(
      screen.getByLabelText(translate('coreFinance.accounts.payoff.balance')),
      '100'
    );
    fireEvent.changeText(
      screen.getByLabelText(
        translate('coreFinance.accounts.payoff.rateBasisPoints')
      ),
      rate
    );
    fireEvent.changeText(
      screen.getByLabelText(translate('coreFinance.accounts.payoff.payment')),
      '30'
    );
    fireEvent.press(
      screen.getByText(translate('coreFinance.accounts.payoff.calculate'))
    );
    expect(
      await screen.findByText(
        translateDynamic('coreFinance.accounts.payoff.months', { months: 4 })
      )
    ).toBeTruthy();
    expect(calculate).not.toHaveBeenCalled();
  }
);

function statementFixture(): Extract<
  CreditCardStatementResponse,
  { status: 'available' }
> {
  return {
    accountId: fixtureAccounts[3].id,
    currencyCode: 'SAR',
    timeZone: 'Asia/Riyadh',
    calculatedAt: '2026-12-01T12:00:00Z',
    ledgerVersion: 10,
    requestId: 'qa-statement',
    status: 'available',
    reason: null,
    signedConfirmedMinor: -400000,
    debtMinor: 400000,
    creditBalanceMinor: 0,
    configuredCreditLimitMinor: 1000000,
    estimatedAvailableMinor: 600000,
    overLimitMinor: 0,
    configuredMinimumPaymentMinor: 80000,
    statement: {
      closingDate: '2026-11-05',
      periodStartInclusive: '2026-10-05T21:00:00Z',
      periodEndExclusive: '2026-11-05T21:00:00Z',
      dueDate: '2026-12-03',
      signedCarryoverMinor: -100000,
      signedOpeningInPeriodMinor: 0,
      closingDebtMinor: 320000,
      repaymentsAppliedMinor: 0,
      otherCreditsAppliedMinor: 0,
      remainingDueMinor: 320000,
      nextClosingDate: '2026-12-05',
      nextPeriodStartInclusive: '2026-11-05T21:00:00Z',
      newCyclePurchasesMinor: 80000,
      newCycleRefundsMinor: 0,
      otherNewCycleDebitsMinor: 0,
      estimationBasis: 'recorded_occurrence_time',
      allocationPolicy: 'oldest_debt_first'
    }
  };
}

function PostedTransferFixture({ onPost }: { onPost: () => void }) {
  const client = useQueryClient();
  const affectedScopes = ['transactions', 'accounts.balances'];
  const mutation = useCoreFinanceMutation(async () => {
    onPost();
    return { value: undefined, affectedScopes };
  });
  return (
    <>
      <Button
        title="Post transfer receipt"
        onPress={() => mutation.mutate(undefined)}
      />
      <Button
        title="Refresh statement snapshot"
        onPress={() => void invalidateCoreFinanceScopes(client, affectedScopes)}
      />
    </>
  );
}

function renderStatementCard(
  response: CreditCardStatementResponse | Error,
  onPost?: () => void
) {
  useAppShellStore.setState({
    session: authenticatedSession,
    logoutQuiescingOwnerId: null
  });
  const account = { ...fixtureAccounts[3], status: 'active' as const };
  const request = jest.spyOn(coreFinanceService, 'getCreditCardStatement');
  if (response instanceof Error) request.mockRejectedValue(response);
  else request.mockResolvedValue(response);
  const view = renderWithQueryData(
    <>
      {onPost ? <PostedTransferFixture onPost={onPost} /> : null}
      <AccountDetailScreen id={account.id} />
    </>,
    [
      [coreFinanceKeys.account(account.id), account],
      [coreFinanceKeys.accountBalances(true, authenticatedSession.userId), []],
      [
        coreFinanceKeys.transactions({
          ...emptyTransactionFilters,
          accountIds: [account.id]
        }),
        { items: [], nextCursor: null }
      ]
    ]
  );
  return { ...view, request };
}

it('separates statement debt and upcoming purchases and opens transfer with the card as destination', async () => {
  const statement = statementFixture();
  renderStatementCard(statement);

  const latest = await screen.findByTestId('credit-card-next-statement');
  expect(latest).toHaveTextContent(/800\s*ر\.س/);
  expect(screen.getByTestId('credit-card-statement')).toHaveTextContent(
    /3,200\s*ر\.س/
  );
  expect(screen.getByTestId('credit-card-overview')).toHaveTextContent(
    /4,000\s*ر\.س/
  );
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.recordPayment')
    })
  );
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/accounts/[id]/repayment',
    params: { id: statement.accountId }
  });
});

it('shows the same statement and settings shortcut in English', async () => {
  const previous = currentLocale();
  changeLocale('en');
  try {
    const { unmount } = renderStatementCard(statementFixture());
    try {
      const upcoming = await screen.findByTestId('credit-card-next-statement');
      expect(upcoming).toHaveTextContent(/800\.00\s+SAR/);
      expect(
        screen.getByRole('button', { name: 'Settings' })
      ).toBeOnTheScreen();
      expect(screen.getByTestId('account-detail-masthead')).toHaveStyle({
        flexDirection: 'row'
      });
    } finally {
      unmount();
    }
  } finally {
    changeLocale(previous);
  }
});

it('opens the dedicated activity list for the chosen cycle without requesting pages on account detail', async () => {
  const statement = statementFixture();
  const history = jest.spyOn(coreFinanceService, 'listStatementOperations');
  renderStatementCard(statement);
  await screen.findByTestId('credit-card-next-statement');
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.nextOperations')
    })
  );
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/accounts/[id]/statement-operations',
    params: { id: statement.accountId, cycle: 'next' }
  });
  const breakdownLabel = translate('coreFinance.accounts.statement.breakdown');
  const routeCalls = jest.mocked(router.push).mock.calls.length;
  fireEvent.press(
    screen.getByRole('button', { name: breakdownLabel, expanded: false })
  );
  expect(
    screen.getByRole('button', { name: breakdownLabel, expanded: true })
  ).toBeOnTheScreen();
  expect(router.push).toHaveBeenCalledTimes(routeCalls);
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.detailsLink')
    })
  );
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/accounts/[id]/statement-operations',
    params: { id: statement.accountId, cycle: 'completed' }
  });
  expect(history).not.toHaveBeenCalled();
});

function renderStatementOperations(
  statement: CreditCardStatementResponse,
  cycle: 'completed' | 'next',
  account = fixtureAccounts[3]
) {
  useAppShellStore.setState({
    session: authenticatedSession,
    logoutQuiescingOwnerId: null
  });
  const request = jest
    .spyOn(coreFinanceService, 'getCreditCardStatement')
    .mockResolvedValue(statement);
  renderWithQueryData(
    <CardStatementOperationsScreen accountId={account.id} cycle={cycle} />,
    [[coreFinanceKeys.account(account.id), account]]
  );
  return request;
}

it('pages the recorded operations, labels corrections, and shows the signed posting rather than transfer principal', async () => {
  const statement = statementFixture();
  const entry = {
    ...makeTransaction(9, {
      title: 'Original transfer',
      type: 'transfer',
      status: 'reversed',
      amountMinor: 20_000
    }),
    statementSignedMinor: -725
  };
  const reversal = {
    ...makeTransaction(10, {
      title: 'Card correction',
      type: 'reversal',
      amountMinor: 20_000
    }),
    statementSignedMinor: 725
  };
  const history = jest
    .spyOn(coreFinanceService, 'listStatementOperations')
    .mockResolvedValueOnce({
      items: [entry],
      nextCursor: 'page-2',
      ledgerVersion: statement.ledgerVersion
    })
    .mockResolvedValueOnce({
      items: [reversal],
      nextCursor: null,
      ledgerVersion: statement.ledgerVersion
    });
  renderStatementOperations(statement, 'completed');
  expect(await screen.findByText(/-7\.25\s+SAR/)).toBeOnTheScreen();
  expect(screen.queryByText(/^\u2066200\.00\s+SAR\u2069$/)).toBeNull();
  expect(
    screen.getByText(translate('coreFinance.accounts.statement.operationsNote'))
  ).toBeOnTheScreen();
  expect(
    screen.getByRole('button', {
      name: new RegExp(translate('coreFinance.status.reversed'))
    })
  ).toBeOnTheScreen();
  const filters = {
    accountId: statement.accountId,
    from: statement.statement.periodStartInclusive,
    before: statement.statement.periodEndExclusive,
    asOf: statement.calculatedAt
  };
  expect(history).toHaveBeenCalledWith(filters, null, expect.anything());
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.moreOperations')
    })
  );
  expect(await screen.findByText(/\+7\.25\s+SAR/)).toBeOnTheScreen();
  expect(history).toHaveBeenCalledWith(filters, 'page-2', expect.anything());
  fireEvent.press(
    screen.getByRole('button', {
      name: new RegExp(translate('coreFinance.type.reversal'))
    })
  );
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/transactions/[id]',
    params: { id: reversal.id, origin: 'card-statement' }
  });
  fireEvent.press(
    screen.getByRole('button', { name: translate('appShell.navigation.back') })
  );
  expect(router.dismissTo).toHaveBeenCalledWith(
    `/accounts/${statement.accountId}`
  );
});

it('identifies incoming repayments without labeling outgoing card transfers as repayments', async () => {
  const statement = statementFixture();
  const incoming = makeTransaction(20, {
    type: 'transfer', title: 'From bank', accountId: 'bank',
    destinationAccountId: statement.accountId
  });
  const outgoing = makeTransaction(21, {
    type: 'transfer', title: 'To bank', accountId: statement.accountId,
    destinationAccountId: 'bank'
  });
  jest.spyOn(coreFinanceService, 'listStatementOperations').mockResolvedValue({
    items: [
      { ...incoming, statementSignedMinor: 10000 },
      { ...outgoing, statementSignedMinor: -10000 }
    ],
    nextCursor: null, ledgerVersion: statement.ledgerVersion
  });
  renderStatementOperations(statement, 'next');
  const incomingRow = await screen.findByRole('button', { name: /From bank/ });
  const repayment = translate('coreFinance.accounts.statement.incomingRepayment');
  expect(within(incomingRow).getByText(repayment)).toBeOnTheScreen();
  const outgoingRow = screen.getByRole('button', { name: /To bank/ });
  expect(within(outgoingRow).getByText(translate('coreFinance.type.transfer'))).toBeOnTheScreen();
});

it('shows the current cycle window in the card timezone and masks its purchase total', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  const statement = statementFixture();
  jest.spyOn(coreFinanceService, 'listStatementOperations').mockResolvedValue({
    items: [],
    nextCursor: null,
    ledgerVersion: statement.ledgerVersion
  });
  renderStatementOperations(statement, 'next');
  await screen.findByText(
    translate('coreFinance.accounts.statement.noCycleOperations')
  );
  expect(
    screen.getByText(
      translate('coreFinance.accounts.statement.currentCycleActivity')
    )
  ).toBeOnTheScreen();
  const locale = currentLocale();
  expect(
    screen.getByText(
      formatDate(Date.UTC(2026, 10, 6), locale, 'UTC') +
        ' – ' +
        formatDate(Date.UTC(2026, 11, 5), locale, 'UTC')
    )
  ).toBeOnTheScreen();
  expect(
    screen.getByLabelText(translate('designSystem.privacy.hidden'))
  ).toBeOnTheScreen();
  expect(screen.queryByText(/800\.00/)).toBeNull();
});

it('does not use card statement data for a bank account history route', () => {
  const history = jest.spyOn(coreFinanceService, 'listStatementOperations');
  const request = renderStatementOperations(
    statementFixture(),
    'next',
    fixtureAccounts[0]
  );
  expect(
    screen.getByText(translate('coreFinance.accounts.statement.unavailable'))
  ).toBeOnTheScreen();
  expect(request).not.toHaveBeenCalled();
  expect(history).not.toHaveBeenCalled();
});

it('masks estimates and sensitive accessibility values with the breakdown open', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  renderStatementCard(statementFixture());
  await screen.findByTestId('credit-card-next-statement');
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.breakdown')
    })
  );
  expect(
    screen.getAllByLabelText(translate('designSystem.privacy.hidden')).length
  ).toBeGreaterThan(5);
  expect(screen.queryAllByText(/^(?:3,200|4,000|800)$/)).toHaveLength(0);
  expect(
    screen.queryAllByLabelText(/(?:3,200|4,000|800)\.00\s+SAR/)
  ).toHaveLength(0);
  expect(screen.queryByRole('progressbar')).toBeNull();
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.revealAmounts')
    })
  );
  expect(screen.getByLabelText(/4,000\.00\s+SAR/)).toBeOnTheScreen();
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.hideAmounts')
    })
  );
  expect(screen.queryByLabelText(/4,000\.00\s+SAR/)).toBeNull();
});

it('shows that a positive position is a credit balance and the completed statement is settled', async () => {
  const statement = statementFixture();
  renderStatementCard({
    ...statement,
    signedConfirmedMinor: 2500,
    debtMinor: 0,
    creditBalanceMinor: 2500,
    statement: { ...statement.statement, remainingDueMinor: 0 }
  });
  expect(
    await screen.findByText(
      translate('coreFinance.accounts.statement.currentCredit')
    )
  ).toBeOnTheScreen();
  expect(
    screen.getByText(translate('coreFinance.accounts.statement.noAmountDue'))
  ).toBeOnTheScreen();
  expect(
    screen.queryByText(translate('coreFinance.accounts.statement.currentDebt'))
  ).toBeNull();
});

it('keeps card controls reachable when the server has no statement endpoint', async () => {
  renderStatementCard(new CoreFinanceError('not_found'));
  expect(
    await screen.findByText(
      translate('coreFinance.accounts.statement.unavailable')
    )
  ).toBeOnTheScreen();
  expect(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.recordPayment')
    })
  ).toBeOnTheScreen();
  openCardSettings();
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.editCard')
    })
  );
  expect(router.push).toHaveBeenCalledWith(
    `/accounts/${fixtureAccounts[3].id}/edit`
  );
  expect(screen.queryByTestId('credit-card-next-statement')).toBeNull();
});

it('refreshes the visible statement with authoritative amounts after a recorded payment', async () => {
  const statement = statementFixture();
  const { request } = renderStatementCard(statement, () => {
    request.mockResolvedValue({
      ...statement,
      ledgerVersion: statement.ledgerVersion + 1,
      signedConfirmedMinor: -300000,
      debtMinor: 300000,
      statement: {
        ...statement.statement,
        repaymentsAppliedMinor: 100000,
        remainingDueMinor: 220000
      }
    });
  });
  await screen.findByLabelText(/3,200\.00\s+SAR/);
  fireEvent.press(
    screen.getByRole('button', { name: 'Post transfer receipt' })
  );
  expect(await screen.findByLabelText(/2,200\.00\s+SAR/)).toBeOnTheScreen();
  expect(screen.getByTestId('credit-card-overview')).toHaveTextContent(
    /3,000\s*ر\.س/
  );
  expect(screen.queryByLabelText(/3,200\.00\s+SAR/)).toBeNull();
});

it('labels estimates as saved when the network pauses a refresh', async () => {
  const { unmount } = renderStatementCard(statementFixture(), () => {});
  await screen.findByLabelText(/3,200\.00\s+SAR/);
  try {
    act(() => onlineManager.setOnline(false));
    fireEvent.press(
      screen.getByRole('button', { name: 'Refresh statement snapshot' })
    );
    expect(
      await screen.findByText(
        translate('coreFinance.accounts.statement.cached')
      )
    ).toBeOnTheScreen();
    expect(screen.getByLabelText(/3,200\.00\s+SAR/)).toBeOnTheScreen();
  } finally {
    unmount();
    act(() => onlineManager.setOnline(true));
  }
});

it('retains a labeled estimate after a transient refresh failure and clears it after an authoritative denial', async () => {
  let code: 'offline' | 'not_found' = 'offline';
  const { request } = renderStatementCard(statementFixture(), () => {
    request.mockRejectedValue(new CoreFinanceError(code));
  });
  await screen.findByLabelText(/3,200\.00\s+SAR/);
  const post = () =>
    fireEvent.press(
      screen.getByRole('button', { name: 'Post transfer receipt' })
    );
  post();
  expect(
    await within(screen.getByTestId('credit-card-statement')).findByText(
      translate('coreFinance.state.refreshFailedSnapshot')
    )
  ).toBeOnTheScreen();
  expect(screen.getByLabelText(/3,200\.00\s+SAR/)).toBeOnTheScreen();
  code = 'not_found';
  post();
  expect(
    await screen.findByText(
      translate('coreFinance.accounts.statement.unavailable')
    )
  ).toBeOnTheScreen();
  expect(screen.queryByLabelText(/3,200\.00\s+SAR/)).toBeNull();
  expect(screen.queryByTestId('credit-card-next-statement')).toBeNull();
});
