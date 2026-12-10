import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { z } from 'zod';

/**
 * Progress of one "add old messages" run (T85). The scan itself happens inside
 * the tracking coordinator; this record tells it where to continue and lets the
 * user undo what the run added. Nothing here contains message text.
 */
const historyImportSchema = z.object({
  version: z.literal(1),
  runId: z.string().uuid().optional(),
  ownerId: z.string().min(1),
  status: z.enum(['running', 'done', 'undone', 'failed']),
  months: z.union([z.literal(1), z.literal(3), z.literal(6)]),
  from: z.number().int().nonnegative(),
  cursor: z.number().int().nonnegative(),
  cursorId: z.string().regex(/^(0|[1-9][0-9]{0,18})$/),
  /** Live SMS consent boundary at scan time: every scanned message is at or before it. */
  until: z.number().int().nonnegative().nullable(),
  found: z.number().int().nonnegative(),
  startedAt: z.number().int().nonnegative(),
  completedAt: z.number().int().nonnegative().nullable()
});

export type SmsHistoryImportState = z.infer<typeof historyImportSchema>;
export type SmsHistoryMonths = SmsHistoryImportState['months'];

interface StorageLike {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const keyFor = (ownerId: string) =>
  `masarifi.tracking.smsHistory.v1.${ownerId}`;

export class SmsHistoryImportStore {
  constructor(private readonly storage: StorageLike = AsyncStorage) {}

  private readonly pending = new Map<string, Promise<void>>();

  async list(ownerId: string): Promise<SmsHistoryImportState[]> {
    const raw = await this.storage.getItem(keyFor(ownerId));
    if (!raw) return [];
    let value: unknown;
    try { value = JSON.parse(raw); } catch { return []; }
    // Before the history list, this key held a single run.
    const entries = Array.isArray(value) ? value : [value];
    return entries.flatMap(entry => {
      const parsed = historyImportSchema.safeParse(entry);
      return parsed.success && parsed.data.ownerId === ownerId ? [parsed.data] : [];
    });
  }

  async load(ownerId: string, runId?: string): Promise<SmsHistoryImportState | null> {
    const runs = await this.list(ownerId);
    return (runId ? runs.find(run => run.runId === runId) : runs[0]) ?? null;
  }

  private async change(ownerId: string, action: () => Promise<void>): Promise<void> {
    const previous = this.pending.get(ownerId) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(action);
    this.pending.set(ownerId, next);
    try { await next; }
    finally { if (this.pending.get(ownerId) === next) this.pending.delete(ownerId); }
  }

  async save(state: SmsHistoryImportState): Promise<void> {
    const next = historyImportSchema.parse(state);
    await this.change(next.ownerId, async () => {
      const runs = await this.list(next.ownerId);
      const index = runs.findIndex(run => run.runId === next.runId);
      if (index < 0) {
        if (next.status === 'undone') return;
        runs.unshift(next);
      } else if (runs[index]?.status !== 'undone') runs[index] = next;
      await this.storage.setItem(keyFor(next.ownerId), JSON.stringify(runs));
    });
  }

  async clear(ownerId: string): Promise<void> {
    await this.change(ownerId, () => this.storage.removeItem(keyFor(ownerId)));
  }
}

export const smsHistoryImportStore = new SmsHistoryImportStore();

export function newSmsHistoryImport(
  ownerId: string,
  months: SmsHistoryMonths,
  now: number
): SmsHistoryImportState {
  const from = Math.max(0, now - months * 31 * 24 * 60 * 60 * 1000);
  return {
    version: 1,
    runId: randomUUID(),
    ownerId,
    status: 'running',
    months,
    from,
    cursor: from,
    cursorId: '0',
    until: null,
    found: 0,
    startedAt: now,
    completedAt: null
  };
}
