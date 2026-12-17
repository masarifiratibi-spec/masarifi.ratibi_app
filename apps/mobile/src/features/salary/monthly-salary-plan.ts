import { digestStringAsync, CryptoDigestAlgorithm } from 'expo-crypto';
import {
  emptyTransactionFilters,
  type Category,
  type Transaction
} from '@/domain/core-finance';
import {
  addMonthsClamped,
  available,
  daysBetween,
  money,
  unavailable,
  type LocalDate,
  type SalaryProfile
} from '@/domain/financial-planning';
import {
  addLocalDays,
  localDateTimeInstant,
  localDateInTimeZone
} from '@/domain/financial-period';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { financialPlanningService } from '@/services/financial-planning-service';

export function monthlyPeriod(today: LocalDate, day: number) {
  const payday = addMonthsClamped(today, 0, day);
  const start = payday > today ? addMonthsClamped(today, -1, day) : payday;
  return { start, next: addMonthsClamped(start, 1, day) };
}

function isSalaryCategory(item: Category) {
  return (
    item.status === 'active' &&
    item.financialType === 'income' &&
    (item.id === 'salary' ||
      (item.kind === 'system' &&
        (item.labelAr === 'الراتب' || item.labelEn === 'Salary')))
  );
}

function receiptMarker(profile: SalaryProfile, today: LocalDate) {
  const { start } = monthlyPeriod(today, profile.salaryDay);
  return `salary-cycle:${profile.id}:${start.slice(0, 7)}`;
}

