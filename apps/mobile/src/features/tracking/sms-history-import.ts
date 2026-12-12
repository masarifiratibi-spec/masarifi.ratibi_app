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
  undo(ownerId: string, runId: string): Promise<number>;
  now(): number;
}

/** Safety stop: 6 months of busy bank messages fit well inside this many passes. */
const MAX_SYNC_PASSES = 60;

async function productionDependencies(): Promise<SmsHistoryImportDependencies> {
  const [{ syncAutomaticTracking }, { automaticTrackingService }] = await Promise.all([
    import('@/services/automatic-tracking-coordinator'),
    import('@/services/automatic-tracking-service')
  ]);
  return {
    store: smsHistoryImportStore,
    sync: syncAutomaticTracking,
    undo(ownerId, runId) {
      if (!automaticTrackingService.undoSmsHistory) throw new Error('tracking_history_undo_unavailable');
      return automaticTrackingService.undoSmsHistory(ownerId, runId);
    },
    now: Date.now
  };
}

/**
 * Reads the bank SMS of the chosen period that arrived before automatic tracking
 * was turned on, and sends them through the same tracking pipeline as live SMS:
 * same rules, same duplicate protection, same review for unclear messages.
 */
const activeRuns = new Map<string, Promise<SmsHistoryImportState>>();

export async function runSmsHistoryImport(
  ownerId: string,
  months: SmsHistoryMonths,
  onProgress?: (state: SmsHistoryImportState) => void,
  injected?: SmsHistoryImportDependencies
): Promise<SmsHistoryImportState> {
  const running = activeRuns.get(ownerId);
  if (running) return running;
  const next = advanceSmsHistoryImport(ownerId, months, onProgress, injected);
  activeRuns.set(ownerId, next);
  try { return await next; }
  finally { activeRuns.delete(ownerId); }
}

async function advanceSmsHistoryImport(
  ownerId: string,
  months: SmsHistoryMonths,
  onProgress?: (state: SmsHistoryImportState) => void,
  injected?: SmsHistoryImportDependencies
): Promise<SmsHistoryImportState> {
  const deps = injected ?? (await productionDependencies());
  const previous = await deps.store.load(ownerId);
  let state = previous?.status === 'running' ? previous : newSmsHistoryImport(ownerId, months, deps.now());
  if (state !== previous) await deps.store.save(state);
  onProgress?.(state);
  let idlePasses = 0;
  for (let pass = 0; pass < MAX_SYNC_PASSES; pass++) {
    const before = state;
    const result = await deps.sync();
    state = (await deps.store.load(ownerId, state.runId)) ?? state;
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

export async function undoSmsHistoryImport(
  ownerId: string,
  expectedRunId: string,
  injected?: SmsHistoryImportDependencies
): Promise<number> {
  const deps = injected ?? (await productionDependencies());
  const run = await deps.store.load(ownerId, expectedRunId);
  if (!run?.runId || run.runId !== expectedRunId || run.status === 'running') throw new Error('tracking_history_undo_unavailable');
  if (run.status === 'undone') return 0;
  const removed = await deps.undo(ownerId, run.runId);
  await deps.store.save({ ...run, status: 'undone', completedAt: deps.now() });
  return removed;
}
