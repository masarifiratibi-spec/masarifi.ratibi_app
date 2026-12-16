import { emptyTransactionFilters, type Transaction } from '@/domain/core-finance';
import { addLocalDays, budgetCycleDates, localDateTimeInstant } from '@/domain/financial-period';
import type { Budget } from '@/domain/financial-planning';
import type { CoreFinanceService } from '@/services/contracts/core-finance-service';
import { assertReadActive } from '@/services/live/read-context';

export function budgetLedgerPeriod(budget: Budget, timeZone: string, monthStartDay = 1) {
  if (budget.periodStart && budget.periodEnd) return {
    periodStart: localDateTimeInstant(budget.periodStart, timeZone),
    periodEnd: localDateTimeInstant(addLocalDays(budget.periodEnd, 1), timeZone) - 1
  };
  const cycle = budgetCycleDates(budget.periodKey, monthStartDay);
  return {
    periodStart: localDateTimeInstant(cycle.periodStart, timeZone),
    periodEnd: localDateTimeInstant(addLocalDays(cycle.periodEnd, 1), timeZone) - 1
  };
}

export async function readBudgetLedger(
  service: Pick<CoreFinanceService, 'listTransactions' | 'getTransaction'>,
  period: ReturnType<typeof budgetLedgerPeriod>,
  categoryIds: string[],
  signal?: AbortSignal
) {
  const categories = new Set(categoryIds);
  const rows: Transaction[] = [];
  if (!categories.size) return rows;
  const seen = new Set<string>();
  const originals = new Map<string, string | null>();
  let cursor: string | null = null;
  do {
    assertReadActive(signal);
    const page = await service.listTransactions({
      ...emptyTransactionFilters, ...period, types: ['expense', 'refund'], statuses: ['posted']
    }, cursor, 100, signal);
    for (const row of page.items) {
      let category = row.categoryId;
      if (!category && row.type === 'refund' && row.originalTransactionId) {
        const id = row.originalTransactionId;
        if (!originals.has(id)) {
          assertReadActive(signal);
          originals.set(id, (await service.getTransaction(id)).categoryId);
        }
        category = originals.get(id) ?? null;
      }
      if (category && categories.has(category)) {
        rows.push(category === row.categoryId ? row : { ...row, categoryId: category });
      }
    }
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) throw new Error('Invalid transaction cursor');
    if (cursor) seen.add(cursor);
  } while (cursor);
  assertReadActive(signal);
  return rows;
}