async function ledgerRows(
  start: LocalDate,
  today: LocalDate,
  timeZone: string,
  signal?: AbortSignal
) {
  const rows: Transaction[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await coreFinanceService.listTransactions(
      {
        ...emptyTransactionFilters,
        periodStart: localDateTimeInstant(start, timeZone),
        periodEnd: localDateTimeInstant(addLocalDays(today, 1), timeZone) - 1
      },
      cursor,
      100,
      signal
    );
    rows.push(...page.items);
    cursor = page.nextCursor;
    if (cursor && cursors.has(cursor))
      throw new Error('Invalid transaction cursor');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return rows;
}

async function reservedUntil(
  currency: string,
  next: LocalDate,
  signal?: AbortSignal
) {
  const context = { signal };
  const obligations = await financialPlanningService.listObligations(
    { status: 'active' },
    context
  );
  let reserved = 0;
  for (const item of obligations.items) {
    if (item.direction !== 'payable' || item.currencyCode !== currency)
      continue;
    const detail = await financialPlanningService.getObligation(
      item.id,
      context
    );
    if (detail.paymentHistoryState === 'unavailable')
      throw new Error('Incomplete payment history');
    const paid = new Map<string, number>();
    for (const payment of detail.payments) {
      if (payment.status !== 'posted') continue;
      for (const allocation of payment.allocations) {
        paid.set(
          allocation.scheduleItemId,
          (paid.get(allocation.scheduleItemId) ?? 0) + allocation.amountMinor
        );
      }
    }
    for (const row of detail.schedule) {
      if (
        row.status === 'paid' ||
        row.status === 'cancelled' ||
        row.dueDate >= next
      )
        continue;
      reserved += Math.max(0, row.scheduledMinor - (paid.get(row.id) ?? 0));
    }
  }
  return reserved;
}

export async function readMonthlyPlan(
  profile: SalaryProfile,
  today: LocalDate,
  timeZone: string,
  signal?: AbortSignal,
  lastReceiptId?: string | null
) {
  const { start, next } = monthlyPeriod(today, profile.salaryDay);
  const [rows, reserved, receiptData] = await Promise.all([
    ledgerRows(
      addLocalDays(start, -3),
      today,
      timeZone,
      signal
    ),
    reservedUntil(profile.currencyCode, next, signal),
    financialPlanningService.readSalaryReceipts?.(profile.id, timeZone, { signal })
  ]);
  const cycleStart = localDateTimeInstant(start, timeZone);
  let spent = 0;
  const marker = receiptMarker(profile, today);
  let posted: Transaction | undefined;
  for (const row of rows) {
    if (row.status !== 'posted' && row.status !== 'refunded') continue;
    if (row.type === 'income' && row.status === 'posted' && row.occurredAt >= cycleStart &&
        row.currencyCode === profile.currencyCode && row.accountId === profile.receivingAccountId &&
        (row.notes === marker || row.notes === `salary:${profile.id}:${localDateInTimeZone(row.occurredAt, timeZone).slice(0, 7)}`)) {
      posted = row;
    }
    if (
      row.currencyCode !== profile.currencyCode ||
      row.occurredAt < cycleStart
    )
      continue;
    if (row.type === 'expense') spent += row.amountMinor;
    if (row.type === 'refund') spent -= row.amountMinor;
  }
  let ambiguous = false;
  if (!posted) {
    const deposits = rows.filter(
      (row) =>
        row.type === 'income' &&
        row.status === 'posted' &&
        row.currencyCode === profile.currencyCode &&
        row.accountId === profile.receivingAccountId &&
        !receiptData?.receipts.some(item =>
          item.transactionId === row.id && item.link?.status !== 'undone'
        )
    );
    if (deposits.length) {
      const categories = await coreFinanceService.listCategories();
      const salary = categories.find(isSalaryCategory);
      const employer = profile.sourceName.trim().toLowerCase();
      const matches = deposits.filter(row => {
        const text = [row.title, row.merchant, row.notes].join(' ').toLowerCase();
        if (/\b(refund|reversal|loan)\b|استرداد|مرتجع|عكس|قرض|سلفة/u.test(text)) return false;
        const clear = /\b(salary|payroll|wps|wages?)\b|راتب|رواتب|مرتب/u.test(text) ||
          (employer.length >= 3 && text.includes(employer));
        const close = Math.abs(daysBetween(start, localDateInTimeZone(row.occurredAt, timeZone))) <= 3;
        return (close && clear) || (salary && row.categoryId === salary.id && (close || row.occurredAt >= cycleStart));
      });
      // Imported deposits may lose their original bank description. Require selection
      // before creating new income if an unidentified deposit is near payday.
      ambiguous = matches.length > 1 || (matches.length === 0 && deposits.some(row =>
        Math.abs(daysBetween(start, localDateInTimeZone(row.occurredAt, timeZone))) <= 3
      ));
      if (matches.length === 1) posted = matches[0];
    }
  }
  const dates = receiptData?.expectedDates ?? await financialPlanningService.listSalaryExpectedDates();
  const configuredDate = start;
  const expected =
    dates.find((date) => date === configuredDate) ??
    dates.find((date) => date >= start && date < next) ?? configuredDate;
  const confirmed = receiptData?.receipts.find(item => item.link?.salaryProfileId === profile.id &&
    item.link.expectedOccurrenceDate === expected && ['linked', 'corrected'].includes(item.link.status));
  const receiptId = confirmed?.id ?? posted?.id ?? lastReceiptId;
  const linked = !receiptId ? null : receiptData
    ? receiptData.receipts.find(item => item.id === receiptId || item.transactionId === receiptId)?.link
    : await financialPlanningService.getSalaryReceiptReview(receiptId);
  const confirmedThisMonth =
    linked &&
    linked.salaryProfileId === profile.id &&
    linked.expectedOccurrenceDate >= start && linked.expectedOccurrenceDate < next &&
    (linked.status === 'linked' || linked.status === 'corrected');
  const remaining = profile.expectedAmountMinor - spent - reserved;
  const days = daysBetween(today, next);
  const value = (minor: number) =>
    available(money(minor, profile.currencyCode));
  return {
    posted,
    expected,
    ambiguous,
    received: Boolean(confirmedThisMonth),
    projectedNextSalaryDate: next,
    daysRemaining: days,
    income: value(profile.expectedAmountMinor),
    expenses: value(spent),
    reservedObligations: value(reserved),
    remaining: value(remaining),
    suggestedDaily:
      remaining < 0
        ? unavailable<ReturnType<typeof money>>('balance_negative')
        : value(Math.floor(remaining / days))
  };
}

export async function postMonthlyIncome(
  profile: SalaryProfile,
  today: LocalDate,
  timeZone: string
) {
  if (!profile.receivingAccountId) throw new Error('Missing receiving account');
  const marker = receiptMarker(profile, today);
  const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, marker);
  const operationId = [
    digest.slice(0, 8),
    digest.slice(8, 12),
    '4' + digest.slice(13, 16),
    '8' + digest.slice(17, 20),
    digest.slice(20, 32)
  ].join('-');
  const categories = await coreFinanceService.listCategories();
  const salary = categories.find(isSalaryCategory);
  if (!salary) throw new Error('Missing salary category');
  const active = await financialPlanningService.getSalaryProfile();
  if (!active || active.id !== profile.id || active.version !== profile.version)
    throw new Error('Salary profile changed');
  return coreFinanceService.createTransaction(
    {
      type: 'income',
      accountId: profile.receivingAccountId,
      amountMinor: profile.expectedAmountMinor,
      currencyCode: profile.currencyCode,
      categoryId: salary.id,
      title: profile.sourceName,
      merchant: null,
      notes: marker,
      occurredAt: localDateTimeInstant(today, timeZone)
    },
    operationId,
    'manual'
  );
}
