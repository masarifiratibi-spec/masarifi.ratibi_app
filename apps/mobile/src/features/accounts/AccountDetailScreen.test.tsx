import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Alert, Button, PixelRatio, Platform } from 'react-native';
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
import { statementFixture } from '@/test-utils/credit-card-statement-fixture';
import { authenticatedSession } from '@/test-utils/app-shell-fixtures';

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
    dismissTo: jest.fn()
  }
}));

it('returns to the existing list after archiving a cash account', async () => {
  const account = { ...fixtureAccounts[0], type: 'cash' as const };
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(coreFinanceService, 'archiveAccount').mockResolvedValue({
    value: { ...account, status: 'archived' },
    affectedScopes: []
  });
  renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account]
  ]);
  fireEvent.press(screen.getByRole('button', { name: translate('coreFinance.accounts.archive') }));
  await act(async () => {
    alert.mock.calls[0][2]?.[1].onPress?.();
  });
  await waitFor(() => expect(router.dismissTo).toHaveBeenCalledWith('/accounts'));
});

it('explains that a restored account will be available again', () => {
  const account = { ...fixtureAccounts[0], type: 'cash' as const, status: 'archived' as const };
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account]
  ]);
  fireEvent.press(screen.getByRole('button', { name: translate('coreFinance.accounts.restore') }));
  expect(alert.mock.calls[0][1]).toBe(translate('coreFinance.accounts.restoreHelp'));
});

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

