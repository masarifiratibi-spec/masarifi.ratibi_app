jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual('node:crypto').randomUUID() }));
import type { SmsHistoryImportState } from '@/storage/sms-history-import-store';

import {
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
    undo: jest.fn(async () => 0),
    now: () => NOW,
    ...overrides
  };
}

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
    runId: 'cc8fb40d-b496-4416-a90d-b41d7adc63dc',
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

  it('uses the server receipt for this owner and run', async () => {
    const store = memoryStore(finished);
    const undo = jest.fn(async () => 2);
    expect(await undoSmsHistoryImport('owner-1', finished.runId!, deps({ store, undo }))).toBe(2);
    expect(undo).toHaveBeenCalledWith('owner-1', finished.runId);
    expect(store.current()?.status).toBe('undone');
  });

  it('keeps the run retryable after a failed response and protects legacy runs', async () => {
    const undo = jest.fn(async () => { throw new Error('offline'); });
    const store = memoryStore(finished);
    await expect(undoSmsHistoryImport('owner-1', 'other-run', deps({ store, undo }))).rejects.toThrow('unavailable');
    expect(undo).not.toHaveBeenCalled();
    await expect(undoSmsHistoryImport('owner-1', finished.runId!, deps({ store, undo }))).rejects.toThrow('offline');
    expect(store.current()?.status).toBe('done');
    await store.save({ ...finished, runId: undefined });
    await expect(undoSmsHistoryImport('owner-1', finished.runId!, deps({ store, undo }))).rejects.toThrow('unavailable');
    expect(undo).toHaveBeenCalledTimes(1);
  });
});
