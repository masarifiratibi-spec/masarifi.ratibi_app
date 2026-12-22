import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';
import { z } from 'zod';
import {
  validateClassification,
  validateRuleSnapshot,
  type RuleSnapshot
} from '@masarifi/transaction-parser';
import type { KeywordRule } from '@/domain/app-shell';
import { openDatabase, runExclusiveDatabaseTransaction } from './database';
import {
  trackingInstallationReceiptSchema,
  type TrackingInstallationReceipt
} from './tracking-installation-contract';

import type {
  TrackingDiagnostic,
  TrackingImportEvent,
  TrackingImportSubmission,
  TrackingMode
} from '@/domain/automatic-tracking';

import {
  assertTrackingAvailable,
  captureTrackingAdmission,
  useTrackingAdmission
} from '@/state/tracking-admission';

const storageKey = 'masarifi.tracking.smsImportQueue.v1';
const diagnosticWindowSize = 1000;
type DiagnosticArchive = 'sms_diagnostic_archive' | 'sms_diagnostic_archive_v3';
type QueueMutation = (
  state: SmsImportQueueState,
  transaction: SQLiteDatabase,
  archive: DiagnosticArchive
) => void | Promise<void>;

interface StorageLike {
  getItem(key: string): Promise<string | null>;
  removeItem(key: string): Promise<void>;
}

export interface SmsImportQueueEntry {
  idempotencyKey: string;
  submission: TrackingImportSubmission;
  sessionId: string | null;
}

export interface SmsRuleSnapshot {
  installation?: TrackingInstallationReceipt;
  sourceAdmissionPolicy?: 'financial_content_v1';
  currencyAccountPolicy?: 'source_currency_v1';
  policyActivatedAt?: number;
  policySmsActivationId?: string;
  activation?: {
    smsActivatedAt: number;
    smsActivationId?: string;
    notificationActivatedAt: number;
  };
  accountingPolicy?: 'default_account_nominal_v1';
  keywords: ({ value: string; enabled: boolean } & Partial<KeywordRule>)[];
  senders: {
    normalizedSender: string;
    enabled: boolean;
    trusted: boolean;
  }[];
  snapshot?: RuleSnapshot;
  configurationRevision?: string;
  bindings?: {
    provider: string;
    role: 'card' | 'account' | 'cash_card' | 'cash_account';
    suffix: string;
    accountId: string;
  }[];
  rolloutMode?: 'shadow' | 'review' | 'automatic';
  requiresRefresh?: boolean;
}

export interface SmsImportQueueState {
  version: 1;
  ownerId: string;
  pending: SmsImportQueueEntry[];
  cursor: number | null;
  cursorId?: string;
  fingerprints: string[];
  mode: TrackingMode | null;
  rules: SmsRuleSnapshot;
  activation?: {
    smsActivatedAt: number;
    smsActivationId?: string;
    notificationActivatedAt: number;
  };
  diagnostics?: TrackingDiagnostic[];
}

export type { TrackingDiagnostic } from '@/domain/automatic-tracking';

export class SmsImportQueue {
  constructor(private readonly storage: StorageLike = AsyncStorage) {}

  async load(ownerId: string): Promise<SmsImportQueueState> {
    return this.update(ownerId);
  }

  async enqueue(
    ownerId: string,
    input: {
      idempotencyKey: string;
      submission: TrackingImportSubmission;
      cursor: number;
      cursorId?: string;
      fingerprints: readonly string[];
      mode?: TrackingMode;
    }
  ): Promise<SmsImportQueueState> {
    return this.update(ownerId, (state) => {
      if (
        !state.pending.some(
          (item) => item.idempotencyKey === input.idempotencyKey
        )
      ) {
        if (state.pending.length >= 100) throw new Error('sms_queue_full');
        state.pending.push({
          idempotencyKey: input.idempotencyKey,
          submission: minimize(input.submission),
          sessionId: null
        });
      }
      state.cursor = Math.max(state.cursor ?? 0, input.cursor);
      if (input.cursorId) state.cursorId = input.cursorId;
      state.fingerprints = [
        ...new Set([...state.fingerprints, ...input.fingerprints])
      ].slice(-500);
      if (input.mode) state.mode = input.mode;
    });
  }

