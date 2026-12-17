import { financialPlanningService as planning } from '@/services/financial-planning-service';
import { coreFinanceService as ledger } from '@/services/mocks/core-finance-service';
import {
  fixtureSalaryReceipt,
  fixtureSalaryProfile,
  fixtureSalaryTransaction
} from '@/test-utils/financial-planning-fixtures';
import {
  monthlyPeriod,
  postMonthlyIncome,
  readMonthlyPlan
} from './monthly-salary-plan';

jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  digestStringAsync: async (_algorithm: string, text: string) =>
    jest
      .requireActual('node:crypto')
      .createHash('sha256')
      .update(text)
      .digest('hex')
}));

const profile = {
  ...fixtureSalaryProfile,
  frequency: 'monthly' as const,
  expectedAmountMinor: 510000,
  salaryDay: 27,
  automaticDetectionEnabled: false
};
const today = '2026-11-30';
const zone = 'Asia/Riyadh';
afterEach(() => jest.restoreAllMocks());

it('plans from saved settings before any receipt and recomputes after an edit without posting income', async () => {
  const expense = {
    ...fixtureSalaryTransaction,
    type: 'expense' as const,
    occurredAt: Date.parse('2026-11-29T09:00:00Z'),
    amountMinor: 2601
  };
  jest
    .spyOn(ledger, 'listTransactions')
    .mockResolvedValue({ items: [expense], nextCursor: null });
  jest
    .spyOn(planning, 'listObligations')
    .mockResolvedValue({ items: [], nextCursor: null, total: 0 });
  jest.spyOn(planning, 'listSalaryExpectedDates').mockResolvedValue([]);
  const post = jest.spyOn(ledger, 'createTransaction');
  const plan = await readMonthlyPlan(profile, today, zone);
  expect(plan.expected).toBe('2026-11-27');
  expect(plan.received).toBe(false);
  expect(plan.projectedNextSalaryDate).toBe('2026-12-27');
  expect(plan.remaining).toMatchObject({ value: { minorUnits: 507399 } });
  expect(plan.suggestedDaily).toMatchObject({ value: { minorUnits: 18792 } });
  const changed = await readMonthlyPlan(
    { ...profile, salaryDay: 28, expectedAmountMinor: 520000 },
    today,
    zone
  );
  expect(changed.income).toMatchObject({ value: { minorUnits: 520000 } });
  expect(changed.projectedNextSalaryDate).toBe('2026-12-28');
  expect(post).not.toHaveBeenCalled();
});

it('posts the configured income with the same operation key after edits in the same month', async () => {
  jest
    .spyOn(ledger, 'listCategories')
    .mockResolvedValue([
      { id: 'salary', financialType: 'income', status: 'active' } as Awaited<
        ReturnType<typeof ledger.listCategories>
      >[number]
    ]);
  jest.spyOn(planning, 'getSalaryProfile').mockResolvedValue(profile);
  const post = jest
    .spyOn(ledger, 'createTransaction')
    .mockResolvedValue({ value: fixtureSalaryTransaction, affectedScopes: [] });
  await postMonthlyIncome(profile, today, zone);
  await postMonthlyIncome({ ...profile, salaryDay: 28 }, today, zone);
  expect(post.mock.calls[0][0]).toMatchObject({
    type: 'income',
    accountId: profile.receivingAccountId,
    amountMinor: 510000
  });
  expect(post.mock.calls[1][1]).toBe(post.mock.calls[0][1]);
  await postMonthlyIncome(profile, '2026-12-01', zone);
  expect(post.mock.calls[2][1]).toBe(post.mock.calls[0][1]);
  await postMonthlyIncome(profile, '2026-12-27', zone);
  expect(post.mock.calls[3][1]).not.toBe(post.mock.calls[0][1]);
});

it('clamps monthly paydays across a short month and rolls over once on payday', () => {
  expect(monthlyPeriod('2026-02-28', 31)).toEqual({
    start: '2026-02-28',
    next: '2026-03-31'
  });
});

it.each(['manual', 'voice', 'automatic'] as const)(
  'subtracts spending but keeps other %s income outside the salary allowance',
  async (source) => {
    const base = {
      ...fixtureSalaryTransaction,
      source,
      currencyCode: profile.currencyCode,
      occurredAt: Date.parse('2026-11-30T08:00:00Z')
    };
    const expense = {
      ...base,
      id: 'expense',
      type: 'expense' as const,
      amountMinor: 100
    };
    const deposit = {
      ...base,
      id: 'other-income',
      type: 'income' as const,
      amountMinor: 200
    };
    const list = jest.spyOn(ledger, 'listTransactions');
    jest
      .spyOn(planning, 'listObligations')
      .mockResolvedValue({ items: [], nextCursor: null, total: 0 });
    jest.spyOn(planning, 'listSalaryExpectedDates').mockResolvedValue([]);
    list.mockResolvedValueOnce({ items: [expense], nextCursor: null });
    const beforeDeposit = await readMonthlyPlan(profile, today, zone);
    list.mockResolvedValueOnce({ items: [expense, deposit], nextCursor: null });
    const afterDeposit = await readMonthlyPlan(profile, today, zone);
    expect(beforeDeposit.remaining).toMatchObject({
      value: { minorUnits: 509900 }
    });
    expect(afterDeposit.remaining).toEqual(beforeDeposit.remaining);
    expect(afterDeposit.suggestedDaily).toEqual(beforeDeposit.suggestedDaily);
    expect(afterDeposit.income).toMatchObject({
      value: { minorUnits: 510000 }
    });
  }
);

it.each([485000, 510000])('finds a bank WPS deposit of %i outside the salary category', async amountMinor => {
  const row = { ...fixtureSalaryTransaction, title: 'WPS credit', amountMinor,
    accountId: profile.receivingAccountId!, currencyCode: profile.currencyCode,
    occurredAt: Date.parse('2026-11-27T09:00:00Z'), categoryId: 'other', notes: null };
  jest.spyOn(ledger, 'listTransactions').mockResolvedValue({ items: [row], nextCursor: null });
  jest.spyOn(ledger, 'listCategories').mockResolvedValue([]);
  jest.spyOn(planning, 'listObligations').mockResolvedValue({ items: [], nextCursor: null, total: 0 });
  jest.spyOn(planning, 'listSalaryExpectedDates').mockResolvedValue([]);
  jest.spyOn(planning, 'getSalaryReceiptReview').mockResolvedValue(null);
  const plan = await readMonthlyPlan(profile, today, zone);
  expect(plan.posted?.id).toBe(row.id);
  const read = jest.fn().mockResolvedValue({
    expectedDates: [],
    receipts: [{ id: fixtureSalaryReceipt.id, transactionId: row.id,
      link: { ...fixtureSalaryReceipt, transactionId: row.id, status: 'undone' } }]
  });
  const original = planning.readSalaryReceipts;
  try {
    planning.readSalaryReceipts = read;
    const unlinked = await readMonthlyPlan(profile, today, zone);
    expect(unlinked.posted?.id).toBe(row.id);
    expect(unlinked.received).toBe(false);
    row.title = 'عكس راتب';
    const reversal = await readMonthlyPlan(profile, today, zone);
    expect(reversal.posted).toBeUndefined();
    expect(reversal.ambiguous).toBe(true);
  } finally {
    if (original) planning.readSalaryReceipts = original;
    else delete planning.readSalaryReceipts;
  }
  expect(plan.received).toBe(false);
});
