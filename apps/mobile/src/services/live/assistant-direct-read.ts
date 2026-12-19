import { z } from 'zod';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { getDateFormatter } from '@/utils/intl-formatters';
import type { Locale } from '@/domain/foundation';

const currency = z.string().regex(/^[A-Z]{3}$/u);
const version = z.number().int().safe().nonnegative();
const budgets = z.object({
  period: z.string(), ledgerVersion: version,
  dataState: z.enum(['ready', 'empty', 'partial']),
  budgets: z.array(z.object({
    name: z.string().min(1), currencyCode: currency,
    remainingMinor: z.string().regex(/^-?\d+$/u),
    dataState: z.enum(['complete', 'partial'])
  })).max(100)
});
const transactions = z.object({
  ledgerVersion: version,
  items: z.array(z.object({
    status: z.literal('confirmed'),
    kind: z.enum(['income','expense','transfer','refund','reversal','opening','adjustment']),
    currency, amountMinor: z.number().int().safe().positive(),
    occurredAt: z.string().datetime({ offset: true })
  })).max(10)
});
const labels = {income:'دخل',expense:'مصروف',transfer:'تحويل',refund:'استرداد',reversal:'عكس قيد',opening:'رصيد افتتاحي',adjustment:'تسوية'};

export type ReadIntent = 'budget_status' | 'recent_transactions';

export function budgetMonth(timeZone: string, now = new Date()) {
  const parts = getDateFormatter('en-US', { timeZone, year:'numeric', month:'2-digit' }).formatToParts(now);
  return parts.find(p => p.type === 'year')!.value + '-' + parts.find(p => p.type === 'month')!.value;
}

// Show only owner API facts. Never convert missing rates into a zero or add different currencies.
export function directText(intent: ReadIntent, data: unknown, locale: Locale, zone: string, period: string): string | null {
  const ar = locale === 'ar';
  if (intent === 'budget_status') {
    const parsed = budgets.safeParse(data);
    if (!parsed.success || parsed.data.period !== period) return null;
    const rows = parsed.data.budgets;
    if (parsed.data.dataState === 'partial' || rows.some(row => row.dataState !== 'complete'))
      return ar ? 'بيانات الميزانية غير مكتملة. راجع أسعار الصرف وتفاصيل الميزانية قبل الاعتماد على المتبقي.' : 'Budget data is incomplete. Check exchange rates and budget details before relying on the remaining amount.';
    if (!rows.length) return ar ? 'ما عندك ميزانية لهذا الشهر.' : 'No budget for this month.';
    if (parsed.data.dataState !== 'ready' || rows.some(row => !Number.isSafeInteger(Number(row.remainingMinor)))) return null;
    return [ar ? 'المتبقي من ميزانيات الشهر' : 'Remaining this month',
      ...rows.map(row => row.name + ' · ' + formatMinorAmount(Number(row.remainingMinor),row.currencyCode,locale))].join('\n');
  }
  const parsed = transactions.safeParse(data);
  if (!parsed.success) return null;
  if (!parsed.data.items.length) return ar ? 'ما عندك معاملات مؤكدة.' : 'No confirmed transactions.';
  const date = getDateFormatter('en-CA',{timeZone:zone,day:'2-digit',month:'2-digit',year:'numeric'});
  return [ar ? 'أحدث المعاملات المؤكدة' : 'Recent confirmed transactions',
    ...parsed.data.items.map(item => [ar ? labels[item.kind] : item.kind,
      formatMinorAmount(item.amountMinor,item.currency,locale),date.format(new Date(item.occurredAt))].join(' · '))].join('\n');
}
