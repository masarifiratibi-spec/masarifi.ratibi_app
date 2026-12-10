import {
  accountInputSchema,
  categoryInputSchema,
  deriveAccountBalance,
  isConfirmedTransaction,
  matchesFilters,
  normalizeSearch,
  projectTransactionEffects,
  transactionInputSchema,
  type Account,
  type AccountInput,
  type Category,
  type CategoryInput,
  type SyncConflict,
  type Transaction,
  type TransactionDraft,
  type TransactionFilterSet,
  type TransactionInput
} from '@/domain/core-finance';
import { createDefaultCategories } from '@/domain/default-categories';
import {
  isLegacyFixtureAccount,
  isLegacyFixtureTransaction
} from '@/domain/legacy-fixture-identity';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  CoreFinanceError,
  type CardPayoffInput,
  type TransactionPage
} from '@/services/contracts/core-finance-service';
import { openDatabase, runExclusiveDatabaseTransaction } from './database';
import { mergeTransactionDraft } from './core-finance-draft-storage';
import { withTransactionDraftWrite } from './transaction-draft-snapshots';
import { SyncRepository } from './sync-repository';
import {
  assertOrdinaryDraftId,
  type TransactionEditGuard
} from './transaction-edit-journal';

export interface CoreFinanceSeed {
  accounts?: Account[];
  categories?: Category[];
  transactions?: Transaction[];
  conflicts?: SyncConflict[];
  cleanupLegacyFixtures?: boolean;
  replaceEmptyDefaultLedger?: boolean;
  demoAccountAddition?: { previousId: string; id: string };
}

export class CoreFinanceRepository {
  private readonly seed: CoreFinanceSeed;
  private accounts: Account[];
  private categories: Category[];
  private transactions: Transaction[];
  private drafts = new Map<string, TransactionDraft>();
  private conflicts: SyncConflict[];
  private deletedPriorStatus = new Map<string, Transaction['status']>();
  private operationResults = new Map<string, Transaction>();
  private batchOperationResults = new Map<string, Transaction[]>();
  private sequence = 0;
  private cleanupLegacyFixtures: boolean;
  private replaceEmptyDefaultLedger: boolean;

  private expectedUserId?: string;

  bindOwner(userId: string): void {
    if (this.expectedUserId && this.expectedUserId !== userId)
      throw new Error('stale repository owner');
    this.expectedUserId = userId;
  }

  async hasPendingTransactionEdits(
    cachedResourceId?: string
  ): Promise<boolean> {
    const database = await openDatabase(this.expectedUserId);
    const pending = await database.getFirstAsync<{ pending: number }>(
      `SELECT 1 AS pending FROM finance_transactions
       WHERE sync_status IN ('pending','syncing','failed','conflict')
         AND (? IS NULL OR EXISTS (SELECT 1 FROM finance_transactions cached WHERE cached.id=?)) LIMIT 1`,
      cachedResourceId ?? null,
      cachedResourceId ?? null
    );
    return Boolean(pending);
  }

  constructor(seed: CoreFinanceSeed = {}) {
    this.seed = copy(seed);
    this.accounts = seed.accounts?.map(accountWithTrackingDefault) ?? [];
    this.categories = seed.categories?.map(copy) ?? [];
    this.transactions = seed.transactions?.map(copy) ?? [];
    this.conflicts = seed.conflicts?.map(copy) ?? [];
    this.cleanupLegacyFixtures = seed.cleanupLegacyFixtures ?? false;
    this.replaceEmptyDefaultLedger = seed.replaceEmptyDefaultLedger ?? false;
  }

  reset(): void {
    const seed = this.seed;
    this.accounts = seed.accounts?.map(accountWithTrackingDefault) ?? [];
    this.categories = seed.categories?.map(copy) ?? [];
    this.transactions = seed.transactions?.map(copy) ?? [];
    this.conflicts = seed.conflicts?.map(copy) ?? [];
    this.drafts.clear();
    this.deletedPriorStatus.clear();
    this.operationResults.clear();
    this.batchOperationResults.clear();
    this.sequence = 0;
  }

  relocalizeDemoFixtures(seed: CoreFinanceSeed): void {
    const accounts = new Map(
      seed.accounts?.map((account) => [account.id, account])
    );
    const transactions = new Map(
      seed.transactions?.map((transaction) => [transaction.id, transaction])
    );
    this.accounts = this.accounts.map((account) => {
      const localized = accounts.get(account.id);
      return localized
        ? {
            ...account,
            name: localized.name,
            institution: localized.institution,
            notes: localized.notes
          }
        : account;
    });
    this.transactions = this.transactions.map((transaction) => {
      const localized = transactions.get(transaction.id);
      return localized
        ? {
            ...transaction,
            title: localized.title,
            merchant: localized.merchant,
            notes: localized.notes
          }
        : transaction;
    });
  }

