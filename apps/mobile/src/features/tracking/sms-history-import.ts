import {
  emptyTransactionFilters,
  type Transaction
} from '@/domain/core-finance';
import type { CoreFinanceService } from '@/services/contracts/core-finance-service';
import {
  newSmsHistoryImport,
  smsHistoryImportStore,
  type SmsHistoryImportState,
  type SmsHistoryImportStore,
  type SmsHistoryMonths
} from '@/services/sms-history-import-progress';

export interface SmsHistoryImportDependencies {
  store: Pick<SmsHistoryImportStore, 'load' | 'save'>;
  /** One tracking sync pass; it advances a running history import by a few pages. */
  sync(): Promise<{ status: string }>;
  finance: Pick<CoreFinanceService, 'listTransactions' | 'deleteTransaction'>;
  now(): number;
}

/** Safety stop: 6 months of busy bank messages fit well inside this many passes. */
const MAX_SYNC_PASSES = 60;

async function productionDependencies(): Promise<SmsHistoryImportDependencies> {
  const [{ syncAutomaticTracking }, { coreFinanceService }] = await Promise.all(
    [
      import('@/services/automatic-tracking-coordinator'),
      import('@/services/mocks/core-finance-service')
    ]
  );
  return {
    store: smsHistoryImportStore,
    sync: syncAutomaticTracking,
    finance: coreFinanceService,
    now: Date.now
  };
}

/**
 * Reads the bank SMS of the chosen period that arrived before automatic tracking
 * was turned on, and sends them through the same tracking pipeline as live SMS:
 * same rules, same duplicate protection, same review for unclear messages.
 */
export async function runSmsHistoryImport(
  ownerId: string,
  months: SmsHistoryMonths,
  onProgress?: (state: SmsHistoryImportState) => void,
  injected?: SmsHistoryImportDependencies
): Promise<SmsHistoryImportState> {
  const deps = injected ?? (await productionDependencies());
  let state = newSmsHistoryImport(ownerId, months, deps.now());
  await deps.store.save(state);
  onProgress?.(state);
  let idlePasses = 0;
  for (let pass = 0; pass < MAX_SYNC_PASSES; pass++) {
    const before = state;
    const result = await deps.sync();
    state = (await deps.store.load(ownerId)) ?? state;
    onProgress?.(state);
    if (state.status !== 'running') return state;
    const stalled =
      state.cursor === before.cursor && state.cursorId === before.cursorId;
    // One idle pass can be a sync that was already running before the request.
    // Two in a row mean tracking is off, paused or failing.
    idlePasses = stalled ? idlePasses + 1 : 0;
    if (idlePasses >= 2) break;
    if (result.status === 'error' && stalled) break;
  }
  state = { ...state, status: 'failed', completedAt: deps.now() };
  await deps.store.save(state);
  onProgress?.(state);
  return state;
}

/** Transactions this run added: automatic, dated before tracking began, created after the run started. */
export function addedByHistoryImport(
  transaction: Transaction,
  run: SmsHistoryImportState
): boolean {
  return (
    transaction.source === 'automatic' &&
    transaction.status !== 'deleted' &&
    transaction.createdAt >= run.startedAt &&
    transaction.occurredAt <= (run.until ?? run.startedAt)
  );
}

export async function undoSmsHistoryImport(
  ownerId: string,
  injected?: SmsHistoryImportDependencies
): Promise<number> {
  const deps = injected ?? (await productionDependencies());
  const run = await deps.store.load(ownerId);
  if (!run || run.status === 'undone' || run.status === 'running') return 0;
  const added: string[] = [];
  let cursor: string | null = null;
  const seen = new Set<string>();
  do {
    const page = await deps.finance.listTransactions(
      {
        ...emptyTransactionFilters,
        periodStart: run.from,
        periodEnd: run.until ?? run.startedAt,
        sources: ['automatic'],
        sort: 'oldest'
      },
      cursor,
      100
    );
    for (const transaction of page.items)
      if (addedByHistoryImport(transaction, run)) added.push(transaction.id);
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) break;
    if (cursor) seen.add(cursor);
  } while (cursor);
  for (const id of added) await deps.finance.deleteTransaction(id);
  await deps.store.save({ ...run, status: 'undone', completedAt: deps.now() });
  return added.length;
}
