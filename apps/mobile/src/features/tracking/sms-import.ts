import * as Crypto from 'expo-crypto';
import {
  discoverFinancialMessage,
  discoverNominalTrackingMessage,
  suggestReviewDirection,
  defaultSnapshot,
  normalizeFinancialText,
  type RuleSnapshot
} from '@masarifi/transaction-parser';
import type { KeywordRule } from '@/domain/app-shell';
import {
  normalizeSender,
  type BankBalanceObservation,
  type SenderRule,
  type TrackingDiagnostic,
  type TrackingImportEvent
} from '@/domain/automatic-tracking';
import {
  accountAllowsAutomaticTracking,
  type Account
} from '@/domain/core-finance';
import type { RawSmsMessage } from '@/services/platform/sms-inbox-service';
import type { RawBankNotification } from '@/services/platform/bank-notification-service';

export interface PreparedSmsImport {
  events: TrackingImportEvent[];
  skippedFingerprints: string[];
  newestReceivedAt: number | null;
  accountRequiredCount: number;
  consumedSourceKeys: string[];
  diagnostics?: TrackingDiagnostic[];
  balances?: BankBalanceObservation[];
}
interface Options {
  notificationAccountId?: string;
  preferredAccountId?: string | null;
  currencyAccountPolicy?: 'source_currency_v1';
  sourceAdmissionPolicy?: 'financial_content_v1';
  accountingPolicy?: 'default_account_nominal_v1';
  activatedAt?: number;
  /** Marks events read from SMS older than the live consent boundary. */
  captureMode?: 'sms_history_v1';
  historyRunId?: string;
  keywordRules: readonly KeywordRule[];
  senderRules: readonly SenderRule[];
  accounts: readonly Account[];
  knownFingerprints: ReadonlySet<string>;
  deviceId?: string;
  snapshot?: RuleSnapshot;
  configurationRevision?: string;
  country?: string;
  bindings?: readonly {
    provider: string;
    role: 'card' | 'account' | 'cash_card' | 'cash_account';
    suffix: string;
    accountId: string;
  }[];
}
const digest = async (value: string) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value);

function safeSourceDisplayName(value: string | undefined, sms: boolean) {
  if (!value || /[\p{Cc}\p{Cf}]|[a-z][a-z\d+.-]*:\/\/|www\./iu.test(value))
    return;
  const label = value.trim();
  if (!label) return;
  if (sms && (/\p{N}{4,}/u.test(label) || /^[+\p{N}\s().-]+$/u.test(label)))
    return;
  return label.slice(0, 100);
}
export const prepareSmsImport = (
  messages: readonly RawSmsMessage[],
  options: Options
) => prepareFinancialMessageImport(messages, options);