  async checkpoint(
    ownerId: string,
    cursor: number,
    fingerprints: readonly string[],
    mode?: TrackingMode,
    cursorId?: string
  ): Promise<SmsImportQueueState> {
    return this.update(ownerId, (state) => {
      state.cursor = Math.max(state.cursor ?? 0, cursor);
      if (cursorId) state.cursorId = cursorId;
      state.fingerprints = [
        ...new Set([...state.fingerprints, ...fingerprints])
      ].slice(-500);
      if (mode) state.mode = mode;
    });
  }

  async markSubmitted(
    ownerId: string,
    idempotencyKey: string,
    sessionId: string
  ): Promise<SmsImportQueueState> {
    return this.update(ownerId, (state) => {
      const entry = state.pending.find(
        (item) => item.idempotencyKey === idempotencyKey
      );
      if (!entry) throw new Error('sms_queue_item_not_found');
      entry.sessionId = sessionId;
    });
  }

  async markTerminal(
    ownerId: string,
    idempotencyKey: string
  ): Promise<SmsImportQueueState> {
    return this.update(ownerId, (state) => {
      state.pending = state.pending.filter(
        (item) => item.idempotencyKey !== idempotencyKey
      );
    });
  }

  async saveRules(
    ownerId: string,
    rules: SmsRuleSnapshot
  ): Promise<SmsImportQueueState> {
    return this.update(ownerId, (state) => {
      if (rules.snapshot) validateRuleSnapshot(rules.snapshot);
      state.rules = rules;
    });
  }

  setActivation(
    ownerId: string,
    activation: NonNullable<SmsImportQueueState['activation']>
  ): Promise<SmsImportQueueState> {
    return this.update(ownerId, (state) => {
      state.activation = activation;
    });
  }

  dismissLocalReview(ownerId: string, key: string) {
    return this.update(ownerId, (state) => {
      state.diagnostics = state.diagnostics?.filter((item) =>
        item.sourceItemKey !== key || !item.reasonCodes.includes('local_review'));
    });
  }

  retainDiagnostics(
    ownerId: string,
    records: readonly TrackingDiagnostic[]
  ): Promise<SmsImportQueueState> {
    return this.update(ownerId, async (state, transaction, archive) => {
      const saved = new Map(
        (state.diagnostics ?? []).map((item) => [item.sourceItemKey, item])
      );
      for (const item of records) {
        diagnosticSchema.parse(item);
        saved.set(item.sourceItemKey, item);
      }
      const diagnostics = [...saved.values()];
      const overflow = diagnostics.length - diagnosticWindowSize;
      if (overflow > 0) {
        // A replayed record may already live in the archive.
        for (const item of records) {
          await transaction.runAsync(
            `DELETE FROM ${archive} WHERE id = ?`,
            item.sourceItemKey
          );
        }
        // Move evidence out of the hot queue atomically before advancing the native cursor.
        for (const item of diagnostics.slice(0, overflow)) {
          await transaction.runAsync(
            `INSERT INTO ${archive} (id, payload) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload`,
            item.sourceItemKey,
            JSON.stringify(item)
          );
        }
      }
      state.diagnostics = diagnostics.slice(-diagnosticWindowSize);
    });
  }

  async resetFinancialHistory(ownerId: string, cutoff: number): Promise<void> {
    const db = await openDatabase(ownerId);
    const reset = (state: SmsImportQueueState): SmsImportQueueState => ({
      ...state, pending: [], fingerprints: [], diagnostics: [],
      cursor: Math.max(state.cursor ?? 0, cutoff),
      cursorId: (state.cursor ?? 0) > cutoff ? state.cursorId : '0'
    });
    const legacyRaw = await this.storage.getItem(storageKey);
    const legacy = parseLegacyState(legacyRaw, ownerId);
    await runExclusiveDatabaseTransaction(db, async tx => {
      for (const table of ['sms_import_queue','sms_import_queue_v3']) {
        const row = await tx.getFirstAsync<{payload:string}>('SELECT payload FROM '+table+' WHERE id=?','singleton');
        const current = row ? parseState(row.payload,ownerId) : legacy;
        if (!current) continue;
        const archive = table === 'sms_import_queue'
          ? 'sms_diagnostic_archive'
          : 'sms_diagnostic_archive_v3';
        await tx.runAsync(`DELETE FROM ${archive}`);
        await tx.runAsync('INSERT OR REPLACE INTO '+table+'(id,payload) VALUES (?,?)','singleton',JSON.stringify(reset(current)));
      }
    });
    if (legacy && await this.storage.getItem(storageKey) === legacyRaw)
      await this.storage.removeItem(storageKey);
  }

