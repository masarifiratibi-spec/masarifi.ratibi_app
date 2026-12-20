import type { AccountType } from '@/domain/core-finance';
import type { Locale } from '@/domain/foundation';

export function accountCardKind(type: AccountType) {
  if (type === 'credit_card') return 'Credit';
  if (type === 'debit_card') return 'Debit';
  return undefined;
}

export function accountCardLabel(type: AccountType, locale: Locale) {
  const kind = accountCardKind(type);
  if (!kind) return undefined;
  if (locale === 'en') return `${kind} card`;
  return kind === 'Credit' ? 'بطاقة ائتمان (Credit)' : 'بطاقة خصم (Debit)';
}

export const accountListStatuses = ['active', 'archived', 'closed'] as const;
export type AccountListStatus = (typeof accountListStatuses)[number];

interface AccountsListCopy {
  tabs: Record<AccountListStatus, string>;
  empty: Record<AccountListStatus, string>;
  groups: Record<AccountType, string>;
}

export const accountsListCopy: Record<Locale, AccountsListCopy> = {
  ar: {
    tabs: { active: 'النشطة', archived: 'المؤرشفة', closed: 'المغلقة' },
    empty: {
      active: 'لا توجد حسابات نشطة',
      archived: 'لا توجد حسابات مؤرشفة',
      closed: 'لا توجد حسابات مغلقة'
    },
    groups: {
      bank: 'الحسابات البنكية',
      cash: 'النقد',
      credit_card: 'بطاقات الائتمان',
      debit_card: 'بطاقات الخصم',
      wallet: 'المحافظ',
      savings: 'حسابات الادخار',
      other: 'حسابات أخرى'
    }
  },
  en: {
    tabs: { active: 'Active', archived: 'Archived', closed: 'Closed' },
    empty: {
      active: 'No active accounts',
      archived: 'No archived accounts',
      closed: 'No closed accounts'
    },
    groups: {
      bank: 'Bank accounts',
      cash: 'Cash',
      credit_card: 'Credit cards',
      debit_card: 'Debit cards',
      wallet: 'Wallets',
      savings: 'Savings accounts',
      other: 'Other accounts'
    }
  }
};

export function activeAccountCount(count: number | undefined, locale: Locale) {
  if (count === undefined) return '—';
  if (locale === 'en')
    return count === 1 ? '1 active account' : `${count} active accounts`;
  if (count === 1) return 'حساب نشط واحد';
  if (count === 2) return 'حسابان نشطان';
  return count === 0 || (count % 100 >= 3 && count % 100 <= 10)
    ? `${count} حسابات نشطة`
    : `${count} حسابًا نشطًا`;
}
