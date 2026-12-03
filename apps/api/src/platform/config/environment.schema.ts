import Joi from 'joi';
import { isProjectRuntimeEnvironment } from './runtime-scope';

import type { PlatformEnvironment, ProcessKind } from './environment.types';

const applicationKeys = new Set([
  'MASARIFI_APPLE_TEAM_ID',
  'MASARIFI_APPLE_KEY_ID',
  'MASARIFI_APPLE_PRIVATE_KEY_BASE64',
  'MASARIFI_APPLE_GRANT_KEY',
  'MASARIFI_RUNTIME_SCOPE',
  'MASARIFI_STORAGE_PROVIDER',
  'MASARIFI_STORAGE_URL',
  'MASARIFI_STORAGE_SERVICE_KEY',
  'MASARIFI_PROCESS_KIND',
  'MASARIFI_RELEASE_VERSION',
  'MASARIFI_LOG_SERVICE',
  'MASARIFI_HTTP_PORT',
  'MASARIFI_CORS_ORIGINS',
  'MASARIFI_HTTP_BODY_LIMIT_BYTES',
  'MASARIFI_REQUEST_TIMEOUT_MS',
  'MASARIFI_READINESS_TIMEOUT_MS',
  'MASARIFI_READINESS_CACHE_TTL_MS',
  'MASARIFI_DATABASE_POOL_MAX',
  'MASARIFI_SHUTDOWN_TIMEOUT_MS',
  'MASARIFI_OUTBOX_BATCH_SIZE',
  'MASARIFI_WORKER_ID',
  'MASARIFI_OPERATIONS_JOB_KEYS',
  'MASARIFI_OUTBOX_LEASE_SECONDS',
  'MASARIFI_OUTBOX_POLL_MS',
  'MASARIFI_OUTBOX_MAX_ATTEMPTS',
  'MASARIFI_OUTBOX_RETRY_BASE_SECONDS',
  'MASARIFI_OUTBOX_RETRY_MAX_SECONDS',
  'MASARIFI_OUTBOX_RETRY_JITTER_MS',
  'MASARIFI_SYNC_BATCH_SIZE',
  'MASARIFI_SYNC_DELTA_LIMIT',
  'MASARIFI_SYNC_PAYLOAD_LIMIT_BYTES',
  'MASARIFI_SYNC_LEASE_SECONDS',
  'MASARIFI_SYNC_POLL_MS',
  'MASARIFI_SYNC_MAX_ATTEMPTS',
  'MASARIFI_SYNC_RETRY_BASE_SECONDS',
  'MASARIFI_SYNC_RETRY_MAX_SECONDS',
  'MASARIFI_SYNC_RETRY_JITTER_MS',
  'MASARIFI_SYNC_RETENTION_DAYS',
  'MASARIFI_LOG_LEVEL',
  'MASARIFI_META_MIN_MOBILE_VERSION',
  'MASARIFI_META_MIN_ADMIN_VERSION',
  'MASARIFI_ANDROID_UPDATE_PUBLISHED',
  'MASARIFI_ANDROID_LATEST_VERSION',
  'MASARIFI_ANDROID_LATEST_VERSION_CODE',
  'MASARIFI_MIGRATION_CHECKSUM_FILE',
  'MASARIFI_MIGRATION_STATEMENT_TIMEOUT_MS',
  'MASARIFI_PUSH_TOKEN_HASH_KEY',
  'MASARIFI_SYNC_CURSOR_KEY',
  'MASARIFI_PUSH_TOKEN_ENCRYPTION_KEYS',
  'MASARIFI_RECENT_AUTH_MAX_AGE_SECONDS',
  'MASARIFI_LEDGER_RECENT_AUTH_THRESHOLDS',
  'MASARIFI_CLERK_API_TIMEOUT_MS',
  'MASARIFI_CLERK_WEBHOOK_POLL_MS',
  'MASARIFI_CLERK_WEBHOOK_MAX_ATTEMPTS',
  'MASARIFI_CLERK_RECONCILE_PAGE_SIZE',
  'MASARIFI_ISOLATED_REPORT_QA',
  'MASARIFI_ADMIN_ROUTES_ENABLED',
  'MASARIFI_ADMIN_INVITATION_REDIRECT_URL',
  'MASARIFI_SECURITY_IP_HASH_KEYS',
  'MASARIFI_EXPORT_MAX_BYTES',
  'MASARIFI_EXPORT_MAX_ENTRIES',
  'MASARIFI_EXPORT_RETENTION_HOURS',
  'MASARIFI_EXPORT_SIGNED_URL_SECONDS',
  'MASARIFI_DELETION_COOLING_OFF_HOURS',
  'MASARIFI_SECURITY_WORKER_POLL_MS',
  'MASARIFI_SECURITY_JOB_BATCH_SIZE',
  'MASARIFI_PRIVACY_HANDLER_MANIFEST',
  'MASARIFI_PRIVACY_DATABASE_URL',
  'MASARIFI_SYNC_COMMAND_DATABASE_URL',
  'OPENROUTER_API_KEY',
  'MASARIFI_AI_PROVIDER_ENABLED',
  'MASARIFI_AI_ASSISTANT_ONLY',
  'MASARIFI_ASSISTANT_AGENT_ENABLED',
  'MASARIFI_ASSISTANT_AGENT_PUBLIC_ENABLED',
  'MASARIFI_ASSISTANT_AGENT_OWNER_ID',
  'MASARIFI_VOICE_ANALYSIS_ONLY',
  'MASARIFI_MOBILE_AUTOMATION_ENABLED',
  'MASARIFI_RETURN_REMINDERS_ENABLED',
  'MASARIFI_FINANCE_DIAGNOSTICS_ENABLED',
  'MASARIFI_STAGING_VOICE_EPOCH_ID',
  'MASARIFI_STAGING_VOICE_CONTINUOUS',
  'MASARIFI_STAGING_VOICE_DEV_OWNER_ID',
  'MASARIFI_STAGING_PLANNING_REPAIR_OWNER_ID',
  'MASARIFI_STAGING_PRIVACY_OWNER_ID',
  'MASARIFI_STAGING_SELF_DELETION_OWNER_ID',
  'MASARIFI_STAGING_SELF_DELETION_ENABLED',
  'MASARIFI_AI_WORKER_POLL_MS',
  'MASARIFI_AI_JOB_BATCH_SIZE',
  'MASARIFI_AI_TRAFFIC_MODE',
  'MASARIFI_AI_TRUSTED_PROXY_IP',
  'MASARIFI_AI_LEASE_SECONDS',
  'MASARIFI_AI_MAX_CONCURRENCY',
  'MASARIFI_AI_SIGNED_UPLOAD_SECONDS',
  'MASARIFI_EMAIL_SMTP_CONNECTION_TIMEOUT_MS',
  'MASARIFI_EMAIL_SMTP_SOCKET_TIMEOUT_MS',
  'MASARIFI_REPORT_BATCH_SIZE',
  'MASARIFI_REPORT_POLL_MS',
  'MASARIFI_REPORT_LEASE_SECONDS',
  'MASARIFI_REPORT_MAX_ATTEMPTS',
  'MASARIFI_REPORT_MAX_ROWS',
  'MASARIFI_REPORT_MAX_BYTES',
  'MASARIFI_REPORT_RETENTION_HOURS',
  'MASARIFI_REPORT_SIGNED_URL_SECONDS',
  'MASARIFI_NOTIFICATION_BATCH_SIZE',
  'MASARIFI_CAMPAIGN_BATCH_SIZE',
  'MASARIFI_ATTACHMENT_SCAN_BATCH_SIZE',
  'MASARIFI_NOTIFICATION_MAX_ATTEMPTS',
  'MASARIFI_SUPPORT_REOPEN_HOURS',
  'MASARIFI_CAMPAIGN_APPROVAL_THRESHOLD',
  'MASARIFI_SUPPORT_ATTACHMENT_MAX_BYTES',
  'MASARIFI_SUPPORT_SIGNED_URL_SECONDS',
  'MASARIFI_ENGAGEMENT_PROVIDER_MODE',
  'MASARIFI_EXPO_STANDARD_PUSH',
  'MASARIFI_EXPO_ACCESS_TOKEN',
  'MASARIFI_APNS_TEAM_ID',
  'MASARIFI_APNS_KEY_ID',
  'MASARIFI_APNS_PRIVATE_KEY',
  'MASARIFI_APNS_BUNDLE_ID',
  'MASARIFI_FCM_ACCESS_TOKEN',
  'MASARIFI_FCM_PROJECT_ID',
  'MASARIFI_CLAMAV_HOST',
  'MASARIFI_CLAMAV_PORT',
]);
const testHarnessKeys = new Set(['MASARIFI_IMAGE_UNDER_TEST', 'MASARIFI_LIVE_DATABASE_TESTS']);