  async clear(ownerId?: string): Promise<void> {
    if (useTrackingAdmission.getState().nativeLease) {
      const admittedOwner = useTrackingAdmission.getState().admittedOwnerId;
      if (!admittedOwner || (ownerId && ownerId !== admittedOwner))
        throw new Error('tracking_queue_owner_unavailable');
      await this.updatePartition(admittedOwner, async (state, transaction, archive) => {
        await transaction.runAsync(`DELETE FROM ${archive}`);
        Object.assign(state, empty(admittedOwner), { diagnostics: [] });
      });
      return;
    }
    const assertCurrent = captureTrackingAdmission(ownerId);
    try {
      const database = await openDatabase(ownerId);
      assertCurrent();
      await runExclusiveDatabaseTransaction(database, async (transaction) => {
        assertCurrent();
        await transaction.runAsync('DELETE FROM sms_import_queue');
        await transaction.runAsync('DELETE FROM sms_diagnostic_archive');
      });
    } finally {
      assertCurrent();
      await this.storage.removeItem(storageKey);
    }
  }

  private async update(
    ownerId: string,
    mutate?: QueueMutation
  ): Promise<SmsImportQueueState> {
    if (useTrackingAdmission.getState().nativeLease)
      return this.updatePartition(ownerId, mutate);
    const assertCurrent = captureTrackingAdmission(ownerId);
    const database = await openDatabase(ownerId);
    let state = empty(ownerId);
    let legacy: string | null = null;
    await runExclusiveDatabaseTransaction(database, async (transaction) => {
      assertCurrent();
      const row = await transaction.getFirstAsync<{ payload: string }>(
        'SELECT payload FROM sms_import_queue WHERE id = ?',
        'singleton'
      );
      legacy = await this.storage.getItem(storageKey);
      const encrypted = row ? parseState(row.payload, ownerId) : null;
      const legacyState = parseLegacyState(legacy, ownerId);
      assertCurrent();
      if (row && !encrypted && legacyState)
        throw new Error('encrypted queue unavailable');
      const stored = mergePreservedQueue(encrypted, legacyState);
      state = stored ?? empty(ownerId);
      if (mutate) await mutate(state, transaction, 'sms_diagnostic_archive');
      if (mutate || (!row && stored) || (stored && legacyState)) {
        state = queueSchema.parse(state);
        state.pending = state.pending.map((entry) => ({
          ...entry,
          submission: minimize(entry.submission)
        }));
        await transaction.runAsync(
          'INSERT INTO sms_import_queue (id, payload) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload',
          'singleton',
          JSON.stringify(state)
        );
      } else if (row && !stored) {
        await transaction.runAsync('DELETE FROM sms_import_queue');
      }
    });
    // Only remove a valid legacy copy after the encrypted transaction commits.
    if (
      legacy !== null &&
      (await this.storage.getItem(storageKey)) === legacy
    ) {
      assertCurrent();
      await this.storage.removeItem(storageKey);
    }
    return state;
  }

