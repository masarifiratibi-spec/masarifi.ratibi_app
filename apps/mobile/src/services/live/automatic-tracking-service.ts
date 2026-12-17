import { captureTrackingAdmission } from '@/state/tracking-admission';
import { captureWriteGeneration, financialMutation, generationHeaders } from '@/services/financial-generation-gate';
import { assertBenchmarkRead } from '@/config/client-runtime';
import { AppState, Platform } from 'react-native';
import { useAppShellStore } from '@/state/app-shell';
import {
  usePreferenceStore,
  effectiveReturnRemindersEnabled
} from '@/state/preferences';
import { isMobileAutomationEnabled } from '@/config/mobile-automation';
import {
  getDeviceRegistration,
  phoneNotificationService
} from '../platform/phone-notification-service';
import { trackingSourcePreferences } from '../tracking-source-preferences';
import {
  randomUUID,
  digestStringAsync,
  CryptoDigestAlgorithm
} from 'expo-crypto';

import type {
  AutomaticFeedback,
  DuplicateCandidate,
  KeywordRuleSummary,
  ReviewItem,
  SenderRule,
  TrackingHistoryEntry,
  TrackingImportSession,
  TrackingReasonCode,
  TrackingStatusSnapshot
} from '@/domain/automatic-tracking';
import { isSourceCurrencyReviewReason, trackingReasonCodes } from '@/domain/automatic-tracking';
import type { KeywordRule } from '@/domain/app-shell';
import {
  TrackingError,
  automaticTrackingServiceCapability,
  type AutomaticTrackingService,
  type DuplicateResolution,
  type ReviewQuery,
  type RuleQuery,
  type SenderQuery,
  type SenderRuleInput,
  type TrackingHistoryQuery,
  type TrackingMutationResult
} from '@/services/contracts/automatic-tracking-service';
import type { CapabilityProviderHandle } from '@/services/contracts/capability-contract';
import {
  captureLiveClerkIdentity,
  captureLiveReadClerkIdentity
} from './auth-service';
import { getTrackingDeviceId } from '../tracking-device';
import { trackingInstallationReceiptSchema } from '@/storage/tracking-installation-contract';
import { assertReadActive, withReadContext } from './read-context';
import {
  canonicalJson,
  validateRuleSnapshot
} from '@masarifi/transaction-parser';
import {
  requestTrackingToken,
  type TokenProvider
} from './tracking-token-provider';

export { configureAutomaticTrackingTokenProvider } from './tracking-token-provider';

type Json = Record<string, unknown>;

function record(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TrackingError('unknown');
  return value as Json;
}

function text(value: unknown): string {
  if (typeof value !== 'string' || !value) throw new TrackingError('unknown');
  return value;
}

function integer(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0)
    throw new TrackingError('unknown');
  return Number(value);
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new TrackingError('unknown');
  return value;
}

function nullableText(value: unknown): string | null {
  return value === null ? null : text(value);
}

function probabilityBasisPoints(value: unknown): number {
  const parsed =
    typeof value === 'number' ||
    (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value))
      ? Number(value)
      : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1)
    throw new TrackingError('unknown');
  return Math.round(parsed * 10_000);
}

function strings(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0)
    throw new TrackingError('unknown');
  return value.map(text);
}

function member<T extends string>(value: unknown, values: readonly T[]): T {
  if (typeof value !== 'string' || !values.includes(value as T))
    throw new TrackingError('unknown');
  return value as T;
}

