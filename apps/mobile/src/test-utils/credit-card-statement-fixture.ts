import type { CreditCardStatementResponse } from '@/services/contracts/core-finance-service';
import { fixtureAccounts } from '@/test-utils/core-finance-fixtures';

export function statementFixture(): Extract<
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