  async hydrate({
    preserveDrafts = false
  }: { preserveDrafts?: boolean } = {}): Promise<void> {
    const seededAccounts = this.accounts.map(copy);
    const seededCategories = this.categories.map(copy);
    const seededTransactions = this.transactions.map(copy);
    const database = await openDatabase(this.expectedUserId);
    const [
      accounts,
      categories,
      transactions,
      drafts,
      conflicts,
      corrections,
      operations
    ] = await Promise.all([
      database.getAllAsync<{ payload: string }>(
        'SELECT payload FROM finance_accounts'
      ),
      database.getAllAsync<{ payload: string }>(
        'SELECT payload FROM finance_categories'
      ),
      database.getAllAsync<{ payload: string }>(
        'SELECT payload FROM finance_transactions'
      ),
      preserveDrafts
        ? Promise.resolve([])
        : database.getAllAsync<{ payload: string }>(
            "SELECT payload FROM finance_drafts WHERE id NOT GLOB '__transaction_edit_v1__:*'"
          ),
      database.getAllAsync<{ transaction_id: string; payload: string }>(
        'SELECT transaction_id, payload FROM finance_sync_conflicts'
      ),
      database.getAllAsync<{
        transaction_id: string;
        payload: string;
        status: string;
      }>('SELECT transaction_id, payload, status FROM finance_corrections'),
      database.getAllAsync<{
        operation_id: string;
        transaction_id: string;
        payload: string;
        status: string;
      }>(
        'SELECT operation_id, transaction_id, payload, status FROM finance_operations'
      )
    ]);
    if (
      !accounts.length &&
      !categories.length &&
      !transactions.length &&
      !drafts.length &&
      !conflicts.length &&
      !corrections.length &&
      !operations.length
    ) {
      await this.persistAll({ preserveDrafts });
      return;
    }
    this.accounts = parseRows<Account>(accounts).map(
      accountWithTrackingDefault
    );
    this.categories = parseRows<Category>(categories);
    this.transactions = parseRows<Transaction>(transactions);
    if (!preserveDrafts)
      this.drafts = new Map(
        parseRows<TransactionDraft>(drafts).map((draft) => [draft.id, draft])
      );
    this.conflicts = parseRows<SyncConflict>(conflicts);
    this.deletedPriorStatus = new Map(
      corrections
        .filter((row) => row.status === 'undoable')
        .map((row) => [
          row.transaction_id,
          JSON.parse(row.payload).priorStatus as Transaction['status']
        ])
    );
    this.operationResults = new Map(
      operations
        .filter(
          (row) =>
            row.status === 'succeeded' &&
            !Array.isArray(JSON.parse(row.payload))
        )
        .map((row) => [
          row.operation_id,
          JSON.parse(row.payload) as Transaction
        ])
    );
    this.batchOperationResults = new Map(
      operations
        .filter(
          (row) =>
            row.status === 'succeeded' && Array.isArray(JSON.parse(row.payload))
        )
        .map((row) => [
          row.operation_id,
          JSON.parse(row.payload) as Transaction[]
        ])
    );
    if (
      this.shouldReplaceEmptyDefaultLedger(
        seededAccounts,
        seededCategories,
        seededTransactions,
        drafts.length +
          conflicts.length +
          corrections.length +
          operations.length
      )
    ) {
      this.accounts = seededAccounts;
      this.categories = seededCategories;
      this.transactions = seededTransactions;
      await this.persistAll({ preserveDrafts });
      return;
    }
    const addition = this.seed.demoAccountAddition;
    if (addition && this.accounts.some((item) => item.id === addition.previousId) &&
      !this.accounts.some((item) => item.id === addition.id)) {
      const card = this.seed.accounts?.find((item) => item.id === addition.id);
      const purchases = this.seed.transactions?.filter((item) => item.accountId === addition.id) ?? [];
      if (card && purchases.length && purchases.every((row) => !row.categoryId ||
        this.categories.some((category) => category.id === row.categoryId))) {
        // Insert the complete new example once. Never overwrite an existing demo purchase or card.
        let raced = false;
        let inserted = false;
        await runExclusiveDatabaseTransaction(database, async (tx) => {
          if (await tx.getFirstAsync('SELECT 1 FROM finance_accounts WHERE id=?', card.id)) {
            raced = true;
            return;
          }
          for (const row of purchases) {
            if (await tx.getFirstAsync('SELECT 1 FROM finance_transactions WHERE id=?', row.id)) return;
          }
          await persistAccount(tx, card);
          for (const row of purchases) await persistTransaction(tx, row);
          inserted = true;
        });
        if (raced) return this.hydrate({ preserveDrafts });
        if (inserted) {
          this.accounts.push(copy(card));
          this.transactions.push(...purchases.map(copy));
        }
      }
    }
    if (this.cleanupLegacyFixtures) {
      const referencedTransactionIds = new Set([
        ...corrections.map((row) => row.transaction_id),
        ...operations.map((row) => row.transaction_id),
        ...conflicts.map((row) => row.transaction_id),
        ...(await this.persistedDependentTransactionIds(database))
      ]);
      await this.removePersistedLegacyFixtures(
        database,
        referencedTransactionIds
      );
    }
    if (!this.accounts.length && seededAccounts.length) {
      this.accounts = seededAccounts;
      await this.persistAccounts();
    }
    const normalized = this.normalizeLegacyTransferData();
    if (normalized.categories.length || normalized.transactions.length) {
      await runExclusiveDatabaseTransaction(database, async (transaction) => {
        for (const category of normalized.categories)
          await persistCategory(transaction, category);
        for (const ledgerEntry of normalized.transactions)
          await persistTransaction(transaction, ledgerEntry);
      });
    }
  }

  async persistAll({
    preserveDrafts = false
  }: { preserveDrafts?: boolean } = {}): Promise<void> {
    const persist = async () => {
      const database = await openDatabase(this.expectedUserId);
      await runExclusiveDatabaseTransaction(database, async (transaction) => {
        await transaction.execAsync(
          'PRAGMA defer_foreign_keys = ON; DELETE FROM finance_sync_conflicts; DELETE FROM finance_corrections; DELETE FROM finance_transactions;' +
            (preserveDrafts
              ? ''
              : " DELETE FROM finance_drafts WHERE id NOT GLOB '__transaction_edit_v1__:*';") +
            ' DELETE FROM finance_categories; DELETE FROM finance_accounts;'
        );
        for (const account of this.accounts)
          await persistAccount(transaction, account);
        for (const category of this.categories)
          await persistCategory(transaction, category);
        for (const ledgerEntry of this.transactions)
          await persistTransaction(transaction, ledgerEntry);
        if (!preserveDrafts)
          for (const draft of this.drafts.values())
            await persistDraft(transaction, draft);
        for (const conflict of this.conflicts)
          await persistConflict(transaction, conflict);
      });
    };
    if (preserveDrafts) await persist();
    else await withTransactionDraftWrite(persist);
  }

  async persistAccounts(): Promise<void> {
    const database = await openDatabase(this.expectedUserId);
    await runExclusiveDatabaseTransaction(database, async (transaction) => {
      for (const account of this.accounts)
        await persistAccount(transaction, account);
    });
  }

  async persistCategory(
    category: Category,
    database?: SQLiteDatabase
  ): Promise<void> {
    await runExclusiveDatabaseTransaction(
      database ?? (await openDatabase(this.expectedUserId)),
      async (transaction) => persistCategory(transaction, category)
    );
  }

  async readPersistedCategories(
    database?: SQLiteDatabase
  ): Promise<Category[]> {
    let categories: Category[] = [];
    await runExclusiveDatabaseTransaction(
      database ?? (await openDatabase(this.expectedUserId)),
      async (transaction) => {
        categories = parseRows<Category>(
          await transaction.getAllAsync<{ payload: string }>(
            'SELECT payload FROM finance_categories'
          )
        );
      }
    );
    return categories;
  }

  async persistCategories(
    categories: readonly Category[],
    database?: SQLiteDatabase
  ): Promise<void> {
    await runExclusiveDatabaseTransaction(
      database ?? (await openDatabase(this.expectedUserId)),
      async (transaction) => {
        await transaction.execAsync('PRAGMA defer_foreign_keys = ON;');
        const pending = new Set(
          (
            await transaction.getAllAsync<{ resource_id: string }>(
              "SELECT resource_id FROM sync_mutation_queue WHERE domain='categories' AND status IN ('pending','sending','conflict')"
            )
          ).map((row) => row.resource_id)
        );
        const writable = categories.filter(
          (category) => !pending.has(category.id)
        );
        for (let offset = 0; offset < writable.length; offset += 100)
          await persistCategoryBatch(
            transaction,
            writable.slice(offset, offset + 100)
          );
      }
    );
  }

  async persistTransaction(
    transaction: Transaction,
    operationId?: string
  ): Promise<void> {
    const database = await openDatabase(this.expectedUserId);
    if (!operationId) return persistTransaction(database, transaction);
    await runExclusiveDatabaseTransaction(
      database,
      async (sqliteTransaction) => {
        await persistTransaction(sqliteTransaction, transaction);
        await persistOperation(sqliteTransaction, operationId, transaction);
      }
    );
  }

  async persistAcknowledgedTransaction(
    transaction: Transaction,
    database: SQLiteDatabase
  ): Promise<void> {
    const row = await database.getFirstAsync<{ payload: string }>(
      'SELECT payload FROM finance_transactions WHERE id=?',
      transaction.id
    );
    // Uncached online edits need no local account/category foreign-key graph.
    if (!row) return;
    const cached = JSON.parse(row.payload) as Transaction;
    if (cached.id !== transaction.id || !Number.isSafeInteger(cached.version))
      throw new Error('invalid cached transaction');
    // Frozen idempotent replay may return an older receipt than ordinary sync.
    if (cached.version > transaction.version) return;
    await persistTransaction(database, transaction);
  }