function epoch(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function requiredEpoch(value: unknown): number {
  const parsed = epoch(value);
  if (parsed === null) throw new TrackingError('unknown');
  return parsed;
}

function nullableEpoch(value: unknown): number | null {
  if (value === null) return null;
  return requiredEpoch(value);
}

function reasons(value: unknown): TrackingReasonCode[] {
  const allowed = new Set<TrackingReasonCode>(trackingReasonCodes);
  const aliases: Record<string, TrackingReasonCode> = {
    duplicate_candidate: 'duplicate',
    review_required: 'review_all'
  };
  const mapped = Array.isArray(value)
    ? value.map((item) => {
        const mapped = typeof item === 'string' ? (aliases[item] ?? item) : '';
        if (!allowed.has(mapped as TrackingReasonCode))
          throw new TrackingError('unknown');
        return mapped as TrackingReasonCode;
      })
    : [];
  if (!Array.isArray(value) || mapped.length !== value.length)
    throw new TrackingError('unknown');
  return mapped;
}

function trackingPage(value: unknown): {
  items: Json[];
  nextCursor: string | null;
} {
  const response = record(value);
  if (
    Object.keys(response).some(
      (key) => !['items', 'nextCursor'].includes(key)
    ) ||
    !Array.isArray(response.items) ||
    (response.nextCursor !== null && typeof response.nextCursor !== 'string')
  )
    throw new TrackingError('unknown');
  return {
    items: response.items.map(record),
    nextCursor: response.nextCursor
  };
}

function listPath(
  path: string,
  values: Record<string, string | number | null | undefined>
): string {
  const query = Object.entries(values)
    .filter(
      (entry): entry is [string, string | number] =>
        entry[1] !== null && entry[1] !== undefined
    )
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`
    )
    .join('&');
  return query ? `${path}?${query}` : path;
}

function resource(value: unknown): Json {
  const response = record(value);
  return 'resource' in response ? record(response.resource) : response;
}

export function createLiveAutomaticTrackingService({
  baseUrl = process.env.EXPO_PUBLIC_API_URL ?? '',
  token = requestTrackingToken,
  request = fetch
}: {
  baseUrl?: string;
  token?: TokenProvider;
  request?: typeof fetch;
} = {}): CapabilityProviderHandle<AutomaticTrackingService> {
  const keywordVersions = new Map<string, number>();
  const senderVersions = new Map<string, number>();
  const send = async (
    method: string,
    path: string,
    body?: unknown,
    {
      idempotencyKey,
      expectedOwnerId,
      assertIntent,
      assertBeforeDispatch,
      signal,
      preparedIdentity
    }: {
      idempotencyKey?: string;
      expectedOwnerId?: string;
      assertIntent?: () => void | Promise<void>;
      assertBeforeDispatch?: () => void | Promise<void>;
      signal?: AbortSignal;
      preparedIdentity?: Awaited<ReturnType<typeof captureLiveClerkIdentity>>;
    } = {}
  ): Promise<unknown> => {
    const assertTrackingCurrent = captureTrackingAdmission(expectedOwnerId);
    assertBenchmarkRead(method);
    const binding = financialMutation(path,method) ? await captureWriteGeneration() : undefined;
    await assertIntent?.();
    const identity =
      preparedIdentity ??
      (expectedOwnerId === undefined
        ? null
        : await (method === 'GET'
            ? captureLiveReadClerkIdentity()
            : captureLiveClerkIdentity()));
    if (identity && identity.userId !== expectedOwnerId)
      throw new TrackingError('permission_required');
    const accessToken = identity
      ? identity.token
      : await token(method === 'GET');
    await identity?.assertCurrent();
    await assertIntent?.();
    assertReadActive(signal);
    assertTrackingCurrent();
    if (assertBeforeDispatch) {
      await identity?.assertCurrent();
      await assertIntent?.();
      assertTrackingCurrent();
      await assertBeforeDispatch();
    }
    const response = await request(`${baseUrl.replace(/\/$/, '')}${path}`, {
      method,
      ...(signal ? { signal } : {}),
      headers: {
        ...generationHeaders(binding),
        Authorization: `Bearer ${accessToken}`,
        ...(method === 'GET'
          ? {}
          : { 'Idempotency-Key': idempotencyKey ?? randomUUID() }),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    assertTrackingCurrent();
    assertReadActive(signal);
    const value: unknown =
      response.status === 204 ? null : await response.json();
    await identity?.assertCurrent();
    await assertIntent?.();
    assertReadActive(signal);
    if (!response.ok) {
      if (response.status === 401 || response.status === 403)
        throw new TrackingError('permission_required');
      if (response.status === 404 || response.status === 410)
        throw new TrackingError('not_found');
      const error = record(value);
      const code = text(error.code || record(error.error ?? {}).code);
      // Log bounded protocol metadata only, never request bodies, owner IDs or responses.
      console.warn(
        'tracking_http_failed',
        method,
        path.startsWith('/api/v1/imports') ? 'imports' : 'tracking',
        response.status,
        /^[A-Z_]{1,80}$/.test(code) ? code : 'UNKNOWN'
      );
      throw new TrackingError(
        code === 'TRACKING_ACCOUNT_BLOCKED'
          ? 'account_blocked'
          : response.status === 409
            ? 'conflict'
            : response.status === 404
              ? 'not_found'
              : code === 'REVIEW_REQUIRED'
                ? 'review_required'
                : 'unknown'
      );
    }
    return value;
  };
  const captureCommandOwner = () => {
    const userId = useAppShellStore.getState().session?.userId ?? undefined;
    return {
      userId,
      assertCurrent: () => {
        if (
          (useAppShellStore.getState().session?.userId ?? undefined) !== userId
        )
          throw new TrackingError('permission_required');
      }
    };
  };
  const sendCommand = (
    owner: ReturnType<typeof captureCommandOwner>,
    method: string,
    path: string,
    body?: unknown
  ) => {
    owner.assertCurrent();
    return send(method, path, body, {
      expectedOwnerId: owner.userId,
      assertIntent: owner.assertCurrent
    });
  };
  const get = (path: string) => send('GET', path);
  const allPages = async (path: string): Promise<Json[]> => {
    const items: Json[] = [];
    const cursors = new Set<string>();
    let cursor: string | null = null;
    do {
      const response = trackingPage(
        await get(listPath(path, { limit: 100, cursor }))
      );
      items.push(...response.items);
      cursor = response.nextCursor;
      if (cursor && cursors.has(cursor)) throw new TrackingError('unknown');
      if (cursor) cursors.add(cursor);
    } while (cursor);
    return items;
  };
  const review = (value: Json): ReviewItem => ({
    id: text(value.id),
    detectedEventId: text(value.importItemId ?? value.itemId),
    status: {
      pending: 'pending',
      rejected: 'ignored',
      accepted: 'resolved',
      edited: 'resolved'
    }[
      member(value.status, ['pending', 'rejected', 'accepted', 'edited'])
    ] as ReviewItem['status'],
    reasonCodes: reasons([value.reason]),
    missingFields: isSourceCurrencyReviewReason(value.reason)
      ? value.reason === 'source_currency_required'
        ? ['currencyCode', 'accountId']
        : ['accountId']
      : [],
    ...(value.postingStatus === 'queued' ? { postingStatus: 'queued' as const } : {}),
    proposedValues: record(value.proposedValues),
    selectedDuplicateResolution: null,
    selectedObligationId: null,
    resolutionErrorCode: null,
    createdAt: requiredEpoch(value.createdAt),
    resolvedAt: nullableEpoch(value.reviewedAt),
    updatedAt: requiredEpoch(value.updatedAt)
  });
  const duplicate = (value: Json): DuplicateCandidate => ({
    id: text(value.id),
    detectedEventId: text(value.leftItemId),
    existingTransactionId: text(value.rightTransactionId),
    probabilityBasisPoints: probabilityBasisPoints(value.score),
    reasonCodes: strings(value.reasons),
    resolution:
      value.resolution === null
        ? null
        : member<DuplicateResolution>(value.resolution, [
            'keep_existing',
            'keep_new',
            'keep_both',
            'merge_details'
          ]),
    status: {
      proposed: 'pending',
      duplicate: 'resolved',
      not_duplicate: 'resolved'
    }[
      member(value.status, ['proposed', 'duplicate', 'not_duplicate'])
    ] as DuplicateCandidate['status'],
    resolvedAt: nullableEpoch(value.decidedAt)
  });
  const importSession = (value: Json): TrackingImportSession => ({
    id: text(value.id),
    status: member(value.status, [
      'received',
      'processing',
      'review',
      'complete',
      'failed',
      'cancelled'
    ]),
    itemCount: integer(value.itemCount),
    acceptedCount: integer(value.acceptedCount),
    rejectedCount: integer(value.rejectedCount),
    completedAt: nullableEpoch(value.completedAt),
    updatedAt: requiredEpoch(value.updatedAt)
  });
  const status = (): Promise<TrackingStatusSnapshot> =>
    withReadContext(undefined, async (signal) => {
      const value = record(
        await send('GET', '/api/v1/tracking/status', undefined, { signal })
      );
      const available = boolean(value.available);
      return {
        platform:
          Platform.OS === 'android'
            ? 'android'
            : Platform.OS === 'ios'
              ? 'ios'
              : 'conservative',
        mode: member(value.mode, ['automatic_clear', 'review_all', 'paused']),
        permissionStatus: null,
        serviceState: available ? 'healthy' : 'unavailable',
        lastDetectedAt: nullableEpoch(value.lastDetectedAt),
        lastSuccessfulTransactionId: nullableText(
          value.lastSuccessfulTransactionId
        ),
        detectedThisMonth: integer(value.detectedThisMonth),
        reviewCount: integer(value.reviewCount),
        activeKeywordCount: integer(value.activeKeywordCount),
        activeSenderCount: integer(value.activeSenderCount),
        lastUpdatedAt: requiredEpoch(value.lastUpdatedAt)
      };
    });
  const submitImport = async (
    input: Parameters<AutomaticTrackingService['submitImport']>[0],
    idempotencyKey: string,
    expectedOwnerId?: string,
    preparedIdentity?: Awaited<ReturnType<typeof captureLiveClerkIdentity>>,
    guards?: {
      assertIntent?: () => Promise<void>;
      assertBeforeDispatch?: () => Promise<void>;
    }
  ) =>
    importSession(
      resource(
        await send('POST', '/api/v1/imports', input, {
          idempotencyKey,
          expectedOwnerId,
          preparedIdentity,
          ...guards
        })
      )
    );
  const readRuleConfiguration = async (scope?: {
    ownerId: string;
    identity?: Awaited<ReturnType<typeof captureLiveClerkIdentity>>;
    assertCurrent(): Promise<void>;
  }): Promise<import('@/storage/sms-import-queue').SmsRuleSnapshot> => {
    await scope?.assertCurrent();
    const deviceId = await getTrackingDeviceId();
    let value: unknown;
    if (Platform.OS === 'android' && isMobileAutomationEnabled(baseUrl)) {
      const identity = scope?.identity ?? (await captureLiveClerkIdentity());
      const deviceRegistration = await getDeviceRegistration();
      if (!deviceRegistration) throw new TrackingError('permission_required');
      const sources = await trackingSourcePreferences.load();
      const preferences = usePreferenceStore.getState();
      const permission = await phoneNotificationService.getPermission();
      await identity.assertCurrent();
      value = await send(
        'POST',
        '/api/v1/tracking/device/rule-snapshot',
        {
          deviceId,
          deviceRegistration,
          smsActivationId: sources.smsActivationId ?? '0',
          remindersEnabled:
            effectiveReturnRemindersEnabled(identity.userId, preferences) &&
            permission === 'granted',
          foreground: AppState.currentState === 'active',
          reminderLocale: preferences.locale,
          reminderTimeZone: preferences.timeZone
        },
        {
          expectedOwnerId: scope?.ownerId ?? identity.userId,
          preparedIdentity: identity,
          assertIntent: scope?.assertCurrent
        }
      );
    } else {
      value = await get(
        listPath('/api/v1/tracking/rule-snapshot', { deviceId })
      );
    }
    const configuration = record(value);
    const { configurationHash, ...content } = configuration;
    if (
      typeof configurationHash !== 'string' ||
      (await digestStringAsync(
        CryptoDigestAlgorithm.SHA256,
        canonicalJson(content)
      )) !== configurationHash
    )
      throw new TrackingError('unknown');
    const snapshot = validateRuleSnapshot(configuration.snapshot);
    const installation =
      configuration.installation === undefined
        ? undefined
        : trackingInstallationReceiptSchema.parse(configuration.installation);
    if (installation && installation.deviceId !== deviceId)
      throw new TrackingError('unknown');
    if (
      configuration.currencyAccountPolicy !== undefined &&
      (configuration.currencyAccountPolicy !== 'source_currency_v1' ||
        configuration.sourceAdmissionPolicy !== 'financial_content_v1')
    )
      throw new TrackingError('unknown');
    if (
      configuration.policySmsActivationId !== undefined &&
      (configuration.sourceAdmissionPolicy !== 'financial_content_v1' ||
        typeof configuration.policySmsActivationId !== 'string' ||
        !/^\d{1,19}$/.test(configuration.policySmsActivationId))
    )
      throw new TrackingError('unknown');
    if (
      configuration.sourceAdmissionPolicy !== undefined &&
      (configuration.sourceAdmissionPolicy !== 'financial_content_v1' ||
        !Number.isSafeInteger(configuration.policyActivatedAt) ||
        Number(configuration.policyActivatedAt) <= 0)
    )
      throw new TrackingError('unknown');
    if (
      configuration.sourceAdmissionPolicy === undefined &&
      configuration.policyActivatedAt !== undefined
    )
      throw new TrackingError('unknown');
    const configurationRevision = configuration.configurationRevision;
    if (
      configurationRevision !== undefined &&
      (typeof configurationRevision !== 'string' ||
        !/^[a-f0-9]{64}$/.test(configurationRevision))
    )
      throw new TrackingError('unknown');

    // Rules and overrides are retrieved together below; the legacy list remains the public UI contract.
    const bundledKeywords = Array.isArray(configuration.keywords)
      ? configuration.keywords.map(record)
      : [];
    const bundledSenders = Array.isArray(configuration.senders)
      ? configuration.senders.map(record)
      : [];
    await scope?.assertCurrent();
    return {
      snapshot,
      ...(installation
        ? {
            installation,
            activation: {
              smsActivatedAt: installation.sources.smsActivatedAt
                ? Date.parse(installation.sources.smsActivatedAt)
                : 0,
              smsActivationId: installation.sources.smsActivationId ?? '0',
              notificationActivatedAt: installation.sources
                .notificationActivatedAt
                ? Date.parse(installation.sources.notificationActivatedAt)
                : 0
            }
          }
        : {}),
      ...(configuration.currencyAccountPolicy === 'source_currency_v1'
        ? { currencyAccountPolicy: 'source_currency_v1' as const }
        : {}),
      ...(configuration.sourceAdmissionPolicy === 'financial_content_v1'
        ? {
            sourceAdmissionPolicy: 'financial_content_v1' as const,
            policyActivatedAt: Number(configuration.policyActivatedAt),
            ...(typeof configuration.policySmsActivationId === 'string'
              ? { policySmsActivationId: configuration.policySmsActivationId }
              : {})
          }
        : {}),
      ...(configuration.accountingPolicy === undefined
        ? {}
        : {
            accountingPolicy: member(configuration.accountingPolicy, [
              'default_account_nominal_v1'
            ] as const)
          }),
      ...(typeof configurationRevision === 'string'
        ? { configurationRevision }
        : {}),
      rolloutMode: member(configuration.rolloutMode, [
        'shadow',
        'review',
        'automatic'
      ] as const),
      keywords: bundledKeywords.map((rule) => ({
        origin: rule.origin === 'default' ? 'default' : 'custom',
        id: text(rule.id),
        value: text(rule.keyword),
        enabled: boolean(rule.enabled),
        group: member(rule.group_key ?? rule.groupKey, [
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
        ] as const),
        language: member(rule.language_code ?? rule.languageCode, [
          'ar',
          'en'
        ] as const)
      })),
      senders: bundledSenders.map((rule) => ({
        normalizedSender: text(rule.sender_pattern ?? rule.senderPattern),
        enabled: boolean(rule.enabled),
        trusted: boolean(rule.trusted)
      })),
      bindings: Array.isArray(configuration.bindings)
        ? configuration.bindings.map((value) => {
            const row = record(value);
            return {
              provider: text(row.provider),
              role: member(row.role, [
                'card',
                'account',
                'cash_card',
                'cash_account'
              ]),
              suffix: text(row.suffix),
              accountId: text(row.accountId)
            };
          })
        : []
    };
  };
  return {
    metadata: {
      id: 'phase08-tracking-http',
      capability: automaticTrackingServiceCapability.capability,
      majorVersion: automaticTrackingServiceCapability.majorVersion,
      kind: 'live',
      availability: 'available'
    },
    async reconcileReportedBalance(expectedOwnerId, observation) {
      const response = await send('POST', '/api/v1/tracking/reported-balance', observation, { expectedOwnerId });
      return Boolean(response && typeof response === 'object' && 'adjusted' in response && response.adjusted === true);
    },
    async prepareImportSubmission(expectedOwnerId, assertCaptureIntent) {
      const assertAdmission = captureTrackingAdmission(expectedOwnerId);
      const capturedAt = Date.now();
      const identity = await captureLiveClerkIdentity();
      await identity.assertCurrent();
      assertAdmission();
      if (identity.userId !== expectedOwnerId)
        throw new TrackingError('permission_required');
      const assertPrepared = async () => {
        assertAdmission();
        await identity.assertCurrent();
        assertAdmission();
      };
      const currentPreparedIdentity = async () => {
        await assertPrepared();
        const age = Date.now() - capturedAt;
        return age >= 0 && age < 15_000 ? identity : undefined;
      };
      const submit: AutomaticTrackingService['submitImport'] = async (
        input,
        idempotencyKey,
        ownerId
      ) => {
        if (ownerId !== expectedOwnerId)
          throw new TrackingError('permission_required');
        return submitImport(
          input,
          idempotencyKey,
          expectedOwnerId,
          await currentPreparedIdentity(),
          { assertIntent: assertPrepared, assertBeforeDispatch: assertCaptureIntent }
        );
      };
      // One admitted pass shares its fresh actor, never a global credential cache.
      return Object.assign(submit, {
        getRuleConfiguration: async () =>
          readRuleConfiguration({
            ownerId: expectedOwnerId,
            identity: await currentPreparedIdentity(),
            assertCurrent: assertPrepared
          })
      });
    },
    submitImport,
    getImportSession: async (id, expectedOwnerId, signal) =>
      importSession(
        record(
          await send(
            'GET',
            `/api/v1/imports/${encodeURIComponent(id)}`,
            undefined,
            { expectedOwnerId, signal }
          )
        )
      ),
    async smsHistoryProgress(ownerId, runId) {
      const page = record(await send('GET', `/api/v1/tracking/sms-history/${encodeURIComponent(runId)}`, undefined,
        { expectedOwnerId: ownerId }));
      return { posted: integer(page.posted), processed: integer(page.processed), review: integer(page.review) };
    },
    async undoSmsHistory(ownerId, runId) {
      const owner = captureCommandOwner();
      if (owner.userId !== ownerId) throw new TrackingError('permission_required');
      for (;;) {
        const page = record(await sendCommand(owner, 'POST',
          `/api/v1/tracking/sms-history/${encodeURIComponent(runId)}/undo`, {}));
        if (typeof page.complete !== 'boolean' || !Number.isSafeInteger(page.removed))
          throw new TrackingError('unknown');
        if (page.complete) return Number(page.removed);
      }
    },
    async listImportItemIds(sessionId) {
      return (
        await allPages(`/api/v1/imports/${encodeURIComponent(sessionId)}/items`)
      ).map((item) => text(item.id));
    },
    async listImportOutcomes(sessionId) {
      return (
        await allPages(`/api/v1/imports/${encodeURIComponent(sessionId)}/items`)
      ).map((item) => ({
        itemId: text(item.id),
        status: text(item.status),
        transactionId:
          typeof item.transactionId === 'string' ? item.transactionId : null,
        notificationId:
          typeof item.notificationId === 'string' ? item.notificationId : null
      }));
    },
    getRuleConfiguration: () => readRuleConfiguration(),
    async listDuplicates() {
      return (await allPages('/api/v1/duplicates')).map(duplicate);
    },
    getStatus: status,
    refreshStatus: status,
    async setMode(mode) {
      assertBenchmarkRead('PUT');
      const owner = captureCommandOwner();
      const current = resource(await get('/api/v1/tracking/preferences'));
      await sendCommand(owner, 'PUT', '/api/v1/tracking/preferences', {
        enabled: mode !== 'paused',
        reviewRequired: mode !== 'automatic_clear',
        sourceRetentionDays: integer(current.sourceRetentionDays),
        historyRetentionDays: integer(current.historyRetentionDays),
        expectedVersion: integer(current.version)
      });
      const result = await status();
      owner.assertCurrent();
      return result;
    },
    clearHistory: async () => {
      const owner = captureCommandOwner();
      const entries = await allPages('/api/v1/tracking/history');
      const cleared = entries.filter(
        (entry) =>
          entry.transactionId === null &&
          !['accepted', 'duplicate'].includes(text(entry.outcome))
      ).length;
      await sendCommand(owner, 'DELETE', '/api/v1/tracking/history');
      return { value: cleared, affectedScopes: ['tracking.history'] };
    },
    purgeExpiredSourceText: () => Promise.resolve(0),
    async processMockEvent() {
      throw new TrackingError('permission_required');
    },
    async listHistory(query?: TrackingHistoryQuery) {
      const response = trackingPage(
        await get(
          listPath('/api/v1/tracking/history', {
            limit: query?.pageSize ?? 50,
            cursor: query?.cursor
          })
        )
      );
      const items = response.items.map((value): TrackingHistoryEntry => ({
        id: text(value.id),
        detectedEventId: text(value.sourceRef),
        action: {
          received: 'detected',
          parsed: 'detected',
          reviewed: 'sent_to_review',
          accepted: 'auto_added',
          rejected: 'rejected',
          duplicate: 'linked',
          failed: 'rejected',
          purged: 'source_purged',
          feedback: 'reported_wrong'
        }[
          member(value.outcome, [
            'received',
            'parsed',
            'reviewed',
            'accepted',
            'rejected',
            'duplicate',
            'failed',
            'purged',
            'feedback'
          ])
        ] as TrackingHistoryEntry['action'],
        reasonCodes: reasons(value.reasonCodes),
        occurredAt: requiredEpoch(value.occurredAt)
      }));
      return { items, nextCursor: response.nextCursor, total: items.length };
    },
    async getDetectedEvent(id) {
      const item = (await allPages('/api/v1/tracking/history')).find(
        (value) => value.sourceRef === id || value.id === id
      );
      if (!item) throw new TrackingError('not_found');
      const outcome = member(item.outcome, [
        'received',
        'parsed',
        'reviewed',
        'accepted',
        'rejected',
        'duplicate',
        'failed',
        'purged',
        'feedback'
      ]);
      return {
        id,
        sourceFingerprint: text(item.sourceRef),
        sourceKind: member(item.sourceType, [
          'android_sms',
          'android_notification',
          'ios_shortcut',
          'ios_app_intent',
          'ios_share_extension',
          'manual'
        ]),
        eventType: member(item.eventType, [
          'purchase',
          'withdrawal',
          'deposit',
          'salary',
          'incoming_transfer',
          'outgoing_transfer',
          'refund',
          'reversal',
          'fee',
          'subscription',
          'installment',
          'failed',
          'pending'
        ]),
        decisionStatus: (
          {
            received: 'received',
            parsed: 'analyzing',
            reviewed: 'review_required',
            accepted: 'auto_added',
            rejected: 'rejected',
            duplicate: 'resolved',
            failed: 'failed',
            purged: 'ignored',
            feedback: 'rejected'
          } as const
        )[outcome],
        confidenceBasisPoints: integer(item.confidenceBasisPoints),
        amountMinor:
          item.amountMinor === null ? null : integer(item.amountMinor),
        currencyCode: nullableText(item.currencyCode),
        merchant: nullableText(item.merchant),
        categoryId: nullableText(item.categoryId),
        accountHint: null,
        accountId: nullableText(item.accountId),
        paymentMethod: nullableText(item.paymentMethod),
        occurredAt: nullableEpoch(item.occurredAt),
        sourceText: null,
        sourceTextExpiresAt: null,
        reasonCodes: reasons(item.reasonCodes),
        priorEventId: null,
        transactionId:
          typeof item.transactionId === 'string' ? item.transactionId : null,
        obligationMatchId: null,
        createdAt: requiredEpoch(item.createdAt),
        updatedAt: requiredEpoch(item.updatedAt)
      };
    },
    async listReviewItems(query?: ReviewQuery) {
      if (query?.status === 'resolving' || query?.status === 'failed')
        return { items: [], nextCursor: null, total: 0 };
      const status =
        query?.status === 'ignored'
          ? 'rejected'
          : query?.status === 'resolved'
            ? 'accepted'
            : (query?.status ?? 'pending');
      const response = trackingPage(
        await get(
          listPath('/api/v1/reviews', {
            limit: query?.pageSize ?? 50,
            cursor: query?.cursor,
            status
          })
        )
      );
      const items = response.items.map(review);
      return { items, nextCursor: response.nextCursor, total: items.length };
    },
    getReviewItem: async (id) =>
      review(record(await get(`/api/v1/reviews/${encodeURIComponent(id)}`))),
    async resolveReview(id, input) {
      const currentValue = record(
        await get(`/api/v1/reviews/${encodeURIComponent(id)}`)
      );
      const accepts = input.action === 'confirm';
      let edit = input.values;
      if (accepts && isSourceCurrencyReviewReason(currentValue.reason)) {
        const { accountId, currency } = edit ?? {};
        const sourceCurrency = record(currentValue.proposedValues).currency;
        if (
          typeof accountId !== 'string' || !accountId ||
          typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
          (typeof sourceCurrency === 'string' && currency !== sourceCurrency)
        ) throw new TrackingError('invalid_input');
        edit = { accountId, currency };
      }
      const value = record(
        await send(
          'POST',
          `/api/v1/reviews/${encodeURIComponent(id)}/decision`,
          {
            decision: !accepts
              ? 'reject'
              : edit
                ? 'edit_accept'
                : 'accept',
            expectedVersion: integer(currentValue.version),
            ...(accepts && edit ? { edit } : {})
          }
        )
      );
      return {
        value: review({ ...resource(value), ...(value.postingStatus === 'queued' ? { postingStatus: value.postingStatus } : {}) }),
        affectedScopes: accepts
          ? ['tracking.reviews', 'transactions']
          : ['tracking.reviews', 'tracking.history']
      };
    },
    getDuplicate: async (id) =>
      duplicate(
        record(await get(`/api/v1/duplicates/${encodeURIComponent(id)}`))
      ),
    async resolveDuplicate(id, resolution) {
      const current = record(
        await get(`/api/v1/duplicates/${encodeURIComponent(id)}`)
      );
      const value = record(
        await send(
          'POST',
          `/api/v1/duplicates/${encodeURIComponent(id)}/decision`,
          { resolution, expectedVersion: integer(current.version) }
        )
      );
      return {
        value: duplicate(resource(value)),
        affectedScopes: ['tracking.duplicates', 'transactions']
      };
    },
    async listKeywordRules(_query?: RuleQuery) {
      return (await allPages('/api/v1/tracking/keyword-rules')).map(
        (value): KeywordRuleSummary => {
          const id = text(value.id);
          keywordVersions.set(id, integer(value.version));
          return {
            id,
            group: member(value.groupKey, [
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
            ]),
            language: member(value.languageCode, ['ar', 'en']),
            value: text(value.keyword),
            normalizedValue: text(value.keyword)
              .normalize('NFKC')
              .toLocaleLowerCase('en'),
            origin: member(value.origin, ['default', 'custom']),
            enabled: value.enabled === true,
            recentUseCount: integer(value.recentUseCount),
            lastUsedAt: nullableEpoch(value.lastUsedAt)
          };
        }
      );
    },
    async saveKeywordRules(rules, previousRules) {
      const owner = captureCommandOwner();
      const persistedRules = await this.listKeywordRules();
      const persistedById = new Map(
        persistedRules.map((rule) => [rule.id, rule])
      );
      const nextIds = new Set(rules.map((rule) => rule.id));
      const previousById = new Map(
        previousRules.map((rule) => [rule.id, rule])
      );
      const sameValues = (left: KeywordRule, right: KeywordRule) =>
        left.value === right.value &&
        left.group === right.group &&
        left.language === right.language &&
        left.enabled === right.enabled;
      const removedRules = previousRules.filter(
        (rule) => !nextIds.has(rule.id)
      );
      const changedRules = rules.filter((rule) => {
        const previous = previousById.get(rule.id);
        return !previous || !sameValues(previous, rule);
      });
      // A stale editor can only mutate rows it actually displayed, unchanged remotely.
      for (const rule of [...removedRules, ...changedRules]) {
        const previous = previousById.get(rule.id);
        const persisted = persistedById.get(rule.id);
        if (
          previous ? !persisted || !sameValues(previous, persisted) : persisted
        )
          throw new TrackingError('conflict');
      }
      await Promise.all([
        ...removedRules.map((rule) =>
          sendCommand(
            owner,
            'DELETE',
            `/api/v1/tracking/keyword-rules/${encodeURIComponent(rule.id)}?expectedVersion=${String(keywordVersions.get(rule.id))}`
          )
        ),
        ...changedRules.map((rule) => {
          const persisted = persistedById.get(rule.id);
          return sendCommand(
            owner,
            persisted ? 'PATCH' : 'POST',
            persisted
              ? `/api/v1/tracking/keyword-rules/${encodeURIComponent(rule.id)}`
              : '/api/v1/tracking/keyword-rules',
            {
              value: rule.value,
              group: rule.group,
              language: rule.language,
              enabled: rule.enabled,
              ...(persisted
                ? { expectedVersion: keywordVersions.get(rule.id) }
                : {})
            }
          );
        })
      ]);
      const value = await this.listKeywordRules();
      owner.assertCurrent();
      return {
        value,
        affectedScopes: ['tracking.keywords']
      };
    },
    async restoreDefaultKeywords() {
      const owner = captureCommandOwner();
      await sendCommand(
        owner,
        'POST',
        '/api/v1/tracking/keyword-rules/restore-defaults'
      );
      const value = await this.listKeywordRules();
      owner.assertCurrent();
      return {
        value,
        affectedScopes: ['tracking.keywords']
      };
    },
    async listSenderRules(_query?: SenderQuery) {
      return (await allPages('/api/v1/tracking/sender-rules')).map(
        (value): SenderRule => {
          const id = text(value.id);
          senderVersions.set(id, integer(value.version));
          return {
            id,
            normalizedSender: text(value.senderPattern),
            displayLabel: text(value.displayLabel),
            institutionKey:
              typeof value.institutionId === 'string'
                ? value.institutionId
                : null,
            origin: 'custom',
            enabled: value.enabled === true,
            trusted: value.trusted === true,
            recentUseCount: integer(value.recentUseCount),
            lastUsedAt: nullableEpoch(value.lastUsedAt),
            createdAt: requiredEpoch(value.createdAt),
            updatedAt: requiredEpoch(value.updatedAt)
          };
        }
      );
    },
    async saveSenderRule(input: SenderRuleInput) {
      const owner = captureCommandOwner();
      await this.listSenderRules();
      const value = resource(
        await sendCommand(
          owner,
          input.id ? 'PATCH' : 'POST',
          input.id
            ? `/api/v1/tracking/sender-rules/${encodeURIComponent(input.id)}`
            : '/api/v1/tracking/sender-rules',
          {
            value: input.sender,
            displayLabel: input.displayLabel,
            institutionId: input.institutionKey,
            trusted: input.trusted ?? false,
            enabled: input.enabled ?? true,
            ...(input.id
              ? { expectedVersion: senderVersions.get(input.id) }
              : {})
          }
        )
      );
      const saved = (await this.listSenderRules()).find(
        (item) => item.id === text(value.id)
      );
      owner.assertCurrent();
      if (!saved) throw new TrackingError('unknown');
      return {
        value: saved,
        affectedScopes: ['tracking.senders']
      };
    },
    async removeCustomSender(id) {
      const owner = captureCommandOwner();
      await this.listSenderRules();
      const version = senderVersions.get(id);
      if (version === undefined) throw new TrackingError('not_found');
      await sendCommand(
        owner,
        'DELETE',
        `/api/v1/tracking/sender-rules/${encodeURIComponent(id)}?expectedVersion=${String(version)}`
      );
      return { value: id, affectedScopes: ['tracking.senders'] };
    },
    async undoAutomaticAddition(
      feedbackId
    ): Promise<TrackingMutationResult<AutomaticFeedback>> {
      const history = (await allPages('/api/v1/tracking/history')).find(
        (item) => item.id === feedbackId
      );
      if (!history || typeof history.transactionId !== 'string')
        throw new TrackingError('not_found');
      const transactionId = text(history.transactionId);
      const current = record(
        record(
          await get(`/api/v1/transactions/${encodeURIComponent(transactionId)}`)
        ).transaction
      );
      await send(
        'POST',
        `/api/v1/transactions/${encodeURIComponent(transactionId)}/reverse`,
        {
          expectedVersion: current.version,
          reason: 'Undo automatic tracking addition'
        }
      );
      const feedback = resource(
        await send('POST', '/api/v1/tracking/feedback', {
          historyId: feedbackId,
          kind: 'other',
          comment: 'automatic_action_undone'
        })
      );
      const occurredAt = requiredEpoch(feedback.createdAt);
      return {
        value: {
          id: text(feedback.id),
          detectedEventId: text(history.sourceRef),
          transactionId,
          kind: 'automatic_action_undone',
          undoExpiresAt: occurredAt,
          notificationOutcome: 'disabled',
          status: 'undone',
          createdAt: occurredAt,
          updatedAt: occurredAt
        },
        affectedScopes: [
          'tracking.feedback',
          'transactions.list',
          'home.summary'
        ]
      };
    },
    async reportWrongDetection(eventId) {
      const entries = await allPages('/api/v1/tracking/history');
      const history = entries.find(
        (item) => item.sourceRef === eventId || item.id === eventId
      );
      if (!history) throw new TrackingError('not_found');
      const feedback = resource(
        await send('POST', '/api/v1/tracking/feedback', {
          historyId: history.id,
          kind: 'wrong_detection'
        })
      );
      const event = await this.getDetectedEvent(eventId);
      return {
        value: {
          ...event,
          decisionStatus: 'rejected',
          updatedAt: requiredEpoch(feedback.createdAt)
        },
        affectedScopes: ['tracking.history', 'tracking.status']
      };
    }
  };
}
