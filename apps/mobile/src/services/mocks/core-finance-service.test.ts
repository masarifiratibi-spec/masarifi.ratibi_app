import { emptyTransactionFilters } from '@/domain/core-finance';
import { CoreFinanceRepository } from '@/storage/core-finance-repository';
import {
  fixtureAccounts,
  fixtureCategories,
  fixtureTransactions,
  makeTransaction
} from '@/test-utils/core-finance-fixtures';
import {
  createDemoCoreFinanceService,
  createMockCoreFinanceService,
  createProductionCoreFinanceService
} from './core-finance-service';
import { createMockExchangeRateService } from './exchange-rate-service';

function service() {
  return createMockCoreFinanceService(
    new CoreFinanceRepository({
      accounts: fixtureAccounts,
      categories: fixtureCategories,
      transactions: fixtureTransactions.slice(0, 30)
    })
  );
}

it('starts production with one zero-balance default account and no fixture transactions', async () => {
  const production = createProductionCoreFinanceService();

  expect(await production.listAccounts()).toEqual([
    expect.objectContaining({
      name: 'Masarifi',
      currencyCode: 'SAR',
      openingBalanceMinor: 0,
      isDefault: true,
      status: 'active'
    })
  ]);
  expect(
    (await production.listTransactions(emptyTransactionFilters, null, 50)).items
  ).toEqual([]);
  expect(await production.listCategories()).toHaveLength(19);
});

it('can start a client-demo ledger with showcase accounts and transactions', async () => {
  const demo = createDemoCoreFinanceService();

  const accounts = await demo.listAccounts();
  const transactions = await demo.listTransactions(
    emptyTransactionFilters,
    null,
    50
  );
  const summary = await demo.getHomeSummary('SAR');

  expect(accounts.length).toBeGreaterThanOrEqual(3);
  expect(accounts.some((account) => account.id === 'account-default')).toBe(
    true
  );
  expect(transactions.items.length).toBeGreaterThanOrEqual(8);
  expect(summary.dataState).toBe('ready');
  expect(summary.totalBalanceMinor).toBeGreaterThan(0);
  expect(summary.periodIncomeMinor).toBeGreaterThan(0);
  expect(summary.periodExpenseMinor).toBeGreaterThan(0);
});

it('uses client-demo data from production factory only when the demo flag is enabled', async () => {
  const previous = process.env.EXPO_PUBLIC_DEMO_MODE;
  try {
    delete process.env.EXPO_PUBLIC_DEMO_MODE;
    expect(
      (
        await createProductionCoreFinanceService().listTransactions(
          emptyTransactionFilters
        )
      ).items
    ).toEqual([]);

    process.env.EXPO_PUBLIC_DEMO_MODE = '1';
    expect(
      (
        await createProductionCoreFinanceService().listTransactions(
          emptyTransactionFilters
        )
      ).items.length
    ).toBeGreaterThan(0);
  } finally {
    if (previous === undefined) {
      delete process.env.EXPO_PUBLIC_DEMO_MODE;
    } else {
      process.env.EXPO_PUBLIC_DEMO_MODE = previous;
    }
  }
});

it('derives Home from accounts and eligible ledger records', async () => {
  const summary = await service().getHomeSummary('SAR');
  expect(summary.activeAccountCount).toBe(3);
  expect(summary.recentTransactions).toHaveLength(5);
  expect(summary.totalBalanceMinor).toBeGreaterThan(0);
  expect(summary.isEstimated).toBe(true);
  expect(summary.reviewCount).toBeGreaterThan(0);
  expect(summary.pendingSyncCount).toBeGreaterThan(0);
  expect(summary.periodExpenseMinor).toBeGreaterThan(0);
});

