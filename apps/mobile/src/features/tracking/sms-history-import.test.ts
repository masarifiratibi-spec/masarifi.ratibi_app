import type { Transaction } from '@/domain/core-finance';
import type { SmsHistoryImportState } from '@/storage/sms-history-import-store';

import {
  addedByHistoryImport,
  runSmsHistoryImport,
  undoSmsHistoryImport,
  type SmsHistoryImportDependencies
} from './sms-history-import';

const day = 24 * 60 * 60 * 1000;
const NOW = 400 * day;

function memoryStore(initial: SmsHistoryImportState | null = null) {
  let state = initial;
  return {
    load: jest.fn(async () => state),
    save: jest.fn(async (next: SmsHistoryImportState) => {
      state = next;
    }),
    current: () => state
  };
}

function deps(
  overrides: Partial<SmsHistoryImportDependencies> & {
    store: ReturnType<typeof memoryStore>;
  }
): SmsHistoryImportDependencies {
  return {
    sync: jest.fn(async () => ({ status: 'idle' })),
    finance: {
      listTransactions: jest.fn(async () => ({ items: [], nextCursor: null })),
      deleteTransaction: jest.fn(async () => ({}) as never)
    },
    now: () => NOW,
    ...overrides
  };
}

const transaction = (patch: Partial<Transaction>): Transaction =>
  ({
    id: 't',
    source: 'automatic',
    status: 'posted',
    occurredAt: NOW - 30 * day,
    createdAt: NOW + 1000,
    ...patch
  }) as Transaction;

describe('runSmsHistoryImport', () => {
  it('keeps syncing until the coordinator finishes the run', async () => {
    const store = memoryStore();
    let pass = 0;
    const sync = jest.fn(async () => {
      pass += 1;
      const state = store.current()!;
      await store.save({
        ...state,
        cursor: state.cursor + 1,
        found: state.found + 2,
        status: pass === 3 ? 'done' : 'running'
      });
      return { status: 'queued' };
    });
    const progress: number[] = [];

    const result = await runSmsHistoryImport(
      'owner-1',
      3,
      (state) => progress.push(state.found),
      deps({ store, sync })
    );

    expect(sync).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({ status: 'done', found: 6, months: 3 });
    expect(result.from).toBe(NOW - 3 * 31 * day);
    expect(progress.at(-1)).toBe(6);
  });

  it('stops with a failure when tracking does not advance the run twice in a row', async () => {
    const store = memoryStore();
    const sync = jest.fn(async () => ({ status: 'idle' }));
    const result = await runSmsHistoryImport(
      'owner-1',
      1,
      undefined,
      deps({ store, sync })
    );
    expect(sync).toHaveBeenCalledTimes(2);
    expect(result.status).toBe('failed');
    expect(store.current()?.status).toBe('failed');
  });

  it('tolerates one sync that was already running when the import started', async () => {
    const store = memoryStore();
    let pass = 0;
    const sync = jest.fn(async () => {
      pass += 1;
      if (pass > 1)
        await store.save({ ...store.current()!, cursor: 99, status: 'done' });
      return { status: 'idle' };
    });
    const result = await runSmsHistoryImport(
      'owner-1',
      1,
      undefined,
      deps({ store, sync })
    );
    expect(result.status).toBe('done');
  });
});

describe('undoSmsHistoryImport', () => {
  const finished: SmsHistoryImportState = {
    version: 1,
    ownerId: 'owner-1',
    status: 'done',
    months: 3,
    from: NOW - 93 * day,
    cursor: NOW - day,
    cursorId: '9',
    until: NOW - day,
    found: 3,
    startedAt: NOW,
    completedAt: NOW + 5000
  };

  it('only matches automatic transactions dated before tracking and created by this run', () => {
    expect(addedByHistoryImport(transaction({}), finished)).toBe(true);
    expect(
      addedByHistoryImport(transaction({ source: 'manual' }), finished)
    ).toBe(false);
    expect(
      addedByHistoryImport(transaction({ createdAt: NOW - 1 }), finished)
    ).toBe(false);
    expect(
      addedByHistoryImport(transaction({ occurredAt: NOW + day }), finished)
    ).toBe(false);
  });

  it('deletes what the run added and marks it undone', async () => {
    const store = memoryStore(finished);
    const listTransactions = jest.fn(async () => ({
      items: [
        transaction({ id: 'old-1' }),
        transaction({ id: 'live', createdAt: NOW - day }),
        transaction({ id: 'old-2' })
      ],
      nextCursor: null
    }));
    const deleteTransaction = jest.fn(async (_id: string) => ({}) as never);

    const removed = await undoSmsHistoryImport(
      'owner-1',
      deps({ store, finance: { listTransactions, deleteTransaction } })
    );

    expect(removed).toBe(2);
    expect(deleteTransaction.mock.calls.map(([id]) => id)).toEqual([
      'old-1',
      'old-2'
    ]);
    expect(listTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        periodStart: finished.from,
        periodEnd: finished.until,
        sources: ['automatic']
      }),
      null,
      100
    );
    expect(store.current()?.status).toBe('undone');
  });

  it('does nothing for a run that is still in progress', async () => {
    const store = memoryStore({ ...finished, status: 'running' });
    const deleteTransaction = jest.fn();
    expect(
      await undoSmsHistoryImport(
        'owner-1',
        deps({
          store,
          finance: {
            listTransactions: jest.fn(),
            deleteTransaction
          } as never
        })
      )
    ).toBe(0);
    expect(deleteTransaction).not.toHaveBeenCalled();
  });
});