  private async updatePartition(
    ownerId: string,
    mutate?: QueueMutation
  ): Promise<SmsImportQueueState> {
    const assertAdmission = captureTrackingAdmission(ownerId);
    const lease = useTrackingAdmission.getState().nativeLease;
    const assertCurrent = () => {
      assertAdmission();
      if (!lease || useTrackingAdmission.getState().nativeLease !== lease)
        throw new Error('tracking_admission_changed');
    };
    const database = await openDatabase(ownerId);
    assertCurrent();
    let result = empty(ownerId);
    await runExclusiveDatabaseTransaction(database, async (transaction) => {
      assertCurrent();
      const row = await transaction.getFirstAsync<{ payload: string }>(
        'SELECT payload FROM sms_import_queue_v3 WHERE id = ?',
        'singleton'
      );
      let state: SmsImportQueueState | null;
      if (row) {
        try {
          state = parseState(row.payload, ownerId);
        } catch {
          throw new Error('tracking_queue_owner_unavailable');
        }
        if (!state) throw new Error('tracking_queue_owner_unavailable');
      } else {
        const retained = await transaction.getFirstAsync<{ payload: string }>(
          'SELECT payload FROM sms_import_queue WHERE id = ?',
          'singleton'
        );
        const legacy = await this.storage.getItem(storageKey);
        // Copy only attributable work. Retained original bytes are never removed or updated.
        state = mergePreservedQueue(
          parseLegacyState(retained?.payload ?? null, ownerId),
          parseLegacyState(legacy, ownerId)
        );
      }
      assertCurrent();
      result = state ?? empty(ownerId);
      if (mutate) await mutate(result, transaction, 'sms_diagnostic_archive_v3');
      result = queueSchema.parse(result);
      result.pending = result.pending.map((entry) => ({
        ...entry,
        submission: minimize(entry.submission)
      }));
      // An empty committed row is also the migration receipt: old work cannot resurrect after clear.
      if (!row || mutate) {
        await transaction.runAsync(
          'INSERT INTO sms_import_queue_v3 (id, payload) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload',
          'singleton',
          JSON.stringify(result)
        );
      }
      assertCurrent();
    });
    assertCurrent();
    return result;
  }
}

export async function clearLegacySmsImportQueue(): Promise<void> {
  assertTrackingAvailable();
  if (useTrackingAdmission.getState().partitioned) return;
  return AsyncStorage.removeItem(storageKey);
}

export async function preserveLegacySmsImportQueue(
  ownerId: string
): Promise<void> {
  assertTrackingAvailable();
  const raw = await AsyncStorage.getItem(storageKey);
  if (raw !== null && parseLegacyState(raw, ownerId))
    await new SmsImportQueue().load(ownerId);
}

function mergePreservedQueue(
  current: SmsImportQueueState | null,
  legacy: SmsImportQueueState | null
): SmsImportQueueState | null {
  if (!current) return legacy;
  if (!legacy) return current;
  const pending = new Map(
    current.pending.map((entry) => [entry.idempotencyKey, entry])
  );
  const known = new Set(current.fingerprints);
  for (const entry of legacy.pending) {
    const existing = pending.get(entry.idempotencyKey);
    if (existing) {
      if (
        JSON.stringify(minimize(existing.submission)) !==
        JSON.stringify(minimize(entry.submission))
      )
        throw new Error('legacy queue conflict');
      continue;
    }
    if (
      entry.submission.events.length > 0 &&
      entry.submission.events.every((event) => known.has(event.sourceItemKey))
    )
      continue;
    pending.set(entry.idempotencyKey, entry);
  }
  return {
    ...current,
    pending: [...pending.values()],
    fingerprints: [
      ...new Set([...current.fingerprints, ...legacy.fingerprints])
    ]
  };
}

const boundedText = z.string().min(1).max(200);
const diagnosticSchema = z
  .object({
    sourceItemKey: boundedText,
    sourceChannel: z.enum(['android_sms', 'android_notification']),
    receivedAt: z.number().int().safe().nonnegative(),
    sourceText: z.string().max(8000),
    reasonCodes: z.array(z.string().max(100)).max(32)
  })
  .strict();