it('keeps two recent expenses visible when five newer incomes precede them', async () => {
  const transactions = Array.from({ length: 7 }, (_, index) =>
    makeTransaction(index + 1, {
      id: `home-${index}`,
      type: index < 5 ? 'income' : 'expense',
      occurredAt: Date.UTC(2040, 0, 8) - index * 60_000,
      reviewStatus: 'none'
    })
  );
  const sut = createMockCoreFinanceService(
    new CoreFinanceRepository({
      accounts: fixtureAccounts,
      categories: fixtureCategories,
      transactions
    })
  );
  const summary = await sut.getHomeSummary('SAR');
  expect(
    summary.recentTransactions
      .filter((item) => item.type === 'expense')
      .map((item) => item.id)
  ).toEqual(['home-5', 'home-6']);
  expect(
    summary.recentTransactions
      .filter((item) => item.type === 'income')
      .slice(0, 2)
      .map((item) => item.id)
  ).toEqual(['home-0', 'home-1']);
  expect(summary.recentTransactions).toHaveLength(5);
});

it('converts account balances toward the profile currency and excludes incomparable period totals', async () => {
  const usdAccount = {
    ...fixtureAccounts[2],
    id: 'usd-only',
    currencyCode: 'USD',
    openingBalanceMinor: 100_00
  };
  const usdExpense = makeTransaction(90, {
    id: 'usd-expense',
    accountId: usdAccount.id,
    currencyCode: 'USD',
    amountMinor: 25_00,
    type: 'expense'
  });
  const sut = createMockCoreFinanceService(
    new CoreFinanceRepository({
      accounts: [usdAccount],
      transactions: [usdExpense]
    }),
    {
      rates: createMockExchangeRateService([
        {
          baseCurrencyCode: 'USD',
          quoteCurrencyCode: 'SAR',
          rate: 3.75,
          asOf: 1,
          status: 'available'
        }
      ])
    }
  );

  const summary = await sut.getHomeSummary('SAR');

  expect(summary.totalBalanceMinor).toBe(28_125);
  expect(summary.periodExpenseMinor).toBe(0);
  expect(summary.dataState).toBe('partial');
});

it('sums KWD and JPY balances in halalas and omits unavailable quotes', async () => {
  const amounts = [
    { currencyCode: 'KWD', openingBalanceMinor: 1000 },
    { currencyCode: 'JPY', openingBalanceMinor: -25 },
    { currencyCode: 'SAR', openingBalanceMinor: 13 },
    { currencyCode: 'AED', openingBalanceMinor: 1000 },
    { currencyCode: 'GBP', openingBalanceMinor: 1000 }
  ];
  const accounts = amounts.map((amount, index) => ({
    ...fixtureAccounts[0],
    ...amount,
    id: amount.currencyCode,
    isDefault: index === 0
  }));
  const summary = await createMockCoreFinanceService(
    new CoreFinanceRepository({ accounts, transactions: [] }),
    {
      rates: createMockExchangeRateService([
        {
          baseCurrencyCode: 'KWD',
          quoteCurrencyCode: 'SAR',
          rate: 12,
          asOf: 1,
          status: 'available'
        },
        {
          baseCurrencyCode: 'JPY',
          quoteCurrencyCode: 'SAR',
          rate: 0.024,
          asOf: 1,
          status: 'stale'
        },
        {
          baseCurrencyCode: 'AED',
          quoteCurrencyCode: 'SAR',
          rate: 1,
          asOf: 1,
          status: 'unavailable'
        }
      ])
    }
  ).getHomeSummary('SAR');
  expect(summary.totalBalanceMinor).toBe(1153);
  expect(summary.dataState).toBe('partial');
  expect(summary.excludedAccountIds.sort()).toEqual(['AED', 'GBP']);
  expect(summary.components).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        currencyCode: 'KWD',
        originalMinor: 1000,
        convertedMinor: 1200
      }),
      expect.objectContaining({
        currencyCode: 'JPY',
        originalMinor: -25,
        convertedMinor: -60
      }),
      expect.objectContaining({
        currencyCode: 'SAR',
        originalMinor: 13,
        convertedMinor: 13
      })
    ])
  );
});