  async queueTransactionEdit(
    id: string,
    input: TransactionInput,
    operationId: string,
    assertOwner: TransactionEditGuard = async () => undefined
  ): Promise<Transaction> {
    return withTransactionDraftWrite(async () => {
      await assertOwner();
      const previous = this.requireTransaction(id);
      const value = transactionInputSchema.parse(input);
      if (
        !/^[0-9a-f-]{36}$/i.test(id) ||
        !['expense', 'income'].includes(previous.type) ||
        previous.status !== 'posted' ||
        value.type !== previous.type ||
        value.accountId !== previous.accountId ||
        value.currencyCode !== previous.currencyCode ||
        value.categoryId !== previous.categoryId ||
        value.destinationAccountId !== previous.destinationAccountId ||
        value.feeMinor !== previous.feeMinor
      )
        throw new CoreFinanceError('offline', {
          domainCode: 'OFFLINE_EDIT_UNSUPPORTED',
          uncertain: false
        });
      const database = await openDatabase(this.expectedUserId);
      await assertOwner(database);
      const next = {
        ...this.saveTransaction(value, id),
        syncStatus: 'pending' as const
      };
      try {
        await runExclusiveDatabaseTransaction(database, async (transaction) => {
          await assertOwner(transaction);
          const dependency = await transaction.getFirstAsync<{
            operation_id: string;
            status: string;
          }>(
            "SELECT operation_id,status FROM sync_mutation_queue WHERE domain='transactions' AND (resource_id=? OR resource_id IN (SELECT server_id FROM sync_id_mappings WHERE domain='transactions' AND local_id=?)) AND status!='applied' ORDER BY created_at DESC,rowid DESC LIMIT 1",
            id, id
          );
          if (
            dependency &&
            ['conflict', 'rejected'].includes(dependency.status)
          )
            throw new CoreFinanceError('conflict');
          await persistTransaction(transaction, next);
          await assertOwner(transaction);
          await new SyncRepository(transaction).enqueue({
            operationId,
            domain: 'transactions',
            resourceType: 'transaction',
            schemaVersion: 1,
            dependsOn: dependency ? [dependency.operation_id] : [],
            operation: 'update',
            resourceId: id,
            baseVersion: previous.version,
            payload: {
              reason: 'Mobile edit',
              title: value.title,
              merchant: value.merchant,
              note: value.notes,
              occurredAt: new Date(value.occurredAt).toISOString(),
              amountMinor: value.amountMinor
            }
          });
          await assertOwner(transaction);
        });
        this.transactions = this.transactions.map((item) =>
          item.id === id ? next : item
        );
        return copy(next);
      } catch (error) {
        this.transactions = this.transactions.map((item) =>
          item.id === id ? previous : item
        );
        throw error;
      }
    });
  }