const base64UrlKey = /^[A-Za-z0-9_-]{43}$/;
const safeKeyId = /^[A-Za-z0-9._-]{1,32}$/;
const hostname =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function decodedKey(value: string): Buffer | undefined {
  if (!base64UrlKey.test(value)) return undefined;
  try {
    const decoded = Buffer.from(value, 'base64url');
    return decoded.length === 32 && decoded.toString('base64url') === value ? decoded : undefined;
  } catch {
    return undefined;
  }
}

function parseAuthorizedParties(value: string, helpers: Joi.CustomHelpers): unknown {
  if (value.length > 2_048) return helpers.error('string.max');
  const parties = value
    .split(',')
    .map((party) => party.trim())
    .filter(Boolean);
  const unique: string[] = [];
  for (const party of parties) {
    try {
      const url = new URL(party);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username !== '' ||
        url.password !== '' ||
        url.pathname !== '/' ||
        url.search !== '' ||
        url.hash !== '' ||
        url.hostname.includes('*') ||
        url.origin !== party
      ) {
        return helpers.error('string.uri');
      }
    } catch {
      return helpers.error('string.uri');
    }
    if (!unique.includes(party)) unique.push(party);
  }
  return unique;
}

function parseKeyRing(value: string, helpers: Joi.CustomHelpers): unknown {
  const entries = value.split(',');
  if (entries.length < 1 || entries.length > 3) return helpers.error('array.length');
  const ids = new Set<string>();
  for (const entry of entries) {
    const separator = entry.indexOf(':');
    const id = separator > 0 ? entry.slice(0, separator) : '';
    const material = separator > 0 ? decodedKey(entry.slice(separator + 1)) : undefined;
    if (!safeKeyId.test(id) || ids.has(id) || !material)
      return helpers.error('string.pattern.base');
    ids.add(id);
  }
  return value;
}

function parseHandlerManifest(value: string, helpers: Joi.CustomHelpers): unknown {
  if (value.length > 6_400) return helpers.error('string.max');
  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (
    entries.length < 1 ||
    entries.length > 100 ||
    new Set(entries).size !== entries.length ||
    entries.some((entry) => !/^[a-z][a-z0-9-]{0,63}@1$/.test(entry))
  )
    return helpers.error('string.pattern.base');
  return [...entries].sort();
}