it('filters Home period metrics and recent transactions through the shared ledger filters', async () => {
  const sut = service();
  const base = {
    currencyCode: 'SAR',
    accountId: 'account-bank',
    categoryId: 'salary',
    title: 'January salary'
  };
  await sut.createTransaction({
    ...base,
    type: 'income',
    amountMinor: 1200,
    occurredAt: Date.UTC(2040, 0, 5)
  });
  await sut.createTransaction({
    ...base,
    categoryId: 'food',
    title: 'January lunch',
    type: 'expense',
    amountMinor: 500,
    occurredAt: Date.UTC(2040, 0, 6)
  });
  await sut.createTransaction({
    ...base,
    title: 'February salary',
    type: 'income',
    amountMinor: 900,
    occurredAt: Date.UTC(2040, 1, 5)
  });

  const summary = await sut.getHomeSummary('SAR', {
    ...emptyTransactionFilters,
    periodStart: Date.UTC(2040, 0, 1),
    periodEnd: Date.UTC(2040, 1, 1) - 1
  });

  expect(summary.periodIncomeMinor).toBe(1200);
  expect(summary.periodExpenseMinor).toBe(500);
  expect(summary.recentTransactions.map((item) => item.title)).toEqual([
    'January lunch',
    'January salary'
  ]);
});

it('rejects transaction currencies that do not match their account boundary', async () => {
  const sut = service();
  const input = {
    type: 'expense' as const,
    amountMinor: 1_000,
    currencyCode: 'USD',
    accountId: 'account-bank',
    categoryId: 'food',
    title: 'Mismatched currency',
    occurredAt: Date.UTC(2040, 0, 5)
  };

  await expect(sut.createTransaction(input)).rejects.toMatchObject({
    code: 'validation'
  });
  await expect(
    sut.createTransaction({
      ...input,
      type: 'transfer',
      currencyCode: 'SAR',
      categoryId: null,
      destinationAccountId: 'account-usd'
    })
  ).rejects.toMatchObject({ code: 'validation' });
});

it('uses canonical confirmed effects for Home income and expense totals', async () => {
  const occurredAt = Date.UTC(2040, 0, 5);
  const originalExpense = makeTransaction(1, {
    id: 'original-expense',
    amountMinor: 100,
    occurredAt,
    reviewStatus: 'none'
  });
  const originalIncome = makeTransaction(2, {
    id: 'original-income',
    type: 'income',
    amountMinor: 200,
    occurredAt,
    reviewStatus: 'none'
  });
  const sut = createMockCoreFinanceService(
    new CoreFinanceRepository({
      accounts: fixtureAccounts,
      categories: fixtureCategories,
      transactions: [
        originalExpense,
        originalIncome,
        makeTransaction(3, {
          id: 'refund',
          type: 'refund',
          amountMinor: 40,
          originalTransactionId: originalExpense.id,
          occurredAt,
          reviewStatus: 'none'
        }),
        makeTransaction(4, {
          id: 'reversal',
          type: 'reversal',
          amountMinor: 200,
          originalTransactionId: originalIncome.id,
          occurredAt,
          reviewStatus: 'none'
        }),
        makeTransaction(5, {
          type: 'transfer',
          destinationAccountId: 'account-wallet',
          feeMinor: 5,
          occurredAt,
          reviewStatus: 'none'
        }),
        makeTransaction(6, {
          amountMinor: 500,
          status: 'pending',
          occurredAt,
          reviewStatus: 'none'
        }),
        makeTransaction(7, {
          id: 'duplicate-reversal',
          type: 'reversal',
          amountMinor: 200,
          originalTransactionId: originalIncome.id,
          occurredAt: occurredAt + 1,
          reviewStatus: 'none'
        })
      ]
    })
  );

  const summary = await sut.getHomeSummary('SAR', {
    ...emptyTransactionFilters,
    periodStart: Date.UTC(2040, 0, 1),
    periodEnd: Date.UTC(2040, 1, 1) - 1
  });

  expect(summary.periodIncomeMinor).toBe(0);
  expect(summary.periodExpenseMinor).toBe(60);
});

it('creates an idempotent manual transaction', async () => {
  const sut = service();
  const input = {
    type: 'expense' as const,
    amountMinor: 1000,
    currencyCode: 'SAR',
    accountId: 'account-bank',
    categoryId: 'food',
    title: 'Lunch',
    occurredAt: Date.now()
  };
  const first = await sut.createTransaction(input, 'operation-1');
  const second = await sut.createTransaction(input, 'operation-1');
  expect(second.value.id).toBe(first.value.id);
  expect(
    (await sut.listTransactions(emptyTransactionFilters)).items.filter(
      (item) => item.id === first.value.id
    )
  ).toHaveLength(1);
});

