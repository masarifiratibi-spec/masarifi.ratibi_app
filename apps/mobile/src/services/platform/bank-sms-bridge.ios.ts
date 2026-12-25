import { requireOptionalNativeModule } from 'expo-modules-core';

export type BankSmsAccountLink = {
  accountEnding?: string;
  issuer?: string;
  cashAccountId?: string;
};
export type BankSmsConfiguration = {
  defaultAccountId?: string;
  purchaseAccounts?: Record<string, string>;
  expenseId?: string;
  incomeId?: string;
  feeId?: string;
  salaryId?: string;
  links?: Record<string, BankSmsAccountLink>;
};
type BankSmsChoice = {
  id: string;
  name: string;
  kind: string;
  nameAr?: string;
  nameEn?: string;
};
export type BankSmsAccountChoice = BankSmsChoice &
  BankSmsAccountLink & {
    currency: string;
    institution?: string;
    type: string;
    automaticRouting: boolean;
    lastFour?: string;
  };
export type BankSmsMeaning = 'expense' | 'withdrawal' | 'ignore';
export type BankSmsExplanation = {
  outcome: 'saved' | 'held' | 'skipped';
  why?: string;
  kind?: string;
  amountMinor?: number;
  currency?: string;
  accountId?: string;
  destinationAccountId?: string;
  categoryId?: string;
  currencyWord?: string;
};
type BankSmsStatus = {
  test?: {
    until?: number;
    received?: number;
    outcome?: BankSmsExplanation['outcome'];
    detail?: BankSmsExplanation;
  };
  canResume?: boolean;
  localItems?: {
    id: string; reason: string; created: number; pending: boolean;
    amountMinor?: number; currency?: string; phrase?: string;
  }[];
  learned?: { phrase: string; meaning: BankSmsMeaning }[];
  accounts?: BankSmsAccountChoice[];
  categories?: BankSmsChoice[];
  preferences?: Omit<BankSmsConfiguration, 'links'> & { withdrawalId?: string };
  enabled: boolean;
  pending: number;
  verificationEpoch?: string;
  lastSaved?: number;
  lastTransactionId?: string;
  savedTitle?: string;
  savedBody?: string;
  outcome?:
    | 'enabled'
    | 'queued'
    | 'saved'
    | 'skipped'
    | 'duplicate'
    | 'session'
    | 'capacity'
    | 'expired';
};

type BankSmsNative = {
  takeForegroundNotice(owner: string, session: string, identifier: string): Promise<string | null>;
  revision(): Promise<number>;
  copyText?(text: string): Promise<void>;
  addListener(
    event: 'onVerificationChanged' | 'onReceiptSaved' | 'onOutcomeChanged',
    listener: () => void
  ): { remove(): void };
  resumeSession(owner: string, session: string, generation: number): Promise<void>;
  updateLocalItem(owner: string, session: string, key: string, dismiss: boolean): Promise<void>;
  resolveLocalItem(owner: string, session: string, key: string, meaning: BankSmsMeaning): Promise<void>;
  setTest(owner: string, session: string, enabled: boolean): Promise<void>;
  explain(owner: string, session: string, text: string): Promise<BankSmsExplanation>;
  forgetWord(owner: string, session: string, phrase: string): Promise<void>;
  retryVerified(owner: string, session: string, epoch: string): Promise<void>;
  enable(setup: string): Promise<void>;
  status(owner: string, session: string): Promise<BankSmsStatus>;
  statusSummary?(owner: string, session: string): Promise<BankSmsStatus>;
  disable(owner: string, erase: boolean): Promise<void>;
  updateNotificationLocale(
    owner: string,
    session: string,
    locale: 'ar' | 'en',
    showsDetails: boolean
  ): Promise<void>;
};

export function bankSmsNative() {
  return requireOptionalNativeModule<BankSmsNative>('MasarifiBankSms');
}

export async function disableBankSmsForOwner(owner: string, erase = false) {
  await bankSmsNative()?.disable(owner, erase);
}