it('shows the account shell before its first record read without editable invented data', () => {
  jest
    .spyOn(coreFinanceService, 'getAccount')
    .mockImplementation(() => new Promise(() => {}));
  const view = renderWithProviders(
    <AccountDetailScreen id={fixtureAccounts[0].id} />
  );
  try {
    expect(view.getByTestId('app-bar')).toBeOnTheScreen();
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
    expect(view.getByText(account.name)).toBeOnTheScreen();
    expect(view.getByTestId('account-detail-hero')).toBeOnTheScreen();
    expect(view.getByTestId('account-face-amount')).not.toHaveTextContent(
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
  renderWithQueryData(<AccountDetailScreen id={account.id} cardPage="calculator" />, [
    [coreFinanceKeys.account(account.id), account],
    [coreFinanceKeys.accountBalances(true), []]
  ]);
  fireEvent.changeText(
    screen.getByLabelText(translate('coreFinance.accounts.payoff.balance')),
    '100'
  );
  fireEvent.changeText(
    screen.getByLabelText(
      translate('coreFinance.accounts.journey.monthlyPercent')
    ),
    '1'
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
    <AccountDetailScreen id={account.id} cardPage="calculator" />,
    [
      [coreFinanceKeys.account(account.id), account],
      [coreFinanceKeys.accountBalances(true), []]
    ]
  );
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
  expect(screen.getByRole('header', { name: translate('coreFinance.accounts.detailTitle') })).toBeOnTheScreen();
  expect(screen.getAllByText(account.name)).toHaveLength(1);
  fireEvent.press(screen.getByRole('button', { name: translate('appShell.navigation.back') }));
  expect(router.dismissTo).toHaveBeenCalledWith('/accounts');
  expect(screen.getByTestId('account-detail-hero')).toHaveStyle({
    borderRadius: 17,
    padding: 20
  });
  expect(screen.queryByTestId('account-detail-metadata')).toBeNull();
  expect(screen.queryByTestId('account-row')).toBeNull();
});

it('opens card editing and the calculator from the standalone identity screen', () => {
  const card = {...fixtureAccounts[3], status: 'active' as const, statementDay: 5, paymentDueDay: 28};
  renderWithQueryData(<AccountDetailScreen id={card.id} cardPage="identity" />, [[coreFinanceKeys.account(card.id),card]]);
  expect(screen.getByText(translateDynamic('coreFinance.accounts.identity.monthlyDay', { day: 5 }))).toBeOnTheScreen();
  expect(screen.getByText(translateDynamic('coreFinance.accounts.identity.monthlyDay', { day: 28 }))).toBeOnTheScreen();
  fireEvent.press(screen.getByRole('button',{name:translate('coreFinance.accounts.statement.editCard')}));
  expect(router.push).toHaveBeenCalledWith({pathname:'/accounts/[id]/edit',params:{id:card.id,from:'identity'}});
  fireEvent.press(screen.getByRole('button',{name:translate('coreFinance.accounts.payoff.title')}));
  expect(router.push).toHaveBeenCalledWith({pathname:'/accounts/[id]/calculator',params:{id:card.id}});
  const archive = jest.spyOn(coreFinanceService,'archiveAccount');
  fireEvent.press(screen.getByRole('button',{name:translate('coreFinance.accounts.archive')}));
  expect(router.push).toHaveBeenCalledWith({pathname:'/accounts/[id]/archive',params:{id:card.id}});
  expect(archive).not.toHaveBeenCalled();
});

it('shows the configured credit limit on the identity face and preserves optional terms', () => {
  const card = {
    ...fixtureAccounts[3], creditLimitMinor: 765_432, lastFour: '0012',
    minimumPaymentMinor: 4_321, monthlyInterestRateBasisPoints: 125
  };
  renderWithQueryData(<AccountDetailScreen id={card.id} cardPage="identity" />, [
    [coreFinanceKeys.account(card.id), card]
  ]);
  const face = screen.getByTestId('credit-card-identity-face');
  expect(face).toHaveTextContent(/7,654\.32/);
  expect(face).toHaveTextContent(/•••• 0012/);
  expect(screen.getByText(/1\.25%/)).toBeOnTheScreen();
  expect(screen.getByLabelText(/43\.21/)).toBeOnTheScreen();
  expect(screen.getByText(card.name)).toBeOnTheScreen();
});

it.each(['bank', 'debit_card', 'wallet', 'cash', 'savings', 'other'] as const)(
  'renders a newly created %s with its real balance and account identity',
  (type) => {
    const account = { ...fixtureAccounts[0], id: 'new-account', name: 'My account', institution: null, type, lastFour: type === 'debit_card' ? '0037' : null };
    renderWithQueryData(<AccountDetailScreen id={account.id} />, [
      [coreFinanceKeys.account(account.id), account],
      [coreFinanceKeys.accountBalances(true), [{ accountId: account.id, balanceMinor: 20_019, currencyCode: account.currencyCode }]]
    ]);
    const face = screen.getByTestId('account-detail-hero');
    expect(face).toHaveTextContent(/200\.19/);
    expect(within(face).getByText(account.name)).toBeOnTheScreen();
    expect(within(face).getByText(translate(`coreFinance.accountType.${type}`))).toBeOnTheScreen();
    expect(within(face).queryByText(translate('coreFinance.accounts.setup.creditLimit'))).toBeNull();
    if (account.lastFour) expect(face).toHaveTextContent(/•••• 0037/);
    else expect(face).not.toHaveTextContent(/••••/);
  }
);

it('masks the confirmed debit balance and announces the hidden amount', () => {
  usePreferenceStore.setState({ hideBalances: true });
  const account = { ...fixtureAccounts[0], type: 'debit_card' as const, lastFour: '0093' };
  renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account],
    [coreFinanceKeys.accountBalances(true), [{ accountId: account.id, balanceMinor: 37_219, currencyCode: account.currencyCode }]]
  ]);
  expect(screen.queryByText(/372\.19/)).toBeNull();
  expect(screen.queryByLabelText(/372\.19/)).toBeNull();
  const face = screen.getByTestId('account-detail-hero');
  expect(face.props.accessibilityLabel).toContain(translate('designSystem.privacy.hidden'));
  expect(face).toHaveTextContent(/•••• 0093/);
});

it('omits unconfigured optional fields on a closed credit card and leaves the calculator reachable', () => {
  const account = {
    ...fixtureAccounts[3], status: 'closed' as const, minimumPaymentMinor: null, monthlyInterestRateBasisPoints: null
  };
  renderWithQueryData(<AccountDetailScreen id={account.id} cardPage="identity" />, [[coreFinanceKeys.account(account.id), account]]);
  for (const key of ['minimum', 'interest'] as const) {
    expect(screen.queryByText(translate(`coreFinance.accounts.identity.${key}`))).toBeNull();
  }
  expect(screen.queryByRole('button', { name: translate('coreFinance.accounts.statement.editCard') })).toBeNull();
  expect(screen.queryByRole('button', { name: translate('coreFinance.accounts.archive') })).toBeNull();
  expect(screen.getByRole('button', { name: translate('coreFinance.accounts.payoff.title') })).toBeOnTheScreen();
});

