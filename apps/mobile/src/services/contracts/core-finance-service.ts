import type {
  Account,
  AccountBalanceProjection,
  AccountInput,
  Category,
  CategoryInput,
  HomeSummary,
  SyncConflict,
  Transaction,
  TransactionDraft,
  TransactionFilterSet,
  TransactionInput
} from '@/domain/core-finance';
import type { CapabilityContractMetadata } from './capability-contract';
import type {
  CreditCardPayoffInput,
  CreditCardPayoffResult
} from '@/domain/credit-card-payoff';

export const coreFinanceServiceCapability: CapabilityContractMetadata = {
  capability: 'core-finance.records',
  majorVersion: 1,
  owner: 'core-finance',
  providerKinds: ['mock', 'live'],
  unavailableOutcome: 'coreFinance.state.error'
};

export const exchangeRateServiceCapability: CapabilityContractMetadata = {
  capability: 'core-finance.exchange-rate',
  majorVersion: 1,
  owner: 'core-finance',
  providerKinds: ['mock', 'live'],
  unavailableOutcome: 'coreFinance.exchange.unavailable'
};

export interface TransactionPage {
  items: Transaction[];
  nextCursor: string | null;
  total?: number;
}

export interface CreditCardStatement {
  closingDate: string;
  periodStartInclusive: string;
  periodEndExclusive: string;
  dueDate: string;
  signedCarryoverMinor: number;
  signedOpeningInPeriodMinor: number;
  closingDebtMinor: number;
  repaymentsAppliedMinor: number;
  otherCreditsAppliedMinor: number;
  remainingDueMinor: number;
  nextClosingDate: string;
  nextPeriodStartInclusive: string;
  newCyclePurchasesMinor: number;
  newCycleRefundsMinor: number;
  otherNewCycleDebitsMinor: number;
  estimationBasis: 'recorded_occurrence_time';
  allocationPolicy: 'oldest_debt_first';
}

interface CreditCardStatementSnapshot {
  accountId: string;
  currencyCode: string;
  timeZone: string | null;
  calculatedAt: string;
  refreshAfter?: string | null;
  ledgerVersion: number;
  requestId: string;
  signedConfirmedMinor: number | null;
  debtMinor: number | null;
  creditBalanceMinor: number | null;
  configuredCreditLimitMinor: number | null;
  estimatedAvailableMinor: number | null;
  overLimitMinor: number | null;
  configuredMinimumPaymentMinor: number | null;
}

export type CreditCardStatementResponse = CreditCardStatementSnapshot &
  (
    | {
        status: 'available';
        reason: null;
        statement: CreditCardStatement;
        signedConfirmedMinor: number;
        debtMinor: number;
        creditBalanceMinor: number;
      }
    | { status: 'incomplete'; reason: 'insufficient_history'; statement: null }
    | {
        status: 'unavailable';
        reason: 'missing_terms' | 'invalid_timezone' | 'unsupported_account_type';
        statement: null;
      }
  );

export interface StatementOperationsFilter {
  closingDate?: string;
  accountId: string;
  from: string;
  before?: string;
  asOf: string;
}

export interface StatementOperationsPage extends TransactionPage {
  items: (Transaction & { statementSignedMinor: number })[];
  ledgerVersion: number;
}

export const statementReadPrefixes = [
  ['core-finance', 'credit-card-statement'],
  ['core-finance', 'statement-operations']
] as const;

export interface HomeTodayActivity {
  transaction: Transaction;
  group: 'expense' | 'income';
  sign: 'negative' | 'positive';
}

export type { AccountBalanceProjection } from '@/domain/core-finance';

export interface MutationResult<T> {
  value: T;
  affectedScopes: readonly string[];
}

export interface ImpactPreview {
  affectedTransactionCount: number;
  affectedAccountIds: string[];
}

export interface CategoryUsagePreview {
  linkedTransactionCount: number;
  version: number;
}

export interface CategoryLifecycleService {
  getCategoryUsage(id: string): Promise<CategoryUsagePreview>;
  setCategoryStatus(
    id: string,
    status: 'active' | 'archived',
    preview: CategoryUsagePreview
  ): Promise<{ affectedScopes: readonly string[] }>;
  mergeCategory(
    sourceId: string,
    targetId: string,
    preview: CategoryUsagePreview
  ): Promise<{ affectedScopes: readonly string[] }>;
}

export interface CardPayoffInput {
  fundingAccountId: string;
  cardAccountId: string;
  amountMinor: number;
  currencyCode: string;
  occurredAt: number;
  title: string;
  notes?: string | null;
}

