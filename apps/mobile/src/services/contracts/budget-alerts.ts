import { z } from 'zod';

const amount = z
  .string()
  .regex(/^-?\d+$/)
  .transform(Number)
  .pipe(z.number().int().safe());
export const budgetAlertsSchema = z.object({
  salaryDays: z.number().int().nullable(),
  items: z.array(
    z.object({
      categoryId: z.string().uuid(),
      ar: z.string(),
      en: z.string(),
      spent: amount,
      limit: amount,
      partial: z.boolean()
    })
  ),
  alerts: z.array(
    z.object({
      id: z.string().uuid(),
      categoryId: z.string().uuid(),
      threshold: z.number().int(),
      daysLeft: z.number().int(),
      overrun: amount.nullable(),
      donorId: z.string().uuid().nullable(),
      amount: amount.nullable(),
      revision: z.string().regex(/^[0-9a-f]{32}$/)
    })
  )
});
export type BudgetAlertData = z.infer<typeof budgetAlertsSchema>;
export type BudgetCategoryAlert = BudgetAlertData['alerts'][number];