  async queueTransactionCreate(
    input: TransactionInput,
    operationId: string,
    source: Transaction['source'] = 'manual',
    assertOwner: TransactionEditGuard = async () => undefined
  ): Promise<Transaction> {
    const value = transactionInputSchema.parse(input);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        operationId
      ) ||
      !['income', 'expense', 'transfer'].includes(value.type) ||
      value.feeMinor !== 0 ||
      (value.type !== 'transfer' && value.destinationAccountId) ||
      (value.type === 'transfer' && (source !== 'manual' || value.transferPurpose === 'card_payoff')) ||
      value.originalTransactionId ||
      value.obligationId
    )
      throw new CoreFinanceError('offline', {
        domainCode: 'OFFLINE_CREATE_UNSUPPORTED',
        uncertain: false
      });
    return withTransactionDraftWrite(async () => {
      await assertOwner();
      let saved!: Transaction;
      try {
        const database = await openDatabase(this.expectedUserId);
        await runExclusiveDatabaseTransaction(database, async (transaction) => {
          await assertOwner(transaction);
          const prior = await transaction.getFirstAsync<{
            payload: string;
            kind: string;
            status: string;
          }>(
            'SELECT payload,kind,status FROM finance_operations WHERE operation_id = ?',
            operationId
          );
          if (prior) {
            saved = JSON.parse(prior.payload) as Transaction;
            if (
              prior.kind !== 'transaction_create' ||
              prior.status !== 'succeeded' ||
              JSON.stringify(transactionInputSchema.parse(saved)) !==
                JSON.stringify(value) ||
              saved.source !== source
            )
              throw new CoreFinanceError('conflict', { uncertain: false });
            const queued = await transaction.getFirstAsync<{
              operation: string;
              resource_id: string;
            }>(
              'SELECT operation,resource_id FROM sync_mutation_queue WHERE operation_id = ?',
              operationId
            );
            if (
              queued?.operation !== 'create' ||
              queued.resource_id !== saved.id
            )
              throw new CoreFinanceError('conflict', { uncertain: false });
            await assertOwner(transaction);
            return;
          }
          const collision = await transaction.getFirstAsync<{
            operation_id: string;
          }>(
            'SELECT operation_id FROM sync_mutation_queue WHERE operation_id = ?',
            operationId
          );
          if (collision)
            throw new CoreFinanceError('conflict', { uncertain: false });
          this.assertSelectable(
            value.accountId,
            value.categoryId,
            value.destinationAccountId,
            value.currencyCode
          );
          let categoryId: string | null = null;
          if (value.type !== 'transfer') {
            const category = this.requireCategory(value.categoryId!);
            if (category.financialType !== value.type)
              throw new CoreFinanceError('validation', {
                domainCode: 'CATEGORY_INVALID',
                uncertain: false
              });
            const mapping = await transaction.getFirstAsync<{
              server_id: string;
            }>(
              "SELECT server_id FROM sync_id_mappings WHERE domain='categories' AND local_id=?",
              value.categoryId
            );
            categoryId = mapping?.server_id ?? value.categoryId;
            if (!categoryId || !/^[0-9a-f-]{36}$/i.test(categoryId))
              throw new CoreFinanceError('validation', {
                domainCode: 'CATEGORY_INVALID',
                uncertain: false
              });
          }
          const now = Date.now();
          saved = {
            ...value,
            id: operationId,
            source,
            paymentMethod: null,
            status: 'posted',
            reviewStatus: 'none',
            syncStatus: 'pending',
            version: 1,
            adjustmentSign: 1,
            deletedAt: null,
            undoExpiresAt: null,
            createdAt: now,
            updatedAt: now
          };
          await persistTransaction(transaction, saved);
          await persistOperation(transaction, operationId, saved);
          await new SyncRepository(transaction).enqueue({
            operationId,
            domain: 'transactions',
            resourceType: 'transaction',
            schemaVersion: 1,
            dependsOn: [],
            operation: 'create',
            resourceId: saved.id,
            baseVersion: null,
            payload: {
              kind: value.type,
              amountMinor: value.amountMinor,
              currency: value.currencyCode,
              ...(value.type === 'transfer'
                ? { sourceAccountId: value.accountId, destinationAccountId: value.destinationAccountId, feeMinor: value.feeMinor }
                : { accountId: value.accountId, categoryId, merchant: value.merchant, source }),
              title: value.title,
              note: value.notes,
              occurredAt: new Date(value.occurredAt).toISOString()
            }
          });
          await assertOwner(transaction);
        });
      } catch (error) {
        if (error instanceof CoreFinanceError) throw error;
        throw new CoreFinanceError('offline', {
          domainCode: 'LOCAL_PERSISTENCE_FAILED',
          uncertain: false
        });
      }
      const cached = this.transactions.find((row) => row.id === saved.id);
      if (!cached) this.transactions.push(saved);
      this.operationResults.set(operationId, saved);
      return copy(cached ?? saved);
    });
  }

  async persistDraft(draft: TransactionDraft): Promise<void> {
    assertOrdinaryDraftId(draft.id);
    await withTransactionDraftWrite(async () =>
      persistDraft(await openDatabase(this.expectedUserId), draft)
    );
  }

  batchOperationResult(operationId: string): Transaction[] | null {
    const value = this.batchOperationResults.get(operationId);
    return value ? copy(value) : null;
  }

  async persistBatchOperationResult(
    operationId: string,
    transactions: readonly Transaction[]
  ): Promise<void> {
    const database = await openDatabase(this.expectedUserId);
    await runExclusiveDatabaseTransaction(database, async (transaction) => {
      for (const item of transactions)
        await persistTransaction(transaction, item);
      await persistBatchOperation(transaction, operationId, transactions);
    });
    this.batchOperationResults.set(operationId, transactions.map(copy));
  }

  async removePersistedDraft(id: string): Promise<void> {
    assertOrdinaryDraftId(id);
    await withTransactionDraftWrite(async () => {
      await (
        await openDatabase(this.expectedUserId)
      ).runAsync('DELETE FROM finance_drafts WHERE id = ?', id);
    });
  }

  async persistCategoryMerge(): Promise<void> {
    const database = await openDatabase(this.expectedUserId);
    await runExclusiveDatabaseTransaction(database, async (transaction) => {
      await transaction.execAsync('PRAGMA defer_foreign_keys = ON;');
      for (const category of this.categories)
        await persistCategory(transaction, category);
      for (const ledgerEntry of this.transactions)
        await persistTransaction(transaction, ledgerEntry);
    });
  }

  async persistConflictResolution(conflictId: string): Promise<void> {
    const database = await openDatabase(this.expectedUserId);
    const conflict = this.requireConflict(conflictId);
    await runExclusiveDatabaseTransaction(database, async (transaction) => {
      for (const ledgerEntry of this.transactions)
        await persistTransaction(transaction, ledgerEntry);
      await persistConflict(transaction, conflict);
    });
  }

  async persistDelete(transaction: Transaction): Promise<void> {
    const database = await openDatabase(this.expectedUserId);
    await runExclusiveDatabaseTransaction(
      database,
      async (sqliteTransaction) => {
        await persistTransaction(sqliteTransaction, transaction);
        await sqliteTransaction.runAsync(
          'INSERT OR REPLACE INTO finance_corrections (id, transaction_id, payload, status, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          `delete-${transaction.id}`,
          transaction.id,
          JSON.stringify({
            priorStatus: this.deletedPriorStatus.get(transaction.id) ?? 'posted'
          }),
          'undoable',
          transaction.undoExpiresAt,
          transaction.deletedAt
        );
      }
    );
  }

  async persistUndo(transaction: Transaction): Promise<void> {
    const database = await openDatabase(this.expectedUserId);
    await runExclusiveDatabaseTransaction(
      database,
      async (sqliteTransaction) => {
        await persistTransaction(sqliteTransaction, transaction);
        await sqliteTransaction.runAsync(
          'DELETE FROM finance_corrections WHERE id = ?',
          `delete-${transaction.id}`
        );
      }
    );
  }

  listAccounts(includeArchived = false): Account[] {
    return this.accounts
      .filter((item) => includeArchived || item.status === 'active')
      .map(copy);
  }

  requireAccount(id: string): Account {
    const account = this.accounts.find((item) => item.id === id);
    if (!account) throw new CoreFinanceError('not_found');
    return copy(account);
  }

  saveAccount(input: AccountInput, id?: string): Account {
    const value = accountInputSchema.parse(
      id && input.type !== 'credit_card'
        ? {
            ...input,
            creditLimitMinor: null,
            statementDay: null,
            paymentDueDay: null,
            monthlyInterestRateBasisPoints: null,
            minimumPaymentMinor: null
          }
        : input
    );
    const now = Date.now();
    if (id) {
      const index = this.accounts.findIndex((item) => item.id === id);
      if (index < 0) throw new CoreFinanceError('not_found');
      const current = this.accounts[index];
      if (
        current.currencyCode !== value.currencyCode &&
        this.transactions.some(
          (item) => item.accountId === id && item.status === 'posted'
        )
      ) {
        throw new CoreFinanceError('validation');
      }
      if (value.isDefault) this.clearDefault(id);
      const next: Account = {
        ...current,
        name: value.name,
        type: value.type,
        currencyCode: value.currencyCode,
        openingBalanceMinor: value.openingBalanceMinor,
        institution:
          input.institution !== undefined
            ? value.institution
            : current.institution,
        lastFour:
          input.lastFour !== undefined ? value.lastFour : current.lastFour,
        creditLimitMinor:
          value.type !== 'credit_card'
            ? null
            : input.creditLimitMinor !== undefined
              ? value.creditLimitMinor
              : current.creditLimitMinor,
        statementDay:
          value.type !== 'credit_card'
            ? null
            : input.statementDay !== undefined
              ? value.statementDay
              : current.statementDay,
        paymentDueDay:
          value.type !== 'credit_card'
            ? null
            : input.paymentDueDay !== undefined
              ? value.paymentDueDay
              : current.paymentDueDay,
        monthlyInterestRateBasisPoints:
          value.type !== 'credit_card'
            ? null
            : input.monthlyInterestRateBasisPoints !== undefined
              ? value.monthlyInterestRateBasisPoints
              : current.monthlyInterestRateBasisPoints,
        minimumPaymentMinor:
          value.type !== 'credit_card'
            ? null
            : input.minimumPaymentMinor !== undefined
              ? value.minimumPaymentMinor
              : current.minimumPaymentMinor,
        automaticTrackingEnabled:
          input.automaticTrackingEnabled !== undefined
            ? value.automaticTrackingEnabled
            : current.automaticTrackingEnabled,
        iconKey: current.iconKey,
        colorKey: current.colorKey,
        notes: input.notes !== undefined ? value.notes : current.notes,
        isDefault: value.isDefault,
        updatedAt: now
      };
      this.accounts[index] = next;
      return copy(next);
    }
    const next: Account = {
      id: this.nextId('account'),
      ...value,
      iconKey: null,
      colorKey: null,
      status: 'active',
      createdAt: now,
      updatedAt: now
    };
    if (
      next.isDefault ||
      !this.accounts.some((item) => item.status === 'active' && item.isDefault)
    ) {
      this.clearDefault();
      next.isDefault = true;
    }
    this.accounts.push(next);
    return copy(next);
  }

  archiveAccount(id: string): Account {
    const index = this.accounts.findIndex((item) => item.id === id);
    if (index < 0) throw new CoreFinanceError('not_found');
    const next = {
      ...this.accounts[index],
      status: 'archived' as const,
      isDefault: false,
      updatedAt: Date.now()
    };
    this.accounts[index] = next;
    if (
      !this.accounts.some((item) => item.status === 'active' && item.isDefault)
    ) {
      const replacement = this.accounts.find(
        (item) => item.status === 'active'
      );
      if (replacement) replacement.isDefault = true;
    }
    return copy(next);
  }

  restoreAccount(id: string): Account {
    const index = this.accounts.findIndex((item) => item.id === id);
    if (index < 0) throw new CoreFinanceError('not_found');
    const next = {
      ...this.accounts[index],
      status: 'active' as const,
      updatedAt: Date.now()
    };
    this.accounts[index] = next;
    if (
      !this.accounts.some((item) => item.status === 'active' && item.isDefault)
    )
      next.isDefault = true;
    return copy(next);
  }

  accountBalance(id: string): number {
    return deriveAccountBalance(this.requireAccount(id), this.transactions);
  }

  listCategories(includeArchived = false): Category[] {
    return this.categories
      .filter((item) => includeArchived || item.status === 'active')
      .map(copy);
  }

  requireCategory(id: string): Category {
    const category = this.categories.find((item) => item.id === id);
    if (!category) throw new CoreFinanceError('not_found');
    return copy(category);
  }

  saveCategory(input: CategoryInput, id?: string): Category {
    const value = categoryInputSchema.parse({ ...input, id });
    this.assertCategoryParent(id ?? null, value.parentId);
    const now = Date.now();
    if (id) {
      const index = this.categories.findIndex((item) => item.id === id);
      if (index < 0) throw new CoreFinanceError('not_found');
      const next: Category = {
        ...this.categories[index],
        ...value,
        id,
        updatedAt: now
      };
      this.categories[index] = next;
      return copy(next);
    }
    const next: Category = {
      kind: 'custom',
      ...value,
      id: this.nextId('category'),
      status: 'active',
      mergedIntoId: null,
      createdAt: now,
      updatedAt: now
    };
    this.categories.push(next);
    return copy(next);
  }

  setCategoryStatus(id: string, status: 'active' | 'archived'): Category {
    const index = this.categories.findIndex((item) => item.id === id);
    if (index < 0) throw new CoreFinanceError('not_found');
    if (this.categories[index].kind !== 'custom')
      throw new CoreFinanceError('validation');
    const next = { ...this.categories[index], status, updatedAt: Date.now() };
    this.categories[index] = next;
    return copy(next);
  }

  mergeCategory(sourceId: string, targetId: string): Category {
    if (sourceId === targetId) throw new CoreFinanceError('validation');
    const sourceIndex = this.categories.findIndex(
      (item) => item.id === sourceId
    );
    const target = this.categories.find(
      (item) =>
        item.id === targetId &&
        item.kind === 'custom' &&
        item.status === 'active'
    );
    if (sourceIndex < 0 || !target) throw new CoreFinanceError('not_found');
    if (
      this.categories[sourceIndex].kind !== 'custom' ||
      this.categories[sourceIndex].status === 'merged' ||
      this.categories[sourceIndex].financialType !== target.financialType
    )
      throw new CoreFinanceError('validation');
    const stagedTransactions = this.transactions.map((item) =>
      item.categoryId === sourceId
        ? {
            ...item,
            categoryId: targetId,
            updatedAt: Date.now(),
            version: item.version + 1
          }
        : item
    );
    const next = {
      ...this.categories[sourceIndex],
      status: 'merged' as const,
      mergedIntoId: targetId,
      updatedAt: Date.now()
    };
    this.transactions = stagedTransactions;
    this.categories[sourceIndex] = next;
    return copy(next);
  }

  listTransactions(
    filters: TransactionFilterSet,
    cursor: string | null = null,
    pageSize = 50
  ): TransactionPage {
    const sorted = this.transactions
      .filter((item) => matchesFilters(item, filters))
      .sort(transactionSorter(filters.sort));
    const start = cursor
      ? Math.max(0, sorted.findIndex((item) => item.id === cursor) + 1)
      : 0;
    const items = sorted.slice(start, start + pageSize).map(copy);
    return {
      items,
      total: sorted.length,
      nextCursor:
        start + pageSize < sorted.length
          ? (items[items.length - 1]?.id ?? null)
          : null
    };
  }

  allTransactions(): Transaction[] {
    return this.transactions.map(copy);
  }

  requireTransaction(id: string): Transaction {
    const transaction = this.transactions.find((item) => item.id === id);
    if (!transaction) throw new CoreFinanceError('not_found');
    return copy(transaction);
  }

  getRemainingRefundableMinor(
    originalTransactionId: string,
    excludedRefundId?: string
  ): number {
    const original = this.transactions.find(
      (transaction) => transaction.id === originalTransactionId
    );
    return original
      ? this.remainingRefundableMinor(original, excludedRefundId)
      : 0;
  }

  saveTransaction(
    input: TransactionInput,
    id?: string,
    operationId?: string,
    source: Transaction['source'] = 'manual'
  ): Transaction {
    if (operationId) {
      const existing = this.operationResults.get(operationId);
      if (existing) return copy(existing);
    }
    const value = transactionInputSchema.parse(input);
    const current = id
      ? this.transactions.find((item) => item.id === id)
      : undefined;
    this.assertSelectable(
      value.accountId,
      value.type === 'refund' ? null : value.categoryId,
      value.destinationAccountId,
      value.currencyCode,
      current
    );
    if (value.type === 'refund') this.assertRefund(value, id);
    if (id) this.assertRefundedOriginalUpdate(id, value);
    const now = Date.now();
    if (id) {
      const index = this.transactions.findIndex((item) => item.id === id);
      if (index < 0) throw new CoreFinanceError('not_found');
      const next: Transaction = {
        ...this.transactions[index],
        ...value,
        version: this.transactions[index].version + 1,
        updatedAt: now
      };
      this.transactions[index] = next;
      return copy(next);
    }
    const next: Transaction = {
      id: this.nextId('transaction'),
      ...value,
      paymentMethod: null,
      source,
      status: 'posted',
      reviewStatus: 'none',
      syncStatus: 'pending',
      version: 1,
      adjustmentSign: 1,
      deletedAt: null,
      undoExpiresAt: null,
      createdAt: now,
      updatedAt: now
    };
    this.transactions.push(next);
    if (operationId) this.operationResults.set(operationId, next);
    return copy(next);
  }

  createCardPayoff(input: CardPayoffInput, operationId: string): Transaction {
    if (!operationId.trim()) throw new CoreFinanceError('validation');
    const transfer = this.parseCardPayoff(input);
    const existing = this.operationResults.get(operationId);
    if (existing) {
      if (
        existing.type !== 'transfer' ||
        existing.transferPurpose !== 'card_payoff' ||
        existing.accountId !== transfer.accountId ||
        existing.destinationAccountId !== transfer.destinationAccountId ||
        existing.amountMinor !== transfer.amountMinor ||
        existing.currencyCode !== transfer.currencyCode ||
        existing.occurredAt !== transfer.occurredAt ||
        existing.title !== transfer.title ||
        existing.notes !== transfer.notes
      )
        throw new CoreFinanceError('validation');
      return copy(existing);
    }
    this.assertSelectable(
      transfer.accountId,
      null,
      transfer.destinationAccountId ?? null,
      transfer.currencyCode
    );
    const card = this.requireAccount(input.cardAccountId);
    let fundingBalance: number;
    let cardBalance: number;
    try {
      fundingBalance = this.accountBalance(input.fundingAccountId);
      cardBalance = this.accountBalance(input.cardAccountId);
    } catch (error) {
      if (error instanceof RangeError) throw new CoreFinanceError('validation');
      throw error;
    }
    if (
      card.type !== 'credit_card' ||
      cardBalance >= 0 ||
      transfer.amountMinor > fundingBalance ||
      transfer.amountMinor > -cardBalance
    )
      throw new CoreFinanceError('validation');
    return this.saveTransaction(transfer, undefined, operationId);
  }

  private parseCardPayoff(input: CardPayoffInput): TransactionInput {
    try {
      return transactionInputSchema.parse({
        type: 'transfer',
        transferPurpose: 'card_payoff',
        amountMinor: input.amountMinor,
        currencyCode: input.currencyCode,
        accountId: input.fundingAccountId,
        destinationAccountId: input.cardAccountId,
        categoryId: null,
        feeMinor: 0,
        title: input.title,
        merchant: null,
        occurredAt: input.occurredAt,
        notes: input.notes ?? null,
        originalTransactionId: null,
        obligationId: null
      });
    } catch {
      throw new CoreFinanceError('validation');
    }
  }

  async saveTransactionsAtomically(
    inputs: readonly TransactionInput[],
    operationId: string,
    source: 'voice',
    persistent: boolean
  ): Promise<Transaction[]> {
    const existing = this.batchOperationResults.get(operationId);
    if (existing) return copy(existing);
    const values = inputs.map((input) => transactionInputSchema.parse(input));
    values.forEach((value) =>
      this.assertSelectable(
        value.accountId,
        value.categoryId,
        value.destinationAccountId,
        value.currencyCode
      )
    );
    const previousLength = this.transactions.length;
    const previousSequence = this.sequence;
    try {
      const created = values.map((value) =>
        this.saveTransaction(value, undefined, undefined, source)
      );
      if (persistent) {
        const database = await openDatabase(this.expectedUserId);
        await runExclusiveDatabaseTransaction(database, async (transaction) => {
          for (const item of created)
            await persistTransaction(transaction, item);
          await persistBatchOperation(transaction, operationId, created);
        });
      }
      this.batchOperationResults.set(operationId, created);
      return copy(created);
    } catch (error) {
      this.transactions.splice(previousLength);
      this.sequence = previousSequence;
      throw error;
    }
  }

  async withPlanningLedgerWrite<T>(
    input: TransactionInput,
    operationId: string,
    source: Transaction['source'],
    planningWrite: (transaction: Transaction) => Promise<T> | T
  ): Promise<{ transaction: Transaction; value: T }> {
    const previousTransactions = this.transactions.map(copy);
    const previousSequence = this.sequence;
    try {
      const transaction = this.saveTransaction(
        input,
        undefined,
        operationId,
        source
      );
      const value = await planningWrite(copy(transaction));
      return { transaction, value };
    } catch (error) {
      this.transactions = previousTransactions;
      this.sequence = previousSequence;
      throw error;
    }
  }

  saveDraft(draft: TransactionDraft): TransactionDraft {
    assertOrdinaryDraftId(draft.id);
    const saved = mergeTransactionDraft(this.drafts.get(draft.id), draft);
    this.drafts.set(saved.id, saved);
    return copy(saved);
  }

  loadDraft(id: string): TransactionDraft | null {
    assertOrdinaryDraftId(id);
    const draft = this.drafts.get(id);
    return draft ? copy(draft) : null;
  }

  discardDraft(id: string): void {
    assertOrdinaryDraftId(id);
    this.drafts.delete(id);
  }

  deleteTransaction(id: string, now = Date.now()): Transaction {
    const index = this.transactions.findIndex((item) => item.id === id);
    if (index < 0) throw new CoreFinanceError('not_found');
    const current = this.transactions[index];
    if (current.status === 'deleted') return copy(current);
    this.deletedPriorStatus.set(id, current.status);
    const next = {
      ...current,
      status: 'deleted' as const,
      deletedAt: now,
      undoExpiresAt: now + 30_000,
      updatedAt: now
    };
    this.transactions[index] = next;
    return copy(next);
  }

  undoDelete(id: string, now = Date.now()): Transaction {
    const index = this.transactions.findIndex((item) => item.id === id);
    if (index < 0) throw new CoreFinanceError('not_found');
    const current = this.transactions[index];
    if (
      current.status !== 'deleted' ||
      current.undoExpiresAt === null ||
      now > current.undoExpiresAt
    )
      throw new CoreFinanceError('expired');
    const next = {
      ...current,
      status: this.deletedPriorStatus.get(id) ?? 'posted',
      deletedAt: null,
      undoExpiresAt: null,
      updatedAt: now
    };
    this.transactions[index] = next;
    this.deletedPriorStatus.delete(id);
    return copy(next);
  }

  addConflict(conflict: SyncConflict): void {
    this.conflicts.push(copy(conflict));
  }

  saveConflict(conflict: SyncConflict): void {
    const index = this.conflicts.findIndex((item) => item.id === conflict.id);
    if (index < 0) this.conflicts.push(copy(conflict));
    else this.conflicts[index] = copy(conflict);
  }

  async persistConflictRecord(conflict: SyncConflict): Promise<void> {
    await persistConflict(await openDatabase(this.expectedUserId), conflict);
  }

  requireConflict(id: string): SyncConflict {
    const conflict = this.conflicts.find((item) => item.id === id);
    if (!conflict) throw new CoreFinanceError('not_found');
    return copy(conflict);
  }

  resolveConflict(
    id: string,
    resolution: NonNullable<SyncConflict['resolution']>
  ): Transaction {
    const conflictIndex = this.conflicts.findIndex((item) => item.id === id);
    if (conflictIndex < 0) throw new CoreFinanceError('not_found');
    const conflict = this.conflicts[conflictIndex];
    if (resolution === 'keep_both') throw new CoreFinanceError('validation');
    const selected =
      resolution === 'keep_later'
        ? conflict.laterSnapshot
        : conflict.localSnapshot;
    const index = this.transactions.findIndex(
      (item) => item.id === conflict.transactionId
    );
    if (index < 0) throw new CoreFinanceError('not_found');
    const resolved = {
      ...selected,
      syncStatus: 'pending' as const,
      updatedAt: Date.now(),
      version: selected.version + 1
    };
    this.transactions[index] = resolved;
    this.conflicts[conflictIndex] = {
      ...conflict,
      resolution,
      status: 'resolved',
      resolvedAt: Date.now()
    };
    return copy(resolved);
  }

  countTransactionsForCategory(id: string): number {
    return this.transactions.filter((item) => item.categoryId === id).length;
  }

  private async removePersistedLegacyFixtures(
    database: SQLiteDatabase,
    referencedTransactionIds: ReadonlySet<string>
  ): Promise<void> {
    const cleanup = separateLegacyFixtures(
      this.accounts,
      this.transactions,
      referencedTransactionIds
    );
    const { accounts, removedAccounts, removedTransactions, transactions } =
      cleanup;
    if (!removedTransactions.length && !removedAccounts.length) return;
    await runExclusiveDatabaseTransaction(database, async (transaction) => {
      for (const item of removedTransactions)
        await transaction.runAsync(
          'DELETE FROM finance_transactions WHERE id = ?',
          item.id
        );
      for (const item of removedAccounts)
        await transaction.runAsync(
          'DELETE FROM finance_accounts WHERE id = ?',
          item.id
        );
    });
    this.transactions = transactions;
    this.accounts = accounts;
  }

  private async persistedDependentTransactionIds(
    database: SQLiteDatabase
  ): Promise<string[]> {
    const [salaryReceipts, obligationPayments, goalMovements, feedback] =
      await Promise.all([
        database.getAllAsync<{ transaction_id: string }>(
          'SELECT transaction_id FROM planning_salary_receipts'
        ),
        database.getAllAsync<{ transaction_id: string }>(
          'SELECT transaction_id FROM planning_obligation_payments'
        ),
        database.getAllAsync<{ linked_transaction_id: string }>(
          'SELECT linked_transaction_id FROM planning_goal_movements WHERE linked_transaction_id IS NOT NULL'
        ),
        database.getAllAsync<{ transaction_id: string }>(
          'SELECT transaction_id FROM tracking_feedback'
        )
      ]);
    return [
      ...salaryReceipts.map((item) => item.transaction_id),
      ...obligationPayments.map((item) => item.transaction_id),
      ...goalMovements.map((item) => item.linked_transaction_id),
      ...feedback.map((item) => item.transaction_id)
    ];
  }

  private shouldReplaceEmptyDefaultLedger(
    seededAccounts: readonly Account[],
    seededCategories: readonly Category[],
    seededTransactions: readonly Transaction[],
    persistedWorkCount: number
  ): boolean {
    return (
      this.replaceEmptyDefaultLedger &&
      seededAccounts.length > 0 &&
      seededCategories.length > 0 &&
      seededTransactions.length > 0 &&
      persistedWorkCount === 0 &&
      this.transactions.length === 0 &&
      this.accounts.length === 1 &&
      isEmptyDefaultAccount(this.accounts[0]) &&
      this.categories.every((category) => category.kind === 'system')
    );
  }

  private clearDefault(exceptId?: string): void {
    this.accounts.forEach((item) => {
      if (item.id !== exceptId) item.isDefault = false;
    });
  }

  private assertSelectable(
    accountId: string,
    categoryId: string | null,
    destinationId: string | null,
    currencyCode: string,
    current?: Transaction
  ): void {
    const preservesLegacyBoundary = Boolean(
      current &&
      current.accountId === accountId &&
      current.destinationAccountId === destinationId &&
      current.currencyCode === currencyCode
    );
    const account = this.requireAccount(accountId);
    if (account.status !== 'active') throw new CoreFinanceError('archived');
    if (account.currencyCode !== currencyCode && !preservesLegacyBoundary)
      throw new CoreFinanceError('validation');
    if (destinationId) {
      const destination = this.requireAccount(destinationId);
      if (destination.status !== 'active')
        throw new CoreFinanceError('archived');
      if (destination.currencyCode !== currencyCode && !preservesLegacyBoundary)
        throw new CoreFinanceError('validation');
    }
    if (categoryId && this.requireCategory(categoryId).status !== 'active')
      throw new CoreFinanceError('archived');
  }

  private assertRefund(value: TransactionInput, currentId?: string): void {
    const original = this.transactions.find(
      (transaction) => transaction.id === value.originalTransactionId
    );
    if (
      !original ||
      original.id === currentId ||
      original.type !== 'expense' ||
      !isConfirmedTransaction(original) ||
      original.accountId !== value.accountId ||
      original.currencyCode !== value.currencyCode ||
      original.categoryId !== value.categoryId ||
      value.amountMinor > this.remainingRefundableMinor(original, currentId)
    )
      throw new CoreFinanceError('validation');
  }

  private assertRefundedOriginalUpdate(
    id: string,
    value: TransactionInput
  ): void {
    const linkedRefunds = this.activeRefundsFor(id);
    if (!linkedRefunds.length) return;
    const refundedMinor = linkedRefunds.reduce(
      (total, refund) => total + refund.amountMinor,
      0
    );
    if (
      value.type !== 'expense' ||
      linkedRefunds.some(
        (refund) =>
          refund.accountId !== value.accountId ||
          refund.currencyCode !== value.currencyCode ||
          refund.categoryId !== value.categoryId
      ) ||
      value.amountMinor < refundedMinor
    )
      throw new CoreFinanceError('validation');
  }

  private remainingRefundableMinor(
    original: Transaction,
    excludedRefundId?: string
  ): number {
    if (original.type !== 'expense' || !isConfirmedTransaction(original))
      return 0;
    if (this.hasActiveReversal(original.id)) return 0;
    const refunded = this.activeRefundsFor(
      original.id,
      excludedRefundId
    ).reduce((total, transaction) => total + transaction.amountMinor, 0);
    return Math.max(0, original.amountMinor - refunded);
  }

  private activeRefundsFor(
    originalId: string,
    excludedRefundId?: string
  ): Transaction[] {
    const transactions = excludedRefundId
      ? this.transactions.filter(
          (transaction) => transaction.id !== excludedRefundId
        )
      : this.transactions;
    const projections = projectTransactionEffects(transactions, null);
    return transactions.filter((transaction) => {
      if (
        transaction.type !== 'refund' ||
        transaction.originalTransactionId !== originalId
      )
        return false;
      const projection = projections.get(transaction.id);
      return Boolean(
        projection &&
        (projection.confirmed.expenseMinor !== 0 ||
          projection.pending.expenseMinor !== 0)
      );
    });
  }

  private hasActiveReversal(originalId: string): boolean {
    const projections = projectTransactionEffects(this.transactions, null);
    return this.transactions.some((transaction) => {
      if (
        transaction.type !== 'reversal' ||
        transaction.originalTransactionId !== originalId
      )
        return false;
      const projection = projections.get(transaction.id);
      return Boolean(
        projection &&
        (projection.confirmed.expenseMinor !== 0 ||
          projection.pending.expenseMinor !== 0)
      );
    });
  }

  private normalizeLegacyTransferData(): {
    categories: Category[];
    transactions: Transaction[];
  } {
    const categories: Category[] = [];
    const transactions: Transaction[] = [];
    const defaultCategories = createDefaultCategories();
    const remittance = defaultCategories.find(
      (category) => category.id === 'remittance'
    )!;
    const remittanceIndex = this.categories.findIndex(
      (category) => category.id === remittance.id
    );
    if (remittanceIndex === -1) {
      this.categories.push(copy(remittance));
      categories.push(remittance);
    } else if (
      JSON.stringify(this.categories[remittanceIndex]) !==
      JSON.stringify(remittance)
    ) {
      this.categories[remittanceIndex] = copy(remittance);
      categories.push(remittance);
    }
    this.categories = this.categories.map((category) => {
      const linkedTypes = new Set(
        this.transactions.flatMap((transaction) =>
          transaction.categoryId === category.id &&
          (transaction.type === 'income' || transaction.type === 'expense')
            ? [transaction.type]
            : []
        )
      );
      const inferredFinancialType =
        (category.kind === 'system'
          ? defaultCategories.find((item) => item.id === category.id)
              ?.financialType
          : undefined) ??
        (category.kind === 'custom' && linkedTypes.size === 1
          ? linkedTypes.values().next().value
          : undefined);
      let normalized = category.financialType
        ? category
        : inferredFinancialType
          ? { ...category, financialType: inferredFinancialType }
          : {
              ...category,
              financialType: null,
              status:
                category.status === 'active'
                  ? ('archived' as const)
                  : category.status
            };
      if (
        category.id !== 'transfers' ||
        category.kind !== 'system' ||
        category.status === 'archived'
      ) {
        if (normalized !== category) categories.push(normalized);
        return normalized;
      }
      normalized = { ...normalized, status: 'archived' as const };
      categories.push(normalized);
      return normalized;
    });
    this.transactions = this.transactions.map((transaction) => {
      if (transaction.type !== 'transfer' || transaction.categoryId === null)
        return transaction;
      const repaired = { ...transaction, categoryId: null };
      transactions.push(repaired);
      return repaired;
    });
    return { categories, transactions };
  }

  private assertCategoryParent(
    id: string | null,
    parentId: string | null
  ): void {
    if (!parentId) return;
    let current: string | null = parentId;
    while (current) {
      if (current === id) throw new CoreFinanceError('validation');
      current =
        this.categories.find((item) => item.id === current)?.parentId ?? null;
    }
  }

  private nextId(prefix: string): string {
    this.sequence += 1;
    return `${prefix}-${Date.now()}-${this.sequence}`;
  }
}

