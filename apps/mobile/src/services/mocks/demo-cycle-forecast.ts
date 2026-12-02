import {
  calculateCycleForecast,
  type CycleForecast
} from '@/domain/cycle-forecast';
import {
  isConfirmedTransaction,
  projectTransactionEffects,
  type Transaction
} from '@/domain/core-finance';
import {
  daysBetween,
  deriveSalaryCycle,
  type SalaryProfile,
  type SalaryReceiptLink,
  type LocalDate,
  type SalaryCycle
} from '@/domain/financial-planning';
import {
  addLocalDays,
  localDateInTimeZone,
  localDateTimeInstant
} from '@/domain/financial-period';

import type { FinancialPlanningRepository } from '@/storage/financial-planning-repository';

export function deriveDemoSalaryOverview({
  repository,
  profile,
  receipts,
  transactions,
  today,
  asOf,
  timeZone
}: {
  repository: FinancialPlanningRepository;
  profile: SalaryProfile;
  receipts: readonly SalaryReceiptLink[];
  transactions: readonly Transaction[];
  today: LocalDate;
  asOf: number;
  timeZone: string;
}): SalaryCycle {
  const receiptLink = receipts
    .filter(
      (row) =>
        row.salaryProfileId === profile.id &&
        row.status !== 'undone' &&
        row.receivedDate &&
        row.receivedDate <= today
    )
    .sort((a, b) => b.receivedDate!.localeCompare(a.receivedDate!))[0];
  const receipt = transactions.find(
    (row) =>
      row.id === receiptLink?.transactionId &&
      row.currencyCode === profile.currencyCode &&
      row.type === 'income' &&
      row.occurredAt <= asOf &&
      isConfirmedTransaction(row)
  );
  const rows = transactions.filter(
    (row) =>
      row.occurredAt <= asOf &&
      (!receipt || row.occurredAt >= receipt.occurredAt)
  );
  const args = {
    profile,
    receipts: receiptLink && receipt ? [receiptLink] : [],
    transactions: rows,
    today,
    timeZone
  };
  const base = deriveSalaryCycle(args);
  const obligations = repository
    .listObligations()
    .filter(
      (row) =>
        row.direction === 'payable' && row.currencyCode === profile.currencyCode
    );
  const payments = obligations.flatMap((row) =>
    repository.listPayments(row.id)
  );
  const applied = new Map<string, number>();
  for (const payment of payments) {
    if (payment.status !== 'posted' || payment.paidDate > today) continue;
    for (const allocation of payment.allocations)
      applied.set(
        allocation.scheduleItemId,
        (applied.get(allocation.scheduleItemId) ?? 0) + allocation.amountMinor
      );
  }
  let reserved = 0;
  if (base.projectedNextSalaryDate) {
    for (const obligation of obligations.filter(
      (row) => row.status === 'active'
    )) {
      for (const row of repository.listSchedule(obligation.id)) {
        if (
          row.status === 'paid' ||
          row.status === 'cancelled' ||
          row.dueDate >= base.projectedNextSalaryDate
        )
          continue;
        reserved += Math.max(
          0,
          row.scheduledMinor - (applied.get(row.id) ?? 0)
        );
      }
    }
  }
  const cycle = deriveSalaryCycle({
    ...args,
    obligationsReservedMinor: reserved
  });
  const dayStart = localDateTimeInstant(today, timeZone);
  const openingKnown =
    (!receiptLink ||
      receiptLink.updatedAt < dayStart ||
      (receiptLink.id === 'demo-salary-receipt' &&
        receiptLink.version === 1)) &&
    obligations.every(
      (row) =>
        row.updatedAt < dayStart ||
        (row.id.startsWith('demo-obligation-') && row.version === 1)
    ) &&
    payments.every((row) => row.updatedAt < dayStart) &&
    rows.every(
      (row) =>
        row.occurredAt >= dayStart ||
        row.updatedAt < dayStart ||
        (row.id.startsWith('demo-transaction-') && row.version === 1)
    );
  return {
    ...cycle,
    cycleForecast: demoCycleForecast({
      cycle:
        profile.frequency && profile.frequency !== 'monthly'
          ? { ...cycle, daysRemaining: 0 }
          : cycle,
      receipt,
      transactions: rows,
      linkedPaymentTransactions: new Set(
        payments
          .filter((row) => row.status === 'posted' && row.paidDate <= today)
          .map((row) => row.transactionId)
      ),
      today,
      now: asOf,
      timeZone,
      openingKnown
    })
  };
}