export interface DeleteResult extends MutationResult<Transaction> {
  undoExpiresAt: number;
}

export interface CoreFinanceService {
  getHomeTodayActivity(
    filters: TransactionFilterSet,
    signal?: AbortSignal
  ): Promise<HomeTodayActivity[]>;
  getHomeSummary(
    profileCurrency: string,
    filters?: TransactionFilterSet,
    context?: import('./read-context').ReadContext
  ): Promise<HomeSummary>;
  listAccounts(
    includeArchived?: boolean,
    context?: import('./read-context').ReadContext
  ): Promise<Account[]>;
  listAccountBalances(
    includeArchived?: boolean,
    context?: import('./read-context').ReadContext,
    accountIds?: readonly string[]
  ): Promise<AccountBalanceProjection[]>;
  getAccount(id: string): Promise<Account>;
  getCreditCardStatement(id: string, signal?: AbortSignal, closingDate?: string): Promise<CreditCardStatementResponse>;
  listStatementOperations(
    filter: StatementOperationsFilter,
    cursor?: string | null,
    signal?: AbortSignal
  ): Promise<StatementOperationsPage>;
  createAccount(input: AccountInput): Promise<MutationResult<Account>>;
  updateAccount(
    id: string,
    input: AccountInput
  ): Promise<MutationResult<Account>>;
  archiveAccount(id: string): Promise<MutationResult<Account>>;
  restoreAccount(id: string): Promise<MutationResult<Account>>;
  calculateCreditCardPayoff?(
    input: CreditCardPayoffInput
  ): Promise<CreditCardPayoffResult>;
  listCategories(includeArchived?: boolean): Promise<Category[]>;
  getCategoryUsage(id: string): Promise<CategoryUsagePreview>;
  createCategory(input: CategoryInput): Promise<MutationResult<Category>>;
  updateCategory(
    id: string,
    input: CategoryInput
  ): Promise<MutationResult<Category>>;
  setCategoryStatus(
    id: string,
    status: 'active' | 'archived',
    preview?: CategoryUsagePreview
  ): Promise<MutationResult<Category>>;
  mergeCategory(
    sourceId: string,
    targetId: string,
    preview?: CategoryUsagePreview
  ): Promise<MutationResult<Category>>;
  listTransactions(
    filters: TransactionFilterSet,
    cursor?: string | null,
    pageSize?: number,
    signal?: AbortSignal
  ): Promise<TransactionPage>;
  getTransaction(id: string): Promise<Transaction>;
  getRemainingRefundableMinor(
    originalTransactionId: string,
    excludedRefundId?: string
  ): Promise<number>;
  createTransaction(
    input: TransactionInput,
    operationId?: string,
    source?: Transaction['source'],
    preparedVersion?: number
  ): Promise<MutationResult<Transaction>>;
  createCardPayoff(
    input: CardPayoffInput,
    operationId: string
  ): Promise<MutationResult<Transaction>>;
  createTransactionsAtomically(
    inputs: readonly TransactionInput[],
    operationId: string,
    source: 'voice'
  ): Promise<MutationResult<Transaction[]>>;
  updateTransaction(
    id: string,
    input: TransactionInput
  ): Promise<MutationResult<Transaction>>;
  saveDraft(draft: TransactionDraft): Promise<TransactionDraft>;
  loadDraft(id: string): Promise<TransactionDraft | null>;
  discardDraft(id: string): Promise<void>;
  deleteTransaction(id: string): Promise<DeleteResult>;
  undoDelete(id: string): Promise<MutationResult<Transaction>>;
  getConflict(id: string): Promise<SyncConflict>;
  resolveConflict(
    id: string,
    resolution: NonNullable<SyncConflict['resolution']>
  ): Promise<MutationResult<Transaction>>;
}

export interface ExchangeRateResult {
  rate: number | null;
  asOf: number | null;
  status: 'available' | 'stale' | 'unavailable';
}

export interface ExchangeRateService {
  getRate(
    baseCurrencyCode: string,
    quoteCurrencyCode: string
  ): Promise<ExchangeRateResult>;
}

export type CoreFinanceErrorCode =
  | 'not_found'
  | 'validation'
  | 'archived'
  | 'conflict'
  | 'expired'
  | 'offline'
  | 'unknown';

export class CoreFinanceError extends Error {
  constructor(
    public readonly code: CoreFinanceErrorCode,
    public readonly metadata?: {
      domainCode?: string;
      status?: number;
      requestId?: string;
      uncertain?: boolean;
    }
  ) {
    super(code);
    this.name = 'CoreFinanceError';
  }
}