type SqlRunner = Pick<SQLiteDatabase, 'runAsync'>;

function parseRows<T>(rows: readonly { payload: string }[]): T[] {
  return rows.map((row) => JSON.parse(row.payload) as T);
}

async function persistAccount(
  database: SqlRunner,
  account: Account
): Promise<void> {
  await database.runAsync(
    'INSERT INTO finance_accounts (id, payload, status, is_default, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, status = excluded.status, is_default = excluded.is_default, updated_at = excluded.updated_at',
    account.id,
    JSON.stringify(account),
    account.status,
    account.isDefault ? 1 : 0,
    account.updatedAt
  );
}

async function persistCategory(
  database: SqlRunner,
  category: Category
): Promise<void> {
  await persistCategoryBatch(database, [category]);
}

async function persistCategoryBatch(
  database: SqlRunner,
  categories: readonly Category[]
): Promise<void> {
  await database.runAsync(
    `INSERT INTO finance_categories (id, payload, parent_id, status, merged_into_id, updated_at) VALUES ${categories.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')} ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, parent_id = excluded.parent_id, status = excluded.status, merged_into_id = excluded.merged_into_id, updated_at = excluded.updated_at`,
    ...categories.flatMap((category) => [
      category.id,
      JSON.stringify(category),
      category.parentId,
      category.status,
      category.mergedIntoId,
      category.updatedAt
    ])
  );
}

