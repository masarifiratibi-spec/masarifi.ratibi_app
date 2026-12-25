import type { Locale } from '@/domain/foundation';
import { translate, translateDynamic, type MessageKey } from '@/localization/i18n';
import type { BankSmsExplanation } from '@/services/platform/bank-sms-bridge.ios';
import { formatMinorAmount } from '@/utils/format-financial-value';

type Names = { accounts?: { id: string; name: string }[]; categories?: { id: string; name: string }[] };

const savedKeys: Record<string, MessageKey> = {
  expense: 'tracking.explain.expense',
  income: 'tracking.explain.income',
  transfer: 'tracking.explain.transfer'
};
const heldKeys: Record<string, MessageKey> = {
  amount: 'tracking.local.amount',
  currency: 'tracking.local.currency',
  destination: 'tracking.local.destination',
  original: 'tracking.local.original',
  counterparty: 'tracking.local.counterparty'
};
const skippedKeys: Record<string, MessageKey> = {
  empty: 'tracking.explain.empty',
  excluded: 'tracking.explain.excluded',
  ignored: 'tracking.explain.ignored'
};

/** One or two plain sentences about what Masarifi would do with a message. */
export function describeBankSms(result: BankSmsExplanation, names: Names, locale: Locale, hidden: boolean): string[] {
  const { amountMinor, currency, why = '' } = result;
  const amount = !hidden && amountMinor && currency ? formatMinorAmount(amountMinor, currency, locale) : '';
  if (result.outcome === 'skipped')
    return [translate(skippedKeys[why] ?? 'tracking.explain.unreadable')];
  if (result.outcome === 'held')
    return [
      [translate('tracking.explain.held'), amount].filter(Boolean).join(' · '),
      translate(heldKeys[why] ?? 'tracking.local.uncertain')
    ];
  const name = (rows: { id: string; name: string }[] | undefined, id?: string) =>
    rows?.find((row) => row.id === id)?.name;
  const account = name(names.accounts, result.accountId) ?? '';
  const place = result.destinationAccountId
    ? translateDynamic('tracking.explain.between', {
        from: account,
        to: name(names.accounts, result.destinationAccountId) ?? ''
      })
    : [account, name(names.categories, result.categoryId)].filter(Boolean).join(' · ');
  return [
    [translate(savedKeys[result.kind ?? ''] ?? 'tracking.explain.saved'), amount].filter(Boolean).join(' · '),
    place
  ].filter(Boolean);
}
