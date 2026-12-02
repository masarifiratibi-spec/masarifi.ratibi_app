import { z } from 'zod';
import type { CreditCardStatementResponse } from '@/services/contracts/core-finance-service';

const minor = z.number().int().safe();
const amount = minor.nonnegative();
const instant = z.string().datetime({ offset: true });
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);

const statement = z.object({
  closingDate: calendarDate,
  periodStartInclusive: instant,
  periodEndExclusive: instant,
  dueDate: calendarDate,
  signedCarryoverMinor: minor,
  signedOpeningInPeriodMinor: minor,
  closingDebtMinor: amount,
  repaymentsAppliedMinor: amount,
  otherCreditsAppliedMinor: amount,
  remainingDueMinor: amount,
  nextClosingDate: calendarDate,
  nextPeriodStartInclusive: instant,
  newCyclePurchasesMinor: amount,
  newCycleRefundsMinor: amount,
  otherNewCycleDebitsMinor: amount,
  estimationBasis: z.literal('recorded_occurrence_time'),
  allocationPolicy: z.literal('oldest_debt_first')
}).strict();

const snapshot = z.object({
  accountId: z.string().uuid(),
  currencyCode: z.string().regex(/^[A-Z]{3}$/u),
  timeZone: z.string().min(1).max(64).nullable(),
  calculatedAt: instant,
  refreshAfter: instant.nullable().optional(),
  ledgerVersion: amount,
  requestId: z.string().min(1).max(128),
  signedConfirmedMinor: minor.nullable(),
  debtMinor: amount.nullable(),
  creditBalanceMinor: amount.nullable(),
  configuredCreditLimitMinor: amount.nullable(),
  estimatedAvailableMinor: amount.nullable(),
  overLimitMinor: amount.nullable(),
  configuredMinimumPaymentMinor: amount.positive().nullable()
}).strict();

export const creditCardStatementSchema: z.ZodType<CreditCardStatementResponse> =
  z.discriminatedUnion('status', [
    snapshot.extend({
      status: z.literal('available'),
      reason: z.null(),
      statement,
      signedConfirmedMinor: minor,
      debtMinor: amount,
      creditBalanceMinor: amount
    }),
    snapshot.extend({
      status: z.literal('incomplete'),
      reason: z.literal('insufficient_history'),
      statement: z.null()
    }),
    snapshot.extend({
      status: z.literal('unavailable'),
      reason: z.enum(['missing_terms', 'invalid_timezone', 'unsupported_account_type']),
      statement: z.null()
    })
  ]);