async function persistTransaction(
  database: SqlRunner,
  transaction: Transaction
): Promise<void> {
  await database.runAsync(
    'INSERT INTO finance_transactions (id, payload, account_id, destination_account_id, category_id, occurred_at, type, source, status, sync_status, review_status, normalized_title, amount_minor, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, account_id = excluded.account_id, destination_account_id = excluded.destination_account_id, category_id = excluded.category_id, occurred_at = excluded.occurred_at, type = excluded.type, source = excluded.source, status = excluded.status, sync_status = excluded.sync_status, review_status = excluded.review_status, normalized_title = excluded.normalized_title, amount_minor = excluded.amount_minor, updated_at = excluded.updated_at',
    transaction.id,
    JSON.stringify(transaction),
    transaction.accountId,
    transaction.destinationAccountId,
    transaction.categoryId,
    transaction.occurredAt,
    transaction.type,
    transaction.source,
    transaction.status,
    transaction.syncStatus,
    transaction.reviewStatus,
    normalizeSearch(`${transaction.title} ${transaction.merchant ?? ''}`),
    transaction.amountMinor,
    transaction.updatedAt
  );
}

async function persistOperation(
  database: SqlRunner,
  operationId: string,
  transaction: Transaction
): Promise<void> {
  await database.runAsync(
    'INSERT INTO finance_operations (id, operation_id, transaction_id, payload, kind, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET operation_id = excluded.operation_id, transaction_id = excluded.transaction_id, payload = excluded.payload, kind = excluded.kind, status = excluded.status, created_at = excluded.created_at',
    `operation-${operationId}`,
    operationId,
    transaction.id,
    JSON.stringify(transaction),
    'transaction_create',
    'succeeded',
    transaction.createdAt
  );
}