it('keeps assistant transaction operation IDs idempotent and owner versions enforced', async () => {
  const sut = service();
  const input = {
    type: 'expense' as const,
    amountMinor: 2500,
    currencyCode: 'SAR',
    accountId: 'account-bank',
    categoryId: 'food',
    title: 'Assistant proposal',
    occurredAt: Date.now()
  };

  const first = await sut.createTransaction(
    input,
    'assistant-op-1',
    'platform_assisted'
  );
  const replay = await sut.createTransaction(
    { ...input, amountMinor: 999999 },
    'assistant-op-1',
    'platform_assisted'
  );
  expect(replay.value).toEqual(first.value);
  expect(
    (await sut.listTransactions(emptyTransactionFilters)).items.filter(
      (item) => item.id === first.value.id
    )
  ).toHaveLength(1);

  await sut.updateTransaction(first.value.id, {
    ...first.value,
    title: 'Owner update'
  });
  expect((await sut.getTransaction(first.value.id)).version).toBeGreaterThan(
    first.value.version
  );
});

it('keeps merge effects visible through the service', async () => {
  const sut = service();
  const source = await sut.createCategory({
    labelAr: 'مصدر',
    labelEn: 'Source',
    financialType: 'expense',
    parentId: null,
    isFavorite: false
  });
  const target = await sut.createCategory({
    labelAr: 'هدف',
    labelEn: 'Target',
    financialType: 'expense',
    parentId: null,
    isFavorite: false
  });
  await sut.createTransaction({
    type: 'expense',
    amountMinor: 100,
    currencyCode: 'SAR',
    accountId: 'account-bank',
    destinationAccountId: null,
    categoryId: source.value.id,
    title: 'Linked',
    merchant: null,
    occurredAt: 1,
    notes: null
  });
  await sut.mergeCategory(source.value.id, target.value.id);
  expect(
    (await sut.listCategories(true)).find((item) => item.id === source.value.id)
      ?.status
  ).toBe('merged');
  expect(
    (await sut.listTransactions(emptyTransactionFilters)).items.some(
      (item) => item.categoryId === source.value.id
    )
  ).toBe(false);
});

it('keeps a new demo card incomplete until a full cycle closes and applies a single subsequent payment', async () => {
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 2, 12));
  try {
    const demo = createDemoCoreFinanceService('ar');
    const template = await demo.getAccount('demo-statement-card');
    const { value: card } = await demo.createAccount({
      ...template, name: 'Journey fixture', lastFour: '1234', creditLimitMinor: 600000,
      openingBalanceMinor: 0, minimumPaymentMinor: null
    });
    await expect(demo.getCreditCardStatement(card.id)).resolves.toMatchObject({
      status: 'incomplete', reason: 'insufficient_history', debtMinor: 0
    });
    const category = (await demo.listCategories()).find((item) => item.financialType === 'expense');
    if (!category) throw new Error('Missing expense fixture');
    clock.mockReturnValue(Date.UTC(2026, 11, 12, 12));
    await demo.createTransaction({
      type: 'expense', title: 'Journey purchase', amountMinor: 25000, currencyCode: 'SAR',
      accountId: card.id, categoryId: category.id, occurredAt: Date.now()
    }, 'journey-purchase');
    clock.mockReturnValue(Date.UTC(2027, 0, 6, 12));
    await expect(demo.getCreditCardStatement(card.id)).resolves.toMatchObject({
      status: 'available', statement: { closingDate: '2027-01-05', remainingDueMinor: 25000 }
    });
    await demo.createTransaction({
      type: 'transfer', title: 'Journey payment', amountMinor: 10000, currencyCode: 'SAR',
      accountId: 'account-default', destinationAccountId: card.id, occurredAt: Date.now()
    }, 'journey-payment');
    await expect(demo.getCreditCardStatement(card.id)).resolves.toMatchObject({
      debtMinor: 15000, estimatedAvailableMinor: 585000,
      statement: { repaymentsAppliedMinor: 10000, remainingDueMinor: 15000 }
    });
  } finally {
    clock.mockRestore();
  }
});