const timestamp = z.string().max(40).datetime({ offset: true });
const eventSchema = z
  .object({
    accountingPolicy: z.literal('default_account_nominal_v1').optional(),
    sourceAmountDecimal: z
      .string()
      .regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,3})?$/)
      .optional(),
    activatedAt: timestamp.optional(),
    sourceItemKey: z.string().min(1).max(160),
    sender: boundedText.optional(),
    body: z.string().min(1).max(2000).optional(),
    amountMinor: z
      .number()
      .int()
      .safe()
      .refine((value) => value !== 0)
      .optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/u)
      .optional(),
    merchant: boundedText.optional(),
    receivedAt: timestamp,
    occurredAt: timestamp.optional(),
    metadata: z
      .record(
        z.string().min(1).max(40),
        z.union([
          z.string().max(200),
          z.number().int().safe(),
          z.boolean(),
          z.null()
        ])
      )
      .refine((value) => Object.keys(value).length <= 12)
      .optional(),
    kind: z.enum(['income', 'expense', 'transfer', 'refund', 'fee']).optional(),
    accountId: z.string().uuid().optional(),
    destinationAccountId: z.string().uuid().optional(),
    categoryId: z.string().uuid().optional(),
    classification: z
      .unknown()
      .transform((value) => validateClassification(value))
      .optional(),
    transport: z
      .object({
        deviceId: boundedText,
        channel: z.enum(['android_sms', 'android_notification']),
        nativeIdDigest: boundedText,
        revisionDigest: boundedText,
        installationGeneration: z.string().uuid().optional(),
        installationVersion: z.number().int().min(1).max(2147483647).optional()
      })
      .strict()
      .refine(
        (transport) =>
          (transport.installationGeneration === undefined) ===
          (transport.installationVersion === undefined)
      )
      .optional(),
    providerReferenceDigest: boundedText.optional(),
    originalProviderReferenceDigest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional()
  })
  .strict()
  .refine(
    (value) =>
      value.body !== undefined ||
      value.amountMinor !== undefined ||
      value.classification !== undefined
  );
const queueSchema = z
  .object({
    version: z.literal(1),
    ownerId: boundedText,
    pending: z
      .array(
        z
          .object({
            idempotencyKey: boundedText,
            sessionId: boundedText.nullable(),
            submission: z
              .object({
                schemaVersion: z.union([
                  z.literal(1),
                  z.literal(2),
                  z.literal(3)
                ]),
                sourceType: z.enum(['sms', 'provider', 'manual']),
                sourceChannel: z
                  .enum([
                    'android_sms',
                    'android_notification',
                    'ios_shortcut',
                    'ios_app_intent',
                    'ios_share_extension',
                    'manual'
                  ])
                  .optional(),
                events: z.array(eventSchema).min(1).max(100)
              })
              .strict()
          })
          .strict()
      )
      .max(100)
      .refine(
        (items) =>
          new Set(items.map((item) => item.idempotencyKey)).size ===
          items.length
      ),
    cursor: z.number().int().safe().nonnegative().nullable(),
    cursorId: z.string().max(80).optional(),
    fingerprints: z.array(boundedText).max(500),
    mode: z.enum(['automatic_clear', 'review_all', 'paused']).nullable(),
    rules: z
      .object({
        installation: trackingInstallationReceiptSchema.optional(),
        accountingPolicy: z.literal('default_account_nominal_v1').optional(),
        sourceAdmissionPolicy: z.literal('financial_content_v1').optional(),
        currencyAccountPolicy: z.literal('source_currency_v1').optional(),
        policyActivatedAt: z.number().int().safe().nonnegative().optional(),
        policySmsActivationId: z
          .string()
          .regex(/^\d{1,19}$/)
          .optional(),
        activation: z
          .object({
            smsActivatedAt: z.number().int().safe().nonnegative(),
            smsActivationId: z.string().regex(/^\d+$/).optional(),
            notificationActivatedAt: z.number().int().safe().nonnegative()
          })
          .strict()
          .optional(),
        keywords: z
          .array(
            z
              .object({
                value: boundedText,
                enabled: z.boolean(),
                id: boundedText.optional(),
                group: z
                  .enum([
                    'expense',
                    'income',
                    'transfer',
                    'withdrawal',
                    'deposit',
                    'refund',
                    'subscription',
                    'installment',
                    'fee',
                    'financial',
                    'failed_transaction',
                    'reversal'
                  ])
                  .optional(),
                language: z.enum(['ar', 'en']).optional(),
                normalizedValue: z.string().optional(),
                origin: z.enum(['default', 'custom']).optional()
              })
              .passthrough()
          )
          .max(1000),
        senders: z
          .array(
            z
              .object({
                normalizedSender: boundedText,
                enabled: z.boolean(),
                trusted: z.boolean()
              })
              .passthrough()
          )
          .max(1000),
        snapshot: z
          .unknown()
          .transform((value) => validateRuleSnapshot(value))
          .optional(),
        bindings: z
          .array(
            z.object({
              provider: boundedText,
              role: z.enum(['card', 'account', 'cash_card', 'cash_account']),
              suffix: boundedText,
              accountId: z.string().uuid()
            })
          )
          .max(1000)
          .optional(),
        rolloutMode: z.enum(['shadow', 'review', 'automatic']).optional(),
        configurationRevision: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
        requiresRefresh: z.boolean().optional()
      })
      .strict(),
    activation: z
      .object({
        smsActivatedAt: z.number().int().safe().nonnegative(),
        smsActivationId: z.string().regex(/^\d+$/).optional(),
        notificationActivatedAt: z.number().int().safe().nonnegative()
      })
      .strict()
      .optional(),
    diagnostics: z.array(diagnosticSchema).max(diagnosticWindowSize).optional()
  })
  .strict();