async function persistBatchOperation(
  database: SqlRunner,
  operationId: string,
  transactions: readonly Transaction[]
): Promise<void> {
  const first = transactions[0];
  if (!first) throw new CoreFinanceError('validation');
  await database.runAsync(
    'INSERT INTO finance_operations (id, operation_id, transaction_id, payload, kind, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, status = excluded.status, created_at = excluded.created_at',
    `operation-${operationId}`,
    operationId,
    first.id,
    JSON.stringify(transactions),
    'transaction_batch',
    'succeeded',
    first.createdAt
  );
}

async function persistDraft(
  database: SqlRunner,
  draft: TransactionDraft
): Promise<void> {
  await database.runAsync(
    'INSERT INTO finance_drafts (id, payload, status, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, status = excluded.status, updated_at = excluded.updated_at',
    draft.id,
    JSON.stringify(draft),
    draft.status,
    draft.updatedAt
  );
}

async function persistConflict(
  database: SqlRunner,
  conflict: SyncConflict
): Promise<void> {
  await database.runAsync(
    'INSERT INTO finance_sync_conflicts (id, transaction_id, payload, status, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET transaction_id = excluded.transaction_id, payload = excluded.payload, status = excluded.status, created_at = excluded.created_at',
    conflict.id,
    conflict.transactionId,
    JSON.stringify(conflict),
    conflict.status,
    conflict.createdAt
  );
}