it('shows the example statement from recorded purchases and refreshes after repayment', async () => {
  const demo = createDemoCoreFinanceService('ar');
  const id = 'demo-statement-card';
  const bankBalance = async () => {
    const accounts = await demo.listAccountBalances();
    const bank = accounts.find((item) => item.accountId === 'account-default');
    if (!bank) throw new Error('Missing demo funding account');
    return bank.balanceMinor;
  };
  const bankBefore = await bankBalance();
  const first = await demo.getCreditCardStatement(id);
  expect(first).toMatchObject({
    signedConfirmedMinor: -400_000, estimatedAvailableMinor: 600_000,
    statement: { closingDebtMinor: 320_000, remainingDueMinor: 320_000, newCyclePurchasesMinor: 80_000 }
  });
  if (!first.statement) throw new Error('Missing demo statement');
  const filter = {
    accountId: id, from: first.statement.periodStartInclusive,
    before: first.statement.periodEndExclusive, asOf: first.calculatedAt
  };
  expect(await demo.listStatementOperations(filter)).toMatchObject({
    ledgerVersion: first.ledgerVersion, items: [{ id: 'demo-statement-closed-purchase', statementSignedMinor: -320_000 }]
  });
  await demo.createTransaction({
    type: 'transfer', amountMinor: 100_00, currencyCode: 'SAR',
    accountId: 'account-default', destinationAccountId: id, title: 'Test payment', occurredAt: Date.now()
  }, 'demo-reference-repayment');
  const updated = await demo.getCreditCardStatement(id);
  expect(updated).toMatchObject({
    signedConfirmedMinor: -390_000, estimatedAvailableMinor: 610_000,
    statement: { repaymentsAppliedMinor: 10_000, remainingDueMinor: 310_000, newCyclePurchasesMinor: 80_000 }
  });
  expect(await bankBalance()).toBe(bankBefore - 10_000);
  expect(updated.ledgerVersion).toBeGreaterThan(first.ledgerVersion);
  const page = await demo.listStatementOperations({
    accountId: id, from: first.statement.nextPeriodStartInclusive, asOf: updated.calculatedAt
  });
  expect(page.items.map((row) => row.statementSignedMinor).sort((a, b) => a - b)).toEqual([-80_000, 10_000]);
  await expect(demo.getCreditCardStatement('demo-account-card')).resolves.toMatchObject({ status: 'unavailable', reason: 'missing_terms' });
  const card = await demo.getAccount(id);
  await demo.updateAccount(id, { ...card, statementDay: null });
  await expect(demo.getCreditCardStatement(id)).resolves.toMatchObject({
    status: 'unavailable', reason: 'missing_terms', statement: null,
    debtMinor: 390_000, estimatedAvailableMinor: 610_000
  });
  await expect(service().getCreditCardStatement(id)).rejects.toMatchObject({ code: 'offline' });
});

it('recalculates both periods after changing the demo card terms', async () => {
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-01T12:00:00Z'));
  try {
    const demo = createDemoCoreFinanceService('ar');
    const id = 'demo-statement-card';
    const card = await demo.getAccount(id);
    await demo.updateAccount(id, { ...card, statementDay: 8, paymentDueDay: 3 });
    await expect(demo.getCreditCardStatement(id)).resolves.toMatchObject({
      debtMinor: 400_000,
      statement: {
        closingDate: '2026-11-08', dueDate: '2026-12-03', nextClosingDate: '2026-12-08',
        closingDebtMinor: 400_000, remainingDueMinor: 400_000, newCyclePurchasesMinor: 0
      }
    });
    await demo.updateAccount(id, { ...card, statementDay: 2 });
    await expect(demo.getCreditCardStatement(id)).resolves.toMatchObject({
      status: 'incomplete', reason: 'insufficient_history', statement: null, debtMinor: 400_000
    });
  } finally {
    clock.mockRestore();
  }
});