function parseLedgerThresholds(value: string, helpers: Joi.CustomHelpers): unknown {
  if (value.length > 2_048) return helpers.error('string.max');
  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const result: Record<string, number> = {};
  if (entries.length < 1 || entries.length > 64) return helpers.error('string.pattern.base');
  for (const entry of entries) {
    const match = /^([A-Z]{3}):([1-9][0-9]{0,15})$/.exec(entry);
    const currency = match?.[1],
      amountText = match?.[2];
    if (!currency || !amountText || result[currency] !== undefined)
      return helpers.error('string.pattern.base');
    const amount = Number(amountText);
    if (!Number.isSafeInteger(amount) || amount > Number.MAX_SAFE_INTEGER)
      return helpers.error('string.pattern.base');
    result[currency] = amount;
  }
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

const schema = Joi.object<PlatformEnvironment>({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').required(),
  MASARIFI_PROCESS_KIND: Joi.string().valid('api', 'worker', 'migration').required(),
  MASARIFI_RELEASE_VERSION: Joi.string().trim().min(1).max(64).required(),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required(),
  MASARIFI_PRIVACY_DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .optional(),
  MASARIFI_SYNC_COMMAND_DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .optional(),
  MASARIFI_HTTP_PORT: Joi.number().integer().min(1024).max(65535).default(3000),
  MASARIFI_CORS_ORIGINS: Joi.string().allow('').default(''),
  MASARIFI_HTTP_BODY_LIMIT_BYTES: Joi.number().integer().min(1024).max(1_048_576).default(262_144),
  MASARIFI_REQUEST_TIMEOUT_MS: Joi.number().integer().min(100).max(10_000).default(10_000),
  MASARIFI_READINESS_TIMEOUT_MS: Joi.number().integer().min(100).max(1_000).default(1_000),
  MASARIFI_READINESS_CACHE_TTL_MS: Joi.number().integer().min(0).max(5_000).default(5_000),
  MASARIFI_DATABASE_POOL_MAX: Joi.number().integer().min(1).max(50).default(10),
  MASARIFI_SHUTDOWN_TIMEOUT_MS: Joi.number().integer().min(1_000).max(30_000).default(30_000),
  MASARIFI_OUTBOX_BATCH_SIZE: Joi.number().integer().min(1).max(100).default(50),
  MASARIFI_WORKER_ID: Joi.string()
    .pattern(/^[A-Za-z0-9._:-]{1,128}$/)
    .optional(),
  MASARIFI_OPERATIONS_JOB_KEYS: Joi.string()
    .max(4096)
    .pattern(/^[a-z][a-z0-9_.-]*(,[a-z][a-z0-9_.-]*)*$/u)
    .optional(),
  MASARIFI_OUTBOX_LEASE_SECONDS: Joi.number().integer().min(1).max(300).default(30),
  MASARIFI_OUTBOX_POLL_MS: Joi.number().integer().min(100).max(10_000).default(500),
  MASARIFI_OUTBOX_MAX_ATTEMPTS: Joi.number().integer().min(1).max(100).default(10),
  MASARIFI_OUTBOX_RETRY_BASE_SECONDS: Joi.number().integer().min(1).max(60).default(1),
  MASARIFI_OUTBOX_RETRY_MAX_SECONDS: Joi.number().integer().min(1).max(3_600).default(300),
  MASARIFI_OUTBOX_RETRY_JITTER_MS: Joi.number().integer().min(0).max(5_000).default(1_000),
  MASARIFI_SYNC_BATCH_SIZE: Joi.number().integer().min(1).max(100).default(100),
  MASARIFI_SYNC_DELTA_LIMIT: Joi.number().integer().min(1).max(500).default(500),
  MASARIFI_SYNC_PAYLOAD_LIMIT_BYTES: Joi.number()
    .integer()
    .min(65_536)
    .max(524_288)
    .default(524_288),
  MASARIFI_SYNC_LEASE_SECONDS: Joi.number().integer().min(1).max(300).default(60),
  MASARIFI_SYNC_POLL_MS: Joi.number().integer().min(100).max(10_000).default(500),
  MASARIFI_SYNC_MAX_ATTEMPTS: Joi.number().integer().min(1).max(100).default(10),
  MASARIFI_SYNC_RETRY_BASE_SECONDS: Joi.number().integer().min(1).max(60).default(1),
  MASARIFI_SYNC_RETRY_MAX_SECONDS: Joi.number().integer().min(1).max(3_600).default(300),
  MASARIFI_SYNC_RETRY_JITTER_MS: Joi.number().integer().min(0).max(5_000).default(1_000),
  MASARIFI_SYNC_RETENTION_DAYS: Joi.number().integer().min(30).max(365).default(30),
  MASARIFI_LOG_LEVEL: Joi.string().valid('debug', 'info', 'warn', 'error').default('info'),
  MASARIFI_META_MIN_MOBILE_VERSION: Joi.string().trim().min(1).max(32).optional(),
  MASARIFI_META_MIN_ADMIN_VERSION: Joi.string().trim().min(1).max(32).optional(),
  MASARIFI_ANDROID_UPDATE_PUBLISHED: Joi.boolean().default(false),
  MASARIFI_ANDROID_LATEST_VERSION: Joi.string()
    .pattern(/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/)
    .max(32)
    .when('MASARIFI_ANDROID_UPDATE_PUBLISHED', { is: true, then: Joi.required() }),
  MASARIFI_ANDROID_LATEST_VERSION_CODE: Joi.number()
    .integer()
    .min(1)
    .max(2_100_000_000)
    .when('MASARIFI_ANDROID_UPDATE_PUBLISHED', { is: true, then: Joi.required() }),
  MASARIFI_MIGRATION_CHECKSUM_FILE: Joi.string()
    .pattern(/^supabase\/[A-Za-z0-9._/-]+$/)
    .default('supabase/migration-checksums.sha256'),
  MASARIFI_MIGRATION_STATEMENT_TIMEOUT_MS: Joi.number()
    .integer()
    .min(1_000)
    .max(600_000)
    .default(120_000),
  CLERK_PUBLISHABLE_KEY: Joi.string()
    .trim()
    .pattern(/^pk_(?:test|live)_[A-Za-z0-9_-]{8,}$/)
    .max(512)
    .optional(),
  CLERK_SECRET_KEY: Joi.string()
    .trim()
    .pattern(/^sk_(?:test|live)_[A-Za-z0-9_-]{8,}$/)
    .max(512)
    .optional(),
  CLERK_INSTANCE_DOMAIN: Joi.string().trim().lowercase().pattern(hostname).max(253).optional(),
  MASARIFI_APPLE_TEAM_ID: Joi.string()
    .pattern(/^[A-Z0-9]{10}$/)
    .optional(),
  MASARIFI_APPLE_KEY_ID: Joi.string()
    .pattern(/^[A-Z0-9]{10}$/)
    .optional(),
  MASARIFI_APPLE_PRIVATE_KEY_BASE64: Joi.string().base64().max(4096).optional(),
  MASARIFI_APPLE_GRANT_KEY: Joi.string().pattern(base64UrlKey).optional(),
  CLERK_AUTHORIZED_PARTIES: Joi.string()
    .allow('')
    .custom(parseAuthorizedParties, 'authorized party parser')
    .optional(),
  CLERK_WEBHOOK_SIGNING_SECRET: Joi.string()
    .trim()
    .pattern(/^whsec_[A-Za-z0-9_+\x2f-]{8,}={0,2}$/)
    .max(512)
    .optional(),
  MASARIFI_SYNC_CURSOR_KEY: Joi.string().trim().pattern(base64UrlKey).optional(),
  MASARIFI_PUSH_TOKEN_HASH_KEY: Joi.string().trim().pattern(base64UrlKey).optional(),
  MASARIFI_PUSH_TOKEN_ENCRYPTION_KEYS: Joi.string().trim().min(1).max(1_024).optional(),
  MASARIFI_RECENT_AUTH_MAX_AGE_SECONDS: Joi.number().integer().min(60).max(3_600).default(600),
  MASARIFI_LEDGER_RECENT_AUTH_THRESHOLDS: Joi.string()
    .custom(parseLedgerThresholds, 'ledger recent-auth threshold parser')
    .optional(),
  MASARIFI_CLERK_API_TIMEOUT_MS: Joi.number().integer().min(250).max(10_000).default(2_000),
  MASARIFI_CLERK_WEBHOOK_POLL_MS: Joi.number().integer().min(100).max(10_000).default(500),
  MASARIFI_CLERK_WEBHOOK_MAX_ATTEMPTS: Joi.number().integer().min(1).max(100).default(10),
  MASARIFI_CLERK_RECONCILE_PAGE_SIZE: Joi.number().integer().min(1).max(100).default(100),
  MASARIFI_ISOLATED_REPORT_QA: Joi.string().valid('1').optional(),
  MASARIFI_ADMIN_ROUTES_ENABLED: Joi.boolean().truthy('true').falsy('false').default(false),
  MASARIFI_ADMIN_INVITATION_REDIRECT_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .max(2_048)
    .optional(),
  MASARIFI_SECURITY_IP_HASH_KEYS: Joi.string()
    .trim()
    .custom(parseKeyRing, 'security IP hash key parser')
    .optional(),
  SUPABASE_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .max(2_048)
    .optional(),
  SUPABASE_SERVICE_ROLE_KEY: Joi.string().trim().min(16).max(4_096).optional(),
  MASARIFI_RUNTIME_SCOPE: Joi.string()
    .valid('supabase-staging', 'project-server')
    .default('supabase-staging'),
  MASARIFI_STORAGE_PROVIDER: Joi.string().valid('supabase', 'filesystem').default('supabase'),
  MASARIFI_STORAGE_URL: Joi.string()
    .uri({ scheme: ['https'] })
    .max(2_048)
    .optional(),
  MASARIFI_STORAGE_SERVICE_KEY: Joi.string().trim().min(32).max(4_096).optional(),
  MASARIFI_LOG_SERVICE: Joi.string()
    .pattern(/^[A-Za-z0-9._:-]{1,128}$/)
    .optional(),
  MASARIFI_EXPORT_MAX_BYTES: Joi.number().integer().min(1_048_576).max(1_073_741_824).optional(),
  MASARIFI_EXPORT_MAX_ENTRIES: Joi.number().integer().min(1).max(10_000).optional(),
  MASARIFI_EXPORT_RETENTION_HOURS: Joi.number().integer().min(1).max(168).optional(),
  MASARIFI_EXPORT_SIGNED_URL_SECONDS: Joi.number().integer().min(60).max(900).optional(),
  MASARIFI_DELETION_COOLING_OFF_HOURS: Joi.number().integer().min(0).max(2_160).optional(),
  MASARIFI_SECURITY_WORKER_POLL_MS: Joi.number().integer().min(100).max(10_000).optional(),
  MASARIFI_SECURITY_JOB_BATCH_SIZE: Joi.number().integer().min(1).max(100).optional(),
  MASARIFI_PRIVACY_HANDLER_MANIFEST: Joi.string()
    .custom(parseHandlerManifest, 'privacy handler manifest parser')
    .optional(),
  OPENROUTER_API_KEY: Joi.string().trim().min(24).max(512).optional(),
  MASARIFI_AI_PROVIDER_ENABLED: Joi.boolean().truthy('true').falsy('false').default(false),
  MASARIFI_AI_ASSISTANT_ONLY: Joi.boolean().truthy('true').falsy('false').default(false),
  MASARIFI_ASSISTANT_AGENT_ENABLED: Joi.boolean().truthy('true').falsy('false').default(false),
  MASARIFI_ASSISTANT_AGENT_PUBLIC_ENABLED: Joi.boolean()
    .truthy('true')
    .falsy('false')
    .default(false),
  MASARIFI_ASSISTANT_AGENT_OWNER_ID: Joi.string()
    .pattern(/^user_[A-Za-z0-9]+$/)
    .optional(),
  MASARIFI_VOICE_ANALYSIS_ONLY: Joi.boolean().truthy('true').falsy('false').default(false),
  MASARIFI_MOBILE_AUTOMATION_ENABLED: Joi.boolean().truthy('true').falsy('false').default(false),
  MASARIFI_RETURN_REMINDERS_ENABLED: Joi.boolean().truthy('true').falsy('false').default(false),
  MASARIFI_FINANCE_DIAGNOSTICS_ENABLED: Joi.boolean().truthy('true').falsy('false').default(false),
  MASARIFI_STAGING_PRIVACY_OWNER_ID: Joi.string()
    .pattern(/^user_[A-Za-z0-9]+$/)
    .optional(),
  MASARIFI_STAGING_SELF_DELETION_OWNER_ID: Joi.string()
    .pattern(/^user_[A-Za-z0-9]+$/)
    .optional(),
  MASARIFI_STAGING_SELF_DELETION_ENABLED: Joi.boolean()
    .truthy('true')
    .falsy('false')
    .default(false),
  MASARIFI_STAGING_VOICE_EPOCH_ID: Joi.string()
    .guid({ version: ['uuidv4'] })
    .optional(),
  MASARIFI_AI_WORKER_POLL_MS: Joi.number().integer().min(100).max(10_000).default(500),
  MASARIFI_STAGING_VOICE_CONTINUOUS: Joi.boolean().truthy('true').falsy('false').default(false),
  MASARIFI_STAGING_VOICE_DEV_OWNER_ID: Joi.string()
    .pattern(/^[A-Za-z0-9_]{1,128}$/)
    .optional(),
  MASARIFI_STAGING_PLANNING_REPAIR_OWNER_ID: Joi.string()
    .pattern(/^user_[A-Za-z0-9]+$/)
    .optional(),
  MASARIFI_AI_JOB_BATCH_SIZE: Joi.number().integer().min(1).max(25).default(25),
  MASARIFI_AI_TRAFFIC_MODE: Joi.string().valid('off', 'shadow', 'enforce').default('off'),
  MASARIFI_AI_TRUSTED_PROXY_IP: Joi.string().ip({ cidr: 'forbidden' }).optional(),
  MASARIFI_AI_LEASE_SECONDS: Joi.number().integer().min(10).max(300).default(120),
  MASARIFI_AI_MAX_CONCURRENCY: Joi.number().integer().min(1).max(16).default(4),
  MASARIFI_AI_SIGNED_UPLOAD_SECONDS: Joi.number().integer().min(60).max(900).default(300),
  EMAIL_SMTP_HOST: Joi.string().trim().hostname().max(253).optional(),
  EMAIL_SMTP_PORT: Joi.number().integer().min(1).max(65_535).optional(),
  EMAIL_SMTP_USERNAME: Joi.string().trim().min(1).max(256).optional(),
  EMAIL_SMTP_PASSWORD: Joi.string().min(1).max(4_096).optional(),
  EMAIL_FROM: Joi.string()
    .trim()
    .email({ tlds: { allow: false } })
    .max(320)
    .optional(),
  EMAIL_DELIVERY_WEBHOOK_SECRET: Joi.string().min(32).max(512).optional(),
  MASARIFI_EMAIL_SMTP_CONNECTION_TIMEOUT_MS: Joi.number()
    .integer()
    .min(250)
    .max(30_000)
    .default(5_000),
  MASARIFI_EMAIL_SMTP_SOCKET_TIMEOUT_MS: Joi.number()
    .integer()
    .min(500)
    .max(60_000)
    .default(10_000),
  MASARIFI_REPORT_BATCH_SIZE: Joi.number().integer().min(1).max(100).default(25),
  MASARIFI_REPORT_POLL_MS: Joi.number().integer().min(100).max(10_000).default(500),
  MASARIFI_REPORT_LEASE_SECONDS: Joi.number().integer().min(10).max(300).default(120),
  MASARIFI_REPORT_MAX_ATTEMPTS: Joi.number().integer().min(1).max(20).default(5),
  MASARIFI_REPORT_MAX_ROWS: Joi.number().integer().min(1).max(1_000_000).default(100_000),
  MASARIFI_REPORT_MAX_BYTES: Joi.number()
    .integer()
    .min(1_048_576)
    .max(1_073_741_824)
    .default(52_428_800),
  MASARIFI_REPORT_RETENTION_HOURS: Joi.number().integer().min(1).max(168).default(24),
  MASARIFI_REPORT_SIGNED_URL_SECONDS: Joi.number().integer().min(60).max(900).default(300),
  MASARIFI_NOTIFICATION_BATCH_SIZE: Joi.number().integer().min(1).max(100).default(100),
  MASARIFI_CAMPAIGN_BATCH_SIZE: Joi.number().integer().min(1).max(500).default(500),
  MASARIFI_ATTACHMENT_SCAN_BATCH_SIZE: Joi.number().integer().min(1).max(25).default(25),
  MASARIFI_NOTIFICATION_MAX_ATTEMPTS: Joi.number().integer().min(1).max(20).default(5),
  MASARIFI_SUPPORT_REOPEN_HOURS: Joi.number().integer().min(1).max(720).default(168),
  MASARIFI_CAMPAIGN_APPROVAL_THRESHOLD: Joi.number()
    .integer()
    .min(1)
    .max(1_000_000)
    .default(10_000),
  MASARIFI_SUPPORT_ATTACHMENT_MAX_BYTES: Joi.number()
    .integer()
    .min(1)
    .max(10_485_760)
    .default(10_485_760),
  MASARIFI_SUPPORT_SIGNED_URL_SECONDS: Joi.number().integer().min(30).max(900).default(300),
  MASARIFI_ENGAGEMENT_PROVIDER_MODE: Joi.string()
    .valid('disabled', 'deterministic', 'live')
    .default('disabled'),
  MASARIFI_EXPO_STANDARD_PUSH: Joi.boolean().default(false),
  MASARIFI_EXPO_ACCESS_TOKEN: Joi.string().min(16).max(4096).optional(),
  MASARIFI_APNS_TEAM_ID: Joi.string()
    .pattern(/^[A-Z0-9]{10}$/)
    .optional(),
  MASARIFI_APNS_KEY_ID: Joi.string()
    .pattern(/^[A-Z0-9]{10}$/)
    .optional(),
  MASARIFI_APNS_PRIVATE_KEY: Joi.string().min(64).max(16_384).optional(),
  MASARIFI_APNS_BUNDLE_ID: Joi.string()
    .pattern(/^[A-Za-z0-9.-]{3,255}$/)
    .optional(),
  MASARIFI_FCM_ACCESS_TOKEN: Joi.string().min(16).max(4096).optional(),
  MASARIFI_FCM_PROJECT_ID: Joi.string()
    .pattern(/^[a-z][a-z0-9-]{4,62}$/)
    .optional(),
  MASARIFI_CLAMAV_HOST: Joi.string().hostname().max(253).optional(),
  MASARIFI_CLAMAV_PORT: Joi.number().integer().min(1).max(65_535).default(3310),
}).unknown(true);

const requiredByProcess: Record<ProcessKind, readonly (keyof PlatformEnvironment)[]> = {
  api: [
    'MASARIFI_SYNC_CURSOR_KEY',
    'CLERK_PUBLISHABLE_KEY',
    'CLERK_SECRET_KEY',
    'CLERK_INSTANCE_DOMAIN',
    'CLERK_AUTHORIZED_PARTIES',
    'CLERK_WEBHOOK_SIGNING_SECRET',
    'MASARIFI_PUSH_TOKEN_HASH_KEY',
    'MASARIFI_PUSH_TOKEN_ENCRYPTION_KEYS',
    'MASARIFI_ADMIN_INVITATION_REDIRECT_URL',
    'MASARIFI_SECURITY_IP_HASH_KEYS',
    'MASARIFI_EXPORT_RETENTION_HOURS',
    'MASARIFI_EXPORT_SIGNED_URL_SECONDS',
    'MASARIFI_DELETION_COOLING_OFF_HOURS',
  ],
  worker: [
    'CLERK_SECRET_KEY',
    'MASARIFI_PUSH_TOKEN_HASH_KEY',
    'MASARIFI_PUSH_TOKEN_ENCRYPTION_KEYS',
    'MASARIFI_SECURITY_IP_HASH_KEYS',
    'MASARIFI_EXPORT_MAX_BYTES',
    'MASARIFI_EXPORT_MAX_ENTRIES',
    'MASARIFI_EXPORT_RETENTION_HOURS',
    'MASARIFI_DELETION_COOLING_OFF_HOURS',
    'MASARIFI_SECURITY_WORKER_POLL_MS',
    'MASARIFI_SECURITY_JOB_BATCH_SIZE',
    'MASARIFI_PRIVACY_HANDLER_MANIFEST',
    'EMAIL_SMTP_HOST',
    'EMAIL_SMTP_PORT',
    'EMAIL_SMTP_USERNAME',
    'EMAIL_SMTP_PASSWORD',
    'EMAIL_FROM',
  ],
  migration: [],
};

function invalidEnvironment(keys: readonly string[]): never {
  throw new Error(`Invalid environment variables: ${[...new Set(keys)].sort().join(', ')}`);
}

function validateIdentityEnvironment(environment: PlatformEnvironment): void {
  const missing = requiredByProcess[environment.MASARIFI_PROCESS_KIND].filter((key) => {
    const value = environment[key];
    return value === undefined || value === '';
  });
  if (environment.MASARIFI_PROCESS_KIND !== 'migration') {
    const storageKeys: (keyof PlatformEnvironment)[] =
      environment.MASARIFI_STORAGE_PROVIDER === 'filesystem'
        ? ['MASARIFI_STORAGE_URL', 'MASARIFI_STORAGE_SERVICE_KEY']
        : ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
    missing.push(...storageKeys.filter((key) => !environment[key]));
  }
  if (missing.length > 0) invalidEnvironment(missing);

  if (
    environment.MASARIFI_PRIVACY_DATABASE_URL &&
    (environment.MASARIFI_PROCESS_KIND !== 'api' ||
      environment.MASARIFI_DELETION_COOLING_OFF_HOURS !== 0)
  ) {
    invalidEnvironment(['MASARIFI_PRIVACY_DATABASE_URL']);
  }

  if (environment.MASARIFI_PROCESS_KIND === 'migration') return;

  if (
    environment.MASARIFI_PROCESS_KIND === 'api' &&
    environment.MASARIFI_DELETION_COOLING_OFF_HOURS === 0
  ) {
    const missingImmediate = [
      ...(!environment.MASARIFI_PRIVACY_DATABASE_URL ? ['MASARIFI_PRIVACY_DATABASE_URL'] : []),
      ...(!environment.MASARIFI_PRIVACY_HANDLER_MANIFEST
        ? ['MASARIFI_PRIVACY_HANDLER_MANIFEST']
        : []),
    ];
    if (missingImmediate.length) invalidEnvironment(missingImmediate);
  }

  const expectedKeyEnvironment = environment.NODE_ENV === 'production' ? 'live' : 'test';
  const mismatched: string[] = [];
  if (
    environment.CLERK_SECRET_KEY &&
    !environment.CLERK_SECRET_KEY.startsWith(`sk_${expectedKeyEnvironment}_`)
  ) {
    mismatched.push('CLERK_SECRET_KEY');
  }
  if (
    environment.CLERK_PUBLISHABLE_KEY &&
    !environment.CLERK_PUBLISHABLE_KEY.startsWith(`pk_${expectedKeyEnvironment}_`)
  ) {
    mismatched.push('CLERK_PUBLISHABLE_KEY');
  }
  if (mismatched.length > 0) invalidEnvironment(mismatched);

  if (
    environment.MASARIFI_PROCESS_KIND === 'api' &&
    environment.NODE_ENV !== 'test' &&
    environment.CLERK_AUTHORIZED_PARTIES?.length === 0
  ) {
    invalidEnvironment(['CLERK_AUTHORIZED_PARTIES']);
  }
  if (
    environment.NODE_ENV === 'production' &&
    environment.CLERK_AUTHORIZED_PARTIES?.some(
      (party) => !party.startsWith('https://') || /localhost|127\.0\.0\.1/i.test(party),
    )
  ) {
    invalidEnvironment(['CLERK_AUTHORIZED_PARTIES']);
  }

  const hashKey = environment.MASARIFI_PUSH_TOKEN_HASH_KEY
    ? decodedKey(environment.MASARIFI_PUSH_TOKEN_HASH_KEY)
    : undefined;
  if (!hashKey) invalidEnvironment(['MASARIFI_PUSH_TOKEN_HASH_KEY']);
  if (
    environment.MASARIFI_PROCESS_KIND === 'api' &&
    (!environment.MASARIFI_SYNC_CURSOR_KEY ||
      !decodedKey(environment.MASARIFI_SYNC_CURSOR_KEY) ||
      environment.MASARIFI_SYNC_CURSOR_KEY === environment.MASARIFI_PUSH_TOKEN_HASH_KEY)
  )
    invalidEnvironment(['MASARIFI_SYNC_CURSOR_KEY']);

  const entries = environment.MASARIFI_PUSH_TOKEN_ENCRYPTION_KEYS?.split(',') ?? [];
  const ids = new Set<string>();
  const encryptionKeys: Buffer[] = [];
  for (const entry of entries) {
    const separator = entry.indexOf(':');
    const id = separator > 0 ? entry.slice(0, separator) : '';
    const key = separator > 0 ? decodedKey(entry.slice(separator + 1)) : undefined;
    if (!safeKeyId.test(id) || ids.has(id) || !key) {
      invalidEnvironment(['MASARIFI_PUSH_TOKEN_ENCRYPTION_KEYS']);
    }
    ids.add(id);
    encryptionKeys.push(key);
  }
  if (entries.length < 1 || entries.length > 3) {
    invalidEnvironment(['MASARIFI_PUSH_TOKEN_ENCRYPTION_KEYS']);
  }
  if (encryptionKeys.some((key) => key.equals(hashKey))) {
    invalidEnvironment(['MASARIFI_PUSH_TOKEN_ENCRYPTION_KEYS']);
  }
}

export function validateEnvironment(input: Record<string, unknown>): PlatformEnvironment {
  const processKind = input.MASARIFI_PROCESS_KIND;
  if (input.MASARIFI_SYNC_COMMAND_DATABASE_URL !== undefined && processKind !== 'worker')
    invalidEnvironment(['MASARIFI_SYNC_COMMAND_DATABASE_URL']);
  if (input.MASARIFI_OPERATIONS_JOB_KEYS !== undefined && processKind !== 'worker')
    invalidEnvironment(['MASARIFI_OPERATIONS_JOB_KEYS']);
  if (processKind === 'migration' && input.SUPABASE_SERVICE_ROLE_KEY !== undefined) {
    invalidEnvironment(['SUPABASE_SERVICE_ROLE_KEY']);
  }
  if (processKind === 'worker' && input.MASARIFI_ADMIN_ROUTES_ENABLED !== undefined) {
    invalidEnvironment(['MASARIFI_ADMIN_ROUTES_ENABLED']);
  }
  if (processKind !== 'worker' && input.OPENROUTER_API_KEY !== undefined) {
    invalidEnvironment(['OPENROUTER_API_KEY']);
  }
  const smtpKeys = [
    'EMAIL_SMTP_HOST',
    'EMAIL_SMTP_PORT',
    'EMAIL_SMTP_USERNAME',
    'EMAIL_SMTP_PASSWORD',
    'EMAIL_FROM',
  ] as const;
  const misplacedSmtpKeys =
    processKind === 'worker' ? [] : smtpKeys.filter((key) => input[key] !== undefined);
  if (misplacedSmtpKeys.length > 0) invalidEnvironment(misplacedSmtpKeys);
  if (processKind !== 'api' && input.EMAIL_DELIVERY_WEBHOOK_SECRET !== undefined) {
    invalidEnvironment(['EMAIL_DELIVERY_WEBHOOK_SECRET']);
  }
  const engagementSecrets = [
    'MASARIFI_EXPO_ACCESS_TOKEN',
    'MASARIFI_APNS_TEAM_ID',
    'MASARIFI_APNS_KEY_ID',
    'MASARIFI_APNS_PRIVATE_KEY',
    'MASARIFI_APNS_BUNDLE_ID',
    'MASARIFI_FCM_ACCESS_TOKEN',
    'MASARIFI_FCM_PROJECT_ID',
    'MASARIFI_CLAMAV_HOST',
  ] as const;
  if (processKind !== 'worker') {
    const misplaced = engagementSecrets.filter((key) => input[key] !== undefined);
    if (misplaced.length > 0) invalidEnvironment(misplaced);
  }
  if (
    processKind === 'worker' &&
    (input.MASARIFI_AI_PROVIDER_ENABLED === true ||
      input.MASARIFI_AI_PROVIDER_ENABLED === 'true') &&
    !input.OPENROUTER_API_KEY
  ) {
    invalidEnvironment(['OPENROUTER_API_KEY']);
  }
  const unknownApplicationKeys = Object.keys(input).filter(
    (key) =>
      key.startsWith('MASARIFI_') &&
      !applicationKeys.has(key) &&
      !(input.NODE_ENV === 'test' && testHarnessKeys.has(key)),
  );
  if (unknownApplicationKeys.length > 0) {
    throw new Error(`Invalid environment variables: ${unknownApplicationKeys.sort().join(', ')}`);
  }

  const result: Joi.ValidationResult<PlatformEnvironment> = schema.validate(input, {
    abortEarly: false,
    convert: true,
    stripUnknown: false,
  });
  const error = result.error;
  const value: unknown = result.value;
  if (error) {
    const keys = [
      ...new Set(error.details.map((detail) => String(detail.path[0] ?? 'environment'))),
    ]
      .sort()
      .join(', ');
    throw new Error(`Invalid environment variables: ${keys}`);
  }

  const environment = value as PlatformEnvironment;
  if (environment.MASARIFI_STORAGE_PROVIDER === 'filesystem') {
    if (!isProjectRuntimeEnvironment(environment) || environment.SUPABASE_SERVICE_ROLE_KEY) {
      invalidEnvironment(['MASARIFI_RUNTIME_SCOPE', 'MASARIFI_STORAGE_PROVIDER']);
    }
  } else if (
    environment.MASARIFI_RUNTIME_SCOPE === 'project-server' ||
    environment.MASARIFI_STORAGE_URL ||
    environment.MASARIFI_STORAGE_SERVICE_KEY
  ) {
    invalidEnvironment(['MASARIFI_RUNTIME_SCOPE', 'MASARIFI_STORAGE_PROVIDER']);
  }
  if (processKind === 'migration' && environment.MASARIFI_STORAGE_SERVICE_KEY)
    invalidEnvironment(['MASARIFI_STORAGE_SERVICE_KEY']);
  if (
    environment.MASARIFI_STAGING_SELF_DELETION_ENABLED &&
    (environment.MASARIFI_PROCESS_KIND !== 'api' ||
      !isProjectRuntimeEnvironment(environment) ||
      environment.MASARIFI_DELETION_COOLING_OFF_HOURS !== 0 ||
      environment.MASARIFI_STAGING_SELF_DELETION_OWNER_ID)
  )
    invalidEnvironment(['MASARIFI_STAGING_SELF_DELETION_ENABLED']);
  if (
    environment.MASARIFI_STAGING_SELF_DELETION_OWNER_ID &&
    (environment.MASARIFI_PROCESS_KIND !== 'api' ||
      !isProjectRuntimeEnvironment(environment) ||
      environment.MASARIFI_DELETION_COOLING_OFF_HOURS !== 0)
  )
    invalidEnvironment(['MASARIFI_STAGING_SELF_DELETION_OWNER_ID']);
  if (
    environment.MASARIFI_STAGING_PLANNING_REPAIR_OWNER_ID &&
    (environment.MASARIFI_PROCESS_KIND !== 'api' || !isProjectRuntimeEnvironment(environment))
  )
    invalidEnvironment(['MASARIFI_STAGING_PLANNING_REPAIR_OWNER_ID']);
  if (
    environment.MASARIFI_STAGING_PRIVACY_OWNER_ID &&
    (environment.MASARIFI_PROCESS_KIND !== 'worker' || !isProjectRuntimeEnvironment(environment))
  )
    invalidEnvironment(['MASARIFI_STAGING_PRIVACY_OWNER_ID']);
  if (environment.MASARIFI_STAGING_VOICE_CONTINUOUS && !environment.MASARIFI_STAGING_VOICE_EPOCH_ID)
    invalidEnvironment(['MASARIFI_STAGING_VOICE_CONTINUOUS']);
  if (
    environment.MASARIFI_STAGING_VOICE_DEV_OWNER_ID &&
    (environment.MASARIFI_PROCESS_KIND !== 'api' ||
      !environment.MASARIFI_VOICE_ANALYSIS_ONLY ||
      !isProjectRuntimeEnvironment(environment))
  )
    invalidEnvironment(['MASARIFI_STAGING_VOICE_DEV_OWNER_ID']);
  if (
    environment.MASARIFI_AI_ASSISTANT_ONLY &&
    (environment.MASARIFI_VOICE_ANALYSIS_ONLY || environment.MASARIFI_STAGING_VOICE_EPOCH_ID)
  )
    invalidEnvironment(['MASARIFI_AI_ASSISTANT_ONLY']);
  if (
    environment.MASARIFI_STAGING_VOICE_EPOCH_ID &&
    (environment.MASARIFI_PROCESS_KIND !== 'worker' ||
      environment.MASARIFI_VOICE_ANALYSIS_ONLY ||
      !isProjectRuntimeEnvironment(environment))
  ) {
    invalidEnvironment(['MASARIFI_STAGING_VOICE_EPOCH_ID']);
  }
  if (environment.MASARIFI_VOICE_ANALYSIS_ONLY && !isProjectRuntimeEnvironment(environment)) {
    invalidEnvironment(['MASARIFI_VOICE_ANALYSIS_ONLY']);
  }
  if (
    environment.NODE_ENV === 'production' &&
    environment.MASARIFI_ENGAGEMENT_PROVIDER_MODE === 'deterministic'
  ) {
    invalidEnvironment(['MASARIFI_ENGAGEMENT_PROVIDER_MODE']);
  }
  if (environment.MASARIFI_ADMIN_INVITATION_REDIRECT_URL) {
    const redirect = new URL(environment.MASARIFI_ADMIN_INVITATION_REDIRECT_URL);
    const localHttp =
      environment.NODE_ENV !== 'production' &&
      redirect.protocol === 'http:' &&
      /^(localhost|127\.0\.0\.1)$/.test(redirect.hostname);
    if (
      (redirect.protocol !== 'https:' && !localHttp) ||
      redirect.username ||
      redirect.password ||
      redirect.pathname === '/'
    ) {
      invalidEnvironment(['MASARIFI_ADMIN_INVITATION_REDIRECT_URL']);
    }
  }
  if (
    environment.MASARIFI_OUTBOX_RETRY_MAX_SECONDS < environment.MASARIFI_OUTBOX_RETRY_BASE_SECONDS
  ) {
    throw new Error(
      'Invalid environment variables: MASARIFI_OUTBOX_RETRY_BASE_SECONDS, MASARIFI_OUTBOX_RETRY_MAX_SECONDS',
    );
  }
  if (environment.MASARIFI_SYNC_RETRY_MAX_SECONDS < environment.MASARIFI_SYNC_RETRY_BASE_SECONDS) {
    throw new Error(
      'Invalid environment variables: MASARIFI_SYNC_RETRY_BASE_SECONDS, MASARIFI_SYNC_RETRY_MAX_SECONDS',
    );
  }
  if (environment.NODE_ENV === 'production' && environment.MASARIFI_LOG_LEVEL === 'debug') {
    throw new Error('Invalid environment variables: MASARIFI_LOG_LEVEL');
  }
  if (environment.NODE_ENV === 'production') {
    const invalidOrigin = environment.MASARIFI_CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
      .some(
        (origin) =>
          origin === '*' ||
          !origin.startsWith('https://') ||
          /localhost|127\.0\.0\.1/i.test(origin),
      );
    if (invalidOrigin) throw new Error('Invalid environment variables: MASARIFI_CORS_ORIGINS');
    if (environment.SUPABASE_URL?.startsWith('http://')) invalidEnvironment(['SUPABASE_URL']);
  }

  validateIdentityEnvironment(environment);

  if (
    (environment.MASARIFI_ASSISTANT_AGENT_ENABLED &&
      !environment.MASARIFI_ASSISTANT_AGENT_OWNER_ID) ||
    ((environment.MASARIFI_ASSISTANT_AGENT_ENABLED ||
      environment.MASARIFI_ASSISTANT_AGENT_PUBLIC_ENABLED) &&
      !isProjectRuntimeEnvironment(environment))
  ) {
    invalidEnvironment(['MASARIFI_ASSISTANT_AGENT_ENABLED']);
  }

  return environment;
}