export async function prepareFinancialMessageImport(
  messages: readonly (RawSmsMessage | RawBankNotification)[],
  options: Options
): Promise<PreparedSmsImport> {
  const result: PreparedSmsImport = {
    events: [],
    skippedFingerprints: [],
    newestReceivedAt: null,
    accountRequiredCount: 0,
    consumedSourceKeys: []
  };
  for (const input of messages) {
    const sms = 'body' in input;
    const nativeId = sms ? input.id : input.key;
    const sender = sms ? input.sender : input.packageName;
    const body = sms
      ? input.body
      : [input.title, input.text].filter(Boolean).join('\n');
    const receivedAt = sms ? input.receivedAt : input.postedAt;
    const sourceCurrencyPolicy =
      options.currencyAccountPolicy === 'source_currency_v1' &&
      options.sourceAdmissionPolicy === 'financial_content_v1';
    const sourceDisplayName = sourceCurrencyPolicy
      ? safeSourceDisplayName(sms ? input.sender : input.sourceDisplayName, sms)
      : undefined;
    if (!Number.isSafeInteger(receivedAt) || receivedAt < 0) continue;
    result.newestReceivedAt = Math.max(
      result.newestReceivedAt ?? 0,
      receivedAt
    );
    const normalizedBody = normalizeFinancialText(body);
    const channel = sms ? 'android_sms' : 'android_notification';
    const nativeIdDigest = await digest(
      `${sender}\n${sms ? nativeId : (input.nativeKey ?? nativeId)}`
    );
    const revisionDigest = await digest(normalizedBody);
    const key = `sha256:${await digest(`${options.deviceId ?? 'legacy-device'}\n${channel}\n${nativeIdDigest}${sms ? '' : '\n' + revisionDigest}${!sms && options.accountingPolicy ? '\n' + receivedAt : ''}`)}`;
    const consume = () => {
      if (!sms) result.consumedSourceKeys.push(nativeId);
    };
    if (options.knownFingerprints.has(key)) {
      result.skippedFingerprints.push(key);
      consume();
      continue;
    }
    const configured = options.snapshot ?? defaultSnapshot;
    const provider = configured.providers?.find((p) =>
      [...p.senders, ...p.packages].some(
        (s) => normalizeSender(s) === normalizeSender(sender)
      )
    );
    const country = options.country ?? provider?.country;
    const timeZone = sms && provider?.country === 'AE' ? 'Asia/Dubai' :
      Intl.DateTimeFormat().resolvedOptions().timeZone;
    const sourceRules = options.senderRules.filter(
      (rule) =>
        normalizeSender(rule.normalizedSender) === normalizeSender(sender)
    );
    if (sourceRules.some((rule) => !rule.enabled)) {
      result.skippedFingerprints.push(key);
      consume();
      continue;
    }
    const trusted = sourceRules.some((rule) => rule.enabled && rule.trusted);
    const discover = (verifiedAccountCurrency?: string) =>
      options.accountingPolicy
        ? discoverNominalTrackingMessage(
            {
              text: normalizedBody,
              sender,
              country,
              timeZone,
              channel,
              receivedAt,
              verifiedAccountCurrency
            },
            configured,
            options.keywordRules,
            options.senderRules,
            { sourceAdmissionPolicy: options.sourceAdmissionPolicy }
          )
        : discoverFinancialMessage(
            {
              text: normalizedBody,
              sender,
              country,
              timeZone,
              channel,
              receivedAt,
              verifiedAccountCurrency
            },
            configured,
            options.keywordRules
          );
    let discovery = discover();
    if (
      trusted &&
      discovery.classification.reasonCodes.includes('currency_ambiguous')
    ) {
      const bound = selectAccount(
        null,
        discovery.classification.instruments.filter(
          (hint) => hint.side !== 'destination'
        ),
        options,
        provider?.providerKey
      );
      if (bound) discovery = discover(bound.currencyCode);
    }
    const classification = discovery.classification;
    if (options.accountingPolicy) {
      const nominal = discovery as ReturnType<
        typeof discoverNominalTrackingMessage
      >;
      // Server reviews cover submitted movements. Only unsent live items need
      // a local review marker. Historical diagnostics are never reprocessed.
      const suggestion = !nominal.strong && nominal.eligibleSource && !options.captureMode &&
        classification.disposition !== 'ignore' && classification.status === 'unknown' &&
        classification.amountMinor && classification.currency &&
        !/\bbalance\b|الرصيد|رصيد/iu.test(normalizedBody)
        ? suggestReviewDirection(normalizedBody) : null;
      const keywordOnly = nominal.customRuleKeys.length > 0 &&
        classification.status === 'unknown' && classification.disposition !== 'ignore' &&
        !nominal.balanceObservations.length && nominal.sourceAmountDecimal !== null;
      const localReview = !options.captureMode && nominal.eligibleSource && !nominal.movements &&
        (keywordOnly || Boolean(suggestion) || (nominal.strong && nominal.sourceAmountDecimal === null &&
          !['failed', 'administrative', 'rejected'].includes(classification.status)));
      const needsReview = nominal.strong && !nominal.movements &&
        (nominal.sourceAmountDecimal === null ||
          classification.status !== 'completed' ||
          classification.disposition !== 'capture_candidate');
      if (needsReview || localReview || nominal.balanceObservations.length) {
        const reasons = needsReview
          ? classification.reasonCodes.length
            ? classification.reasonCodes
            : [`lifecycle_${classification.status}`]
          : [];
        (result.diagnostics ??= []).push({
          sourceItemKey: key,
          sourceChannel: channel,
          receivedAt,
          sourceText: localReview ? '' : (needsReview ? body : nominal.balanceObservations.join('\n')).slice(0, 8000),
          reasonCodes: localReview ? ['local_review', suggestion || (keywordOnly ? 'uncertain' : 'amount'), ...reasons].slice(0, 32) :
            nominal.balanceObservations.length ? [...reasons, 'reported_balance'] : reasons
        });
      }
      // Never use available credit, a receipt timestamp or a default account as evidence.
      if (sms && trusted && provider?.country === 'AE' && options.deviceId && !options.captureMode &&
          nominal.eligibleSource && nominal.balanceObservations.length === 1 && !nominal.movements &&
          classification.timeProvenance === 'embedded' && classification.occurredAt &&
          classification.instruments.length === 1 && provider.senders.some(s => normalizeSender(s) === normalizeSender(sender))) {
        const hint = classification.instruments[0];
        const match = normalizedBody.match(/(?:\b(?:ledger|current|actual) balance|الرصيد (?:الفعلي|الحالي))\s*(?:is|هو)?\s*[:=]?\s*AED\s+(\d{1,13}(?:\.\d{1,2})?)(?!\d|[.,]\d)/iu);
        const observed = Date.parse(classification.occurredAt);
        const account = selectAccount('AED', [hint], options, provider.providerKey);
        const bound = options.bindings?.some(b => b.provider === provider.providerKey &&
          b.role === 'account' && b.suffix === hint.suffix && b.accountId === account?.id);
        const eligible = nominal.strong ? classification.status === 'completed' &&
          classification.currency === 'AED' && classification.disposition === 'capture_candidate'
          : classification.status === 'unknown' && classification.appliedRuleKeys.length === 0 &&
            !/(?:debit|credit|paid|transfer|withdraw|pending|خصم|سحب|تحويل|معلق)/iu.test(normalizedBody);
        if (match && eligible && bound && account?.type === 'bank' && hint.role === 'account' &&
            hint.suffix.length === 4 && account.lastFour === hint.suffix &&
            observed <= receivedAt && receivedAt - observed <= 120000 &&
            observed >= (options.activatedAt ?? Infinity)) {
          const [whole, fraction = ''] = match[1].split('.');
          (result.balances ??= []).push({
            deviceId: options.deviceId, accountId: account.id, provider: provider.providerKey,
            sender, suffix: hint.suffix, currency: 'AED', balanceMinor: Number(whole + fraction.padEnd(2, '0')),
            observedAt: classification.occurredAt, receivedAt: new Date(receivedAt).toISOString(),
            sourceItemKey: key, hasMovement: nominal.strong
          });
        }
      }
      if (keywordOnly || !nominal.strong || !nominal.eligibleSource) {
        result.skippedFingerprints.push(key);
        consume();
        continue;
      }
      if (!nominal.movements && nominal.sourceAmountDecimal === null) {
        result.skippedFingerprints.push(key);
        consume();
        continue;
      }
      const notificationAccount =
        !sourceCurrencyPolicy && !sms && options.notificationAccountId
          ? options.accounts.find(
              (account) => account.id === options.notificationAccountId
            )
          : undefined;
      if (
        !sourceCurrencyPolicy &&
        !sms &&
        options.notificationAccountId &&
        (!notificationAccount ||
          !accountAllowsAutomaticTracking(notificationAccount) ||
          notificationAccount.currencyCode !== classification.currency)
      ) {
        result.accountRequiredCount++;
        continue;
      }
      const movements = nominal.movements ?? [
        {
          component: null,
          sourceAmountDecimal: nominal.sourceAmountDecimal!,
          classification
        }
      ];
      for (const movement of movements) {
        const classification = movement.classification;
        const preferredAccount = sourceCurrencyPolicy
          ? options.accounts.find(
              (account) =>
                account.id === options.preferredAccountId &&
                accountAllowsAutomaticTracking(account) &&
                account.currencyCode === classification.currency
            )
          : undefined;
        const movementKey = movement.component
          ? `sha256:${await digest(`${key}\n${movement.component}`)}`
          : key;
        if (options.knownFingerprints.has(movementKey)) {
          result.skippedFingerprints.push(movementKey);
          continue;
        }
        const { providerReference, originalProviderReference, ...safe } =
          classification;
        result.events.push({
          sourceItemKey: movementKey,
          accountingPolicy: options.accountingPolicy,
          sourceAmountDecimal: movement.sourceAmountDecimal,
          ...((!sms ? input.captureActivatedAt : options.activatedAt) ===
          undefined
            ? {}
            : {
                activatedAt: new Date(
                  !sms
                    ? (input.captureActivatedAt ?? options.activatedAt!)
                    : options.activatedAt!
                ).toISOString()
              }),
          transport: {
            deviceId: options.deviceId ?? 'legacy-device',
            channel,
            nativeIdDigest,
            revisionDigest
          },
          classification: safe,
          ...(classification.amountMinor === null
            ? {}
            : {
                amountMinor:
                  classification.direction === 'incoming'
                    ? classification.amountMinor
                    : -classification.amountMinor
              }),
          ...(classification.currency
            ? { currency: classification.currency }
            : {}),
          ...(providerReference
            ? {
                providerReferenceDigest: await digest(
                  `v2\n${providerReference}`
                )
              }
            : {}),
          ...(originalProviderReference
            ? {
                originalProviderReferenceDigest: await digest(
                  `v2\n${originalProviderReference}`
                )
              }
            : {}),
          ...(/https?:|\+?\d{4,}/i.test(sender)
            ? {}
            : { sender: sender.slice(0, 80) }),
          ...(classification.merchant
            ? { merchant: classification.merchant }
            : {}),
          metadata: {
            ...(preferredAccount
              ? { preferredAccountId: preferredAccount.id }
              : {}),
            ...(sourceDisplayName ? { sourceDisplayName } : {}),
            ...(notificationAccount
              ? { notificationAccountId: notificationAccount.id }
              : {}),
            ...(options.sourceAdmissionPolicy
              ? { sourceAdmissionPolicy: options.sourceAdmissionPolicy }
              : {}),
            ...(sms && options.captureMode
              ? { captureMode: options.captureMode, ...(options.historyRunId ? { historyRunId: options.historyRunId } : {}) }
              : {}),
            ...(movement.component
              ? { movementComponent: movement.component }
              : {}),
            ...(providerReference || originalProviderReference
              ? { referenceScheme: 'plain-v2' }
              : {}),
            ...(sms
              ? { sourceIdentityDigest: await digest(normalizeSender(sender)) }
              : { sourcePackage: sender }),
            ...(options.configurationRevision
              ? { ruleConfigurationRevision: options.configurationRevision }
              : {}),
            ...(provider ? { sourceProvider: provider.providerKey } : {})
          },
          receivedAt: new Date(receivedAt).toISOString(),
          ...(classification.occurredAt
            ? { occurredAt: classification.occurredAt }
            : {})
        });
      }
      consume();
      continue;
    }
    const publishedFinancialMatch = classification.appliedRuleKeys.some(
      (ruleKey) =>
        configured.rules.some(
          (rule) => rule.ruleKey === ruleKey && rule.family === 'action'
        )
    );
    if (
      classification.disposition === 'ignore' ||
      (!discovery.strong && !(trusted && publishedFinancialMatch))
    ) {
      result.skippedFingerprints.push(key);
      consume();
      continue;
    }
    if (!trusted) classification.reasonCodes.push('source_untrusted');
    const cardRepayment = classification.subtype === 'card_repayment';
    const transfer =
      cardRepayment ||
      ['transfer_sent', 'transfer_received'].includes(classification.subtype);
    const source = transfer
      ? selectAccount(
          classification.currency,
          classification.instruments.filter((h) => h.side === 'source'),
          options,
          provider?.providerKey
        )
      : null;
    const destination = transfer
      ? selectAccount(
          classification.currency,
          classification.instruments.filter((h) => h.side === 'destination'),
          options,
          provider?.providerKey
        )
      : null;
    const ownedTransfer =
      transfer &&
      source &&
      destination &&
      source.id !== destination.id &&
      (!cardRepayment || destination.type === 'credit_card') &&
      classification.instruments.every((h) => h.side !== undefined);
    const selected = ownedTransfer
      ? classification.direction === 'incoming'
        ? destination
        : source
      : cardRepayment
        ? source
        : transfer &&
            (classification.direction === 'incoming' ? destination : source)
          ? classification.direction === 'incoming'
            ? destination
            : source
          : selectAccount(
              classification.currency,
              classification.instruments,
              options,
              provider?.providerKey
            );
    const cashDestination =
      classification.subtype === 'withdrawal' && selected
        ? selectCashDestination(
            classification.currency,
            classification.instruments,
            options,
            provider?.providerKey
          )
        : null;
    const counterpart = ownedTransfer
      ? classification.direction === 'incoming'
        ? source
        : destination
      : cashDestination;
    const affectedSide =
      classification.direction === 'incoming' ? 'destination' : 'source';
    const oppositeHints = classification.instruments.filter(
      (hint) => hint.side !== undefined && hint.side !== affectedSide
    );
    const anotherOwnedEndpoint = oppositeHints.some((hint) =>
      options.accounts.some(
        (candidate) =>
          candidate.status === 'active' &&
          candidate.currencyCode === classification.currency &&
          (candidate.lastFour === hint.suffix ||
            options.bindings?.some(
              (binding) =>
                binding.provider === provider?.providerKey &&
                binding.role === hint.role &&
                binding.suffix === hint.suffix &&
                binding.accountId === candidate.id
            ))
      )
    );
    const externalTransfer =
      transfer &&
      !cardRepayment &&
      selected &&
      !ownedTransfer &&
      !anotherOwnedEndpoint &&
      classification.direction !== 'unknown' &&
      classification.instruments.some(
        (hint) =>
          hint.side === affectedSide ||
          (hint.side === undefined && classification.instruments.length === 1)
      );
    if (ownedTransfer)
      classification.reasonCodes = classification.reasonCodes.filter(
        (code) => code !== 'transfer_counterparty_required'
      );
    if (
      ownedTransfer &&
      cardRepayment &&
      classification.status === 'completed' &&
      classification.reasonCodes.every(
        (code) => code === 'card_repayment_requires_transfer'
      )
    ) {
      // V2 can send its existing owned-account transfer only with both endpoints proven.
      classification.subtype = 'transfer_sent';
      classification.reasonCodes = [];
    }
    if (cashDestination)
      classification.reasonCodes = classification.reasonCodes.filter(
        (code) => code !== 'cash_destination_required'
      );
    if (externalTransfer)
      classification.reasonCodes = classification.reasonCodes.filter(
        (code) => code !== 'transfer_counterparty_required'
      );
    if (!selected) {
      classification.reasonCodes.push('ambiguous_account');
      result.accountRequiredCount++;
    }
    classification.disposition =
      classification.status === 'completed' &&
      classification.direction !== 'unknown' &&
      classification.amountMinor !== null &&
      classification.currency !== null &&
      !classification.reasonCodes.length
        ? 'capture_candidate'
        : 'review';
    const kind = externalTransfer
      ? classification.direction === 'incoming'
        ? 'income'
        : 'expense'
      : ['salary', 'deposit'].includes(classification.subtype) ||
          (classification.subtype === 'generic_credit' &&
            !classification.reasonCodes.includes('credit_origin_required'))
        ? 'income'
        : ['refund', 'reversal'].includes(classification.subtype)
          ? 'refund'
          : [
                'transfer_sent',
                'transfer_received',
                'withdrawal',
                'card_repayment'
              ].includes(classification.subtype)
            ? 'transfer'
            : classification.subtype === 'fee'
              ? 'fee'
              : classification.direction === 'outgoing'
                ? 'expense'
                : undefined;
    const {
      providerReference,
      originalProviderReference,
      ...safeClassification
    } = classification;
    const paymentRail = /apple\s*pay/i.test(body)
      ? 'apple_pay'
      : /مدى|\bmada\b/i.test(body)
        ? 'mada'
        : null;
    result.events.push({
      sourceItemKey: key,
      transport: {
        deviceId: options.deviceId ?? 'legacy-device',
        channel,
        nativeIdDigest,
        revisionDigest
      },
      classification: safeClassification,
      ...(providerReference
        ? {
            providerReferenceDigest: await digest(`v2\n${providerReference}`)
          }
        : {}),
      ...(originalProviderReference
        ? {
            originalProviderReferenceDigest: await digest(
              `v2\n${originalProviderReference}`
            )
          }
        : {}),
      ...(/https?:|\+?\d{4,}/i.test(sender)
        ? {}
        : { sender: sender.slice(0, 80) }),
      ...(classification.amountMinor !== null
        ? {
            amountMinor:
              classification.direction === 'incoming'
                ? classification.amountMinor
                : -classification.amountMinor
          }
        : {}),
      ...(classification.currency ? { currency: classification.currency } : {}),
      ...(kind ? { kind } : {}),
      ...(selected ? { accountId: selected.id } : {}),
      ...(counterpart ? { destinationAccountId: counterpart.id } : {}),
      ...(classification.merchant ? { merchant: classification.merchant } : {}),
      metadata: {
        ...(providerReference || originalProviderReference
          ? { referenceScheme: 'plain-v2' }
          : {}),
        ...(sms
          ? { sourceIdentityDigest: await digest(normalizeSender(sender)) }
          : {}),
        ...(options.configurationRevision
          ? { ruleConfigurationRevision: options.configurationRevision }
          : {}),
        ...(sms ? {} : { sourcePackage: sender }),
        ...(input.observedAt !== undefined
          ? { nativeObservedAt: input.observedAt }
          : {}),
        ...(paymentRail ? { paymentRail } : {}),
        ...(provider ? { sourceProvider: provider.providerKey } : {})
      },
      receivedAt: new Date(receivedAt).toISOString(),
      ...(classification.occurredAt
        ? { occurredAt: classification.occurredAt }
        : {})
    });
    consume();
  }
  return result;
}
function selectCashDestination(
  currency: string | null,
  hints: { role: 'card' | 'account'; suffix: string }[],
  options: Options,
  provider?: string
): Account | null {
  if (!provider || !hints.length) return null;
  const matches = hints.map((hint) => {
    const bindings =
      options.bindings?.filter(
        (binding) =>
          binding.provider === provider &&
          binding.role === `cash_${hint.role}` &&
          binding.suffix === hint.suffix
      ) ?? [];
    return options.accounts.filter(
      (candidate) =>
        candidate.type === 'cash' &&
        candidate.status === 'active' &&
        candidate.automaticTrackingEnabled &&
        candidate.currencyCode === currency &&
        bindings.some((binding) => binding.accountId === candidate.id)
    );
  });
  return matches.every(
    (rows) => rows.length === 1 && rows[0]?.id === matches[0]?.[0]?.id
  )
    ? (matches[0]?.[0] ?? null)
    : null;
}
function selectAccount(
  currency: string | null,
  hints: { role: 'card' | 'account'; suffix: string }[],
  options: Options,
  provider?: string
): Account | null {
  const eligible = options.accounts.filter(
    (a) =>
      (currency === null || a.currencyCode === currency) &&
      accountAllowsAutomaticTracking(a)
  );
  if (hints.length) {
    const matches = hints.map((hint) => {
      const binding =
        options.bindings?.filter(
          (b) =>
            provider &&
            b.provider === provider &&
            b.role === hint.role &&
            b.suffix === hint.suffix
        ) ?? [];
      if (binding.length)
        return eligible.filter((a) =>
          binding.some((b) => b.accountId === a.id)
        );
      if (
        options.bindings?.some(
          (b) => b.role === hint.role && b.suffix === hint.suffix
        )
      )
        return [];
      return hint.suffix.length === 4
        ? eligible.filter((a) => a.lastFour === hint.suffix)
        : [];
    });
    if (matches.some((m) => m.length !== 1)) return null;
    return matches.every((m) => m[0]?.id === matches[0]?.[0]?.id)
      ? (matches[0]?.[0] ?? null)
      : null;
  }
  // Currency/default selection is not evidence of the account affected by
  // a captured event. An explicit instrument or verified binding is required.
  return null;
}