it('hides the credit limit and optional financial terms from the identity face and assistive text', () => {
  usePreferenceStore.setState({ hideBalances: true });
  const card = {
    ...fixtureAccounts[3], creditLimitMinor: 765_432, lastFour: null, minimumPaymentMinor: 4_321, monthlyInterestRateBasisPoints: 125
  };
  renderWithQueryData(<AccountDetailScreen id={card.id} cardPage="identity" />, [[coreFinanceKeys.account(card.id), card]]);
  for (const secret of [/7,654/, /43\.21/, /1\.25%/]) {
    expect(screen.queryByText(secret)).toBeNull();
    expect(screen.queryByLabelText(secret)).toBeNull();
  }
  expect(screen.getByTestId('credit-card-identity-face')).not.toHaveTextContent(/•••• [0-9]{4}/);
  expect(screen.getByTestId('credit-card-identity-face').props.accessibilityLabel).toContain(translate('designSystem.privacy.hidden'));
});

it('cancels archive confirmation back to card identity without a mutation', () => {
  const card = { ...fixtureAccounts[3], status: 'active' as const };
  const archive = jest.spyOn(coreFinanceService, 'archiveAccount');
  renderWithQueryData(<AccountDetailScreen id={card.id} cardPage="archive" />, [
    [coreFinanceKeys.account(card.id), card]
  ]);
  fireEvent.press(screen.getByRole('button', { name: translate('coreFinance.cancel') }));
  expect(router.dismissTo).toHaveBeenCalledWith({pathname:'/accounts/[id]/identity', params:{id:card.id}});
  expect(archive).not.toHaveBeenCalled();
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

  expect(screen.getByTestId('account-face-amount')).toHaveTextContent(
    /-123\.45\s*(?:SAR|ر\.س)/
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

it.each(['ar', 'en'] as const)('gives the empty activity message room to grow in %s', (locale) => {
  const previous = currentLocale();
  changeLocale(locale);
  const account = { ...fixtureAccounts[0], type: 'debit_card' as const };
  const rendered = renderWithQueryData(<AccountDetailScreen id={account.id} />, [
    [coreFinanceKeys.account(account.id), account],
    [coreFinanceKeys.accountBalances(true), []],
    [coreFinanceKeys.transactions({ ...emptyTransactionFilters, accountIds: [account.id] }), { items: [], total: 0, nextCursor: null }]
  ]);
  try {
    const row = screen.getByTestId('account-detail-empty-activity');
    expect(row).toHaveStyle({ minHeight: 60, paddingHorizontal: 16, paddingVertical: 14, justifyContent: 'center' });
    const message = within(row).getByText(translate('coreFinance.accounts.noRecentActivity'));
    expect(message).toHaveStyle({ writingDirection: locale === 'ar' ? 'rtl' : 'ltr' });
    expect(message.props.numberOfLines).toBeUndefined();
    expect(message.props.allowFontScaling).not.toBe(false);
    expect(screen.getByRole('button', { name: translate('coreFinance.home.viewAll') })).toBeOnTheScreen();
  } finally {
    rendered.unmount();
    changeLocale(previous);
  }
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

it('recalculates payoff when the monthly payment changes', async () => {
  const account = {
    ...fixtureAccounts[3],
    statementDay: 7,
    paymentDueDay: 21,
    monthlyInterestRateBasisPoints: 100,
    minimumPaymentMinor: 3_000
  };
  renderWithQueryData(<AccountDetailScreen id={account.id} cardPage="calculator" />, [
    [coreFinanceKeys.account(account.id), account],
    [coreFinanceKeys.accountBalances(true), []]
  ]);

  fireEvent.changeText(
    screen.getByLabelText(translate('coreFinance.accounts.payoff.balance')),
    '100'
  );
  fireEvent.changeText(
    screen.getByLabelText(
      translate('coreFinance.accounts.journey.monthlyPercent')
    ),
    '1'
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

it.each(['١٫٠٠', '۱٫۰۰'])(
  'calculates the payoff from a localized monthly percentage: %s',
  async (rate) => {
    const calculate = jest
      .spyOn(coreFinanceService, 'calculateCreditCardPayoff')
      .mockRejectedValue(new CoreFinanceError('offline'));
    const account = fixtureAccounts[3];
    renderWithQueryData(<AccountDetailScreen id={account.id} cardPage="calculator" />, [
      [coreFinanceKeys.account(account.id), account],
      [coreFinanceKeys.accountBalances(true), []]
    ]);
    fireEvent.changeText(
      screen.getByLabelText(translate('coreFinance.accounts.payoff.balance')),
      '100'
    );
    fireEvent.changeText(
      screen.getByLabelText(
        translate('coreFinance.accounts.journey.monthlyPercent')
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

it('shows the statement balance and opens repayment with the card as destination', async () => {
  const statement = statementFixture();
  renderStatementCard(statement);

  expect(await screen.findByLabelText(/3,200\.00\s+SAR/)).toBeOnTheScreen();
  expect(screen.getByTestId('credit-card-statement')).toHaveTextContent(
    /3,200\s*ر\.س/
  );
  const face = screen.getByTestId('credit-card-identity-button');
  expect(
    within(face).getByText(translate('coreFinance.accounts.setup.creditLimit'))
  ).toBeOnTheScreen();
  expect(face).toHaveTextContent(/10,000\s*ر\.س/);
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

it('shows the same statement and card identity shortcut in English', async () => {
  const previous = currentLocale();
  changeLocale('en');
  try {
    const { unmount } = renderStatementCard(statementFixture());
    try {
      expect(await screen.findByLabelText(/3,200\.00\s+SAR/)).toBeOnTheScreen();
      expect(
        screen.getByTestId('credit-card-identity-button')
      ).toBeOnTheScreen();
      expect(screen.getByTestId('app-bar')).toHaveStyle({
        flexDirection: 'row'
      });
    } finally {
      unmount();
    }
  } finally {
    changeLocale(previous);
  }
});

it('opens the single history entry on All without requesting cycle operations on account detail', async () => {
  const statement = statementFixture();
  const history = jest.spyOn(coreFinanceService, 'listStatementOperations');
  renderStatementCard(statement);
  expect(await screen.findByLabelText(/3,200\.00\s+SAR/)).toBeOnTheScreen();
  expect(screen.queryByTestId('credit-card-next-statement')).toBeNull();
  expect(screen.getAllByRole('button', {
    name: translate('coreFinance.accounts.statement.allActivity')
  })).toHaveLength(1);
  fireEvent.press(
    screen.getByRole('button', {
      name: translate('coreFinance.accounts.statement.detailsLink')
    })
  );
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/accounts/[id]/statement',
    params: { id: statement.accountId }
  });
  fireEvent.press(screen.getByTestId('credit-card-record-purchase'));
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/accounts/[id]/purchase',
    params: { id: statement.accountId }
  });
  fireEvent.press(screen.getByTestId('credit-card-history'));
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/accounts/[id]/statement-operations',
    params: { id: statement.accountId, cycle: 'all' }
  });
  expect(history).not.toHaveBeenCalled();
});

it('offers a first purchase on a new card without inviting repayment of zero debt', async () => {
  renderStatementCard({
    ...statementFixture(),
    signedConfirmedMinor: 0,
    debtMinor: 0,
    creditBalanceMinor: 0,
    status: 'incomplete',
    reason: 'insufficient_history',
    statement: null
  });
  expect(await screen.findByText(translate('coreFinance.accounts.statement.first'))).toBeOnTheScreen();
  expect(screen.getByTestId('credit-card-record-purchase')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: translate('coreFinance.accounts.statement.recordPayment') })).toBeNull();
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
    screen.getByRole('tab', {
      name: translate('coreFinance.accounts.statement.tabCurrent'),
      selected: true
    })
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
    screen.getAllByLabelText(translate('designSystem.privacy.hidden')).length
  ).toBeGreaterThan(0);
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

it('masks card overview amounts and accessible values until revealed', async () => {
  usePreferenceStore.setState({ hideBalances: true });
  renderStatementCard(statementFixture());
  expect(await screen.findAllByLabelText(translate('designSystem.privacy.hidden'))).not.toHaveLength(0);
  expect(
    screen.getAllByLabelText(translate('designSystem.privacy.hidden')).length
  ).toBeGreaterThan(2);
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
  fireEvent.press(screen.getByTestId('credit-card-identity-button'));
  expect(router.push).toHaveBeenCalledWith({pathname: '/accounts/[id]/identity', params: {id:fixtureAccounts[3].id}});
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