function transactionSorter(sort: TransactionFilterSet['sort']) {
  return (a: Transaction, b: Transaction) => {
    if (sort === 'oldest')
      return a.occurredAt - b.occurredAt || a.id.localeCompare(b.id);
    if (sort === 'amount_high')
      return (
        b.amountMinor - a.amountMinor ||
        b.occurredAt - a.occurredAt ||
        b.id.localeCompare(a.id)
      );
    if (sort === 'amount_low')
      return (
        a.amountMinor - b.amountMinor ||
        b.occurredAt - a.occurredAt ||
        b.id.localeCompare(a.id)
      );
    return b.occurredAt - a.occurredAt || b.id.localeCompare(a.id);
  };
}

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function accountWithTrackingDefault(account: Account): Account {
  return {
    ...copy(account),
    statementDay: account.statementDay ?? null,
    paymentDueDay: account.paymentDueDay ?? null,
    monthlyInterestRateBasisPoints:
      account.monthlyInterestRateBasisPoints ?? null,
    minimumPaymentMinor: account.minimumPaymentMinor ?? null,
    automaticTrackingEnabled: account.automaticTrackingEnabled ?? true
  };
}

function isEmptyDefaultAccount(account: Account): boolean {
  return (
    account.id === 'account-default' &&
    account.name === 'Masarifi' &&
    account.type === 'bank' &&
    account.currencyCode === 'SAR' &&
    account.openingBalanceMinor === 0 &&
    account.institution === null &&
    account.lastFour === null &&
    account.creditLimitMinor === null &&
    account.statementDay === null &&
    account.paymentDueDay === null &&
    account.monthlyInterestRateBasisPoints === null &&
    account.minimumPaymentMinor === null &&
    account.isDefault &&
    account.iconKey === 'bank' &&
    account.colorKey === 'account-teal' &&
    account.notes === null &&
    account.status === 'active'
  );
}

function separateLegacyFixtures(
  accounts: readonly Account[],
  transactions: readonly Transaction[],
  referencedTransactionIds: ReadonlySet<string>
) {
  const retainedTransactions = transactions.filter(
    (transaction) =>
      !isLegacyFixtureTransaction(transaction) ||
      referencedTransactionIds.has(transaction.id)
  );
  const retainedAccounts = accounts.filter((account) =>
    retainsLegacyAccount(account, retainedTransactions)
  );
  return {
    accounts: retainedAccounts,
    removedAccounts: accounts.filter(
      (account) => !retainedAccounts.includes(account)
    ),
    removedTransactions: transactions.filter(
      (transaction) => !retainedTransactions.includes(transaction)
    ),
    transactions: retainedTransactions
  };
}

function retainsLegacyAccount(
  account: Account,
  transactions: readonly Transaction[]
): boolean {
  return (
    !isLegacyFixtureAccount(account) ||
    transactions.some(
      (transaction) =>
        transaction.accountId === account.id ||
        transaction.destinationAccountId === account.id
    )
  );
}