function parseState(
  raw: string | null,
  ownerId: string
): SmsImportQueueState | null {
  if (!raw || raw.length > 64 * 1024 * 1024) return null;
  try {
    const decoded = JSON.parse(raw) as SmsImportQueueState;
    if (
      decoded?.rules &&
      Object.prototype.hasOwnProperty.call(decoded.rules, 'snapshot')
    ) {
      try {
        validateRuleSnapshot(decoded.rules.snapshot);
      } catch {
        // A cached release can become obsolete when mandatory lifecycle safety
        // wording changes. Keep financial events and checkpoints intact; hold
        // capture until a current server configuration replaces this cache.
        delete decoded.rules.snapshot;
        decoded.rules.requiresRefresh = true;
      }
    }
    const state = queueSchema.parse(decoded);
    return state.ownerId === ownerId ? state : null;
  } catch {
    throw new Error('sms_queue_corrupt');
  }
}
// Unattributed legacy data is never adopted by an owner-scoped partition.
function parseLegacyState(
  raw: string | null,
  ownerId: string
): SmsImportQueueState | null {
  try {
    return parseState(raw, ownerId);
  } catch (error) {
    if (error instanceof Error && error.message === 'sms_queue_corrupt')
      return null;
    throw error;
  }
}

function empty(ownerId: string): SmsImportQueueState {
  return {
    version: 1,
    ownerId,
    pending: [],
    cursor: null,
    fingerprints: [],
    mode: null,
    rules: { keywords: [], senders: [] }
  };
}

function minimize(input: TrackingImportSubmission): TrackingImportSubmission {
  return {
    schemaVersion: input.schemaVersion,
    sourceType: input.sourceType,
    ...(input.sourceChannel ? { sourceChannel: input.sourceChannel } : {}),
    events: input.events.map(minimizeEvent)
  };
}

function minimizeEvent(event: TrackingImportEvent): TrackingImportEvent {
  return {
    ...(event.accountingPolicy
      ? { accountingPolicy: event.accountingPolicy }
      : {}),
    ...(event.sourceAmountDecimal
      ? { sourceAmountDecimal: event.sourceAmountDecimal }
      : {}),
    ...(event.activatedAt ? { activatedAt: event.activatedAt } : {}),
    sourceItemKey: event.sourceItemKey,
    ...(event.sender ? { sender: event.sender } : {}),
    ...(event.amountMinor === undefined
      ? event.body
        ? { body: event.body }
        : {}
      : { amountMinor: event.amountMinor }),
    ...(event.currency ? { currency: event.currency } : {}),
    ...(event.merchant ? { merchant: event.merchant } : {}),
    receivedAt: event.receivedAt,
    ...(event.occurredAt ? { occurredAt: event.occurredAt } : {}),
    ...(event.metadata ? { metadata: event.metadata } : {}),
    ...(event.kind ? { kind: event.kind } : {}),
    ...(event.accountId ? { accountId: event.accountId } : {}),
    ...(event.destinationAccountId
      ? { destinationAccountId: event.destinationAccountId }
      : {}),
    ...(event.categoryId ? { categoryId: event.categoryId } : {}),
    ...(event.classification ? { classification: event.classification } : {}),
    ...(event.transport ? { transport: event.transport } : {}),
    ...(event.providerReferenceDigest
      ? { providerReferenceDigest: event.providerReferenceDigest }
      : {}),
    ...(event.originalProviderReferenceDigest
      ? {
          originalProviderReferenceDigest: event.originalProviderReferenceDigest
        }
      : {})
  };
}