function demoCycleForecast({
  cycle,
  transactions,
  linkedPaymentTransactions,
  receipt,
  today,
  now,
  timeZone,
  openingKnown
}: {
  cycle: SalaryCycle;
  transactions: readonly Transaction[];
  linkedPaymentTransactions: ReadonlySet<string>;
  receipt: Transaction | undefined;
  today: LocalDate;
  now: number;
  timeZone: string;
  openingKnown: boolean;
}): CycleForecast {
  const currencyCode =
    cycle.remaining.status === 'available'
      ? cycle.remaining.value.currencyCode
      : (receipt?.currencyCode ?? 'SAR');
  const forecast: CycleForecast = {
    unavailableReason: 'no-current-cycle',
    currencyCode,
    forecastMinor: null,
    paceMinor: null,
    remainingDays: null,
    completedDays: 0,
    openingThresholdMinor: null,
    status: null,
    calculatedAt: new Date(now).toISOString(),
    availableMinor: null,
    todaySpendingMinor: null,
    paceNumeratorMinor: null
  };
  if (
    !receipt ||
    receipt.occurredAt > now ||
    receipt.currencyCode !== currencyCode ||
    !isConfirmedTransaction(receipt) ||
    !cycle.startDate ||
    cycle.remaining.status !== 'available'
  )
    return forecast;
  if (cycle.daysRemaining < 1)
    return { ...forecast, unavailableReason: 'invalid-horizon' };

  const startOfToday = localDateTimeInstant(today, timeZone);
  const firstFullDay =
    receipt.occurredAt === localDateTimeInstant(cycle.startDate, timeZone)
      ? cycle.startDate
      : addLocalDays(cycle.startDate, 1);
  const completedDays = Math.max(0, daysBetween(firstFullDay, today));
  const eligible = transactions.filter(
    (row) => row.currencyCode === currencyCode && row.occurredAt <= now
  );
  const effects = projectTransactionEffects(eligible, null);
  const reversed = new Set(
    eligible
      .filter(
        (row) =>
          row.type === 'reversal' &&
          (effects.get(row.id)?.confirmed.expenseMinor ?? 0) < 0
      )
      .map((row) => row.originalTransactionId)
  );
  let paceNumeratorMinor = 0;
  let todaySpendingMinor = 0;
  let todayNet = 0;
  for (const row of eligible) {
    if (row.occurredAt < receipt.occurredAt) continue;
    const effect = effects.get(row.id)!.confirmed;
    const isToday = row.occurredAt >= startOfToday;
    if (isToday) todayNet += effect.incomeMinor - effect.expenseMinor;
    if (
      row.type !== 'expense' ||
      !effect.expenseMinor ||
      row.obligationId ||
      linkedPaymentTransactions.has(row.id) ||
      reversed.has(row.id)
    )
      continue;
    if (isToday) todaySpendingMinor += effect.expenseMinor;
    else if (localDateInTimeZone(row.occurredAt, timeZone) >= firstFullDay)
      paceNumeratorMinor += effect.expenseMinor;
  }

  const availableMinor = cycle.remaining.value.minorUnits;
  const remainingDays = cycle.daysRemaining;
  const baseline = {
    ...forecast,
    availableMinor,
    remainingDays,
    completedDays,
    todaySpendingMinor
  };
  if (completedDays < 3)
    return { ...baseline, unavailableReason: 'insufficient-history' };
  if (
    ![todaySpendingMinor, paceNumeratorMinor, todayNet].every(
      Number.isSafeInteger
    )
  )
    return { ...forecast, unavailableReason: 'inconsistent-scope' };

  const forecastMinor = calculateCycleForecast({
    ...baseline,
    paceNumeratorMinor
  });
  if (forecastMinor === null)
    return { ...forecast, unavailableReason: 'inconsistent-scope' };
  const openingThresholdMinor = openingKnown
    ? Math.max(0, Math.floor((availableMinor - todayNet) / remainingDays))
    : null;
  return {
    ...baseline,
    unavailableReason:
      openingThresholdMinor === null ? 'opening-unavailable' : null,
    paceMinor: Math.round(paceNumeratorMinor / completedDays),
    forecastMinor,
    paceNumeratorMinor,
    openingThresholdMinor,
    status:
      openingThresholdMinor === null
        ? null
        : forecastMinor < 0
          ? 'red'
          : forecastMinor === 0 || forecastMinor < openingThresholdMinor
            ? 'yellow'
            : 'green'
  };
}
