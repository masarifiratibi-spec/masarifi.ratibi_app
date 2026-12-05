import { z } from 'zod';

const integer = z.number().int().safe();
const nonnegative = integer.nonnegative();

export const cycleForecastWireSchema = z.object({
  finalWeekPayments: z.array(z.object({
    obligationId: z.string().uuid(), scheduleItemId: z.string().uuid(), name: z.string(),
    dueDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), remainingMinor: z.string().regex(/^\d+$/)
  })).optional(),
  unavailableReason: z
    .enum([
      'no-current-cycle',
      'invalid-horizon',
      'insufficient-history',
      'inconsistent-scope',
      'opening-unavailable'
    ])
    .nullable(),
  currencyCode: z
    .string()
    .regex(/^[A-Z]{3}$/u)
    .nullable(),
  forecastMinor: integer.nullable(),
  paceMinor: nonnegative.nullable(),
  remainingDays: nonnegative.nullable(),
  completedDays: nonnegative,
  openingThresholdMinor: nonnegative.nullable(),
  status: z.enum(['green', 'yellow', 'red']).nullable(),
  calculatedAt: z.string().datetime({ offset: true }),
  availableMinor: integer.nullable(),
  todaySpendingMinor: nonnegative.nullable(),
  paceNumeratorMinor: nonnegative.nullable()
});

export const cycleForecastSchema = cycleForecastWireSchema.extend({
  currencyCode: z.string().regex(/^[A-Z]{3}$/u)
});
