import { isProjectRuntimeEnvironment } from '../config/runtime-scope';
import {
  ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';

import { LEDGER_METRICS, recordPlatformMetric } from '../observability/platform-metrics';
import { normalizeRequestId } from './request-id.middleware';
import { workerErrorFields } from '../observability/worker-error';

const errors: Record<number, { code: string; message: string }> = {
  [HttpStatus.BAD_REQUEST]: {
    code: 'VALIDATION_FAILED',
    message: 'Request validation failed',
  },
  [HttpStatus.UNAUTHORIZED]: { code: 'UNAUTHORIZED', message: 'Unauthorized' },
  [HttpStatus.FORBIDDEN]: { code: 'FORBIDDEN', message: 'Forbidden' },
  [HttpStatus.NOT_FOUND]: { code: 'NOT_FOUND', message: 'Not found' },
  [HttpStatus.REQUEST_TIMEOUT]: {
    code: 'REQUEST_TIMEOUT',
    message: 'Request timed out',
  },
  [HttpStatus.PAYLOAD_TOO_LARGE]: {
    code: 'PAYLOAD_TOO_LARGE',
    message: 'Payload too large',
  },
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: {
    code: 'UNSUPPORTED_MEDIA_TYPE',
    message: 'Unsupported media type',
  },
  [HttpStatus.TOO_MANY_REQUESTS]: {
    code: 'RATE_LIMITED',
    message: 'Too many requests',
  },
  [HttpStatus.SERVICE_UNAVAILABLE]: {
    code: 'SERVICE_UNAVAILABLE',
    message: 'Service unavailable',
  },
};

const domainErrors: Record<string, { status: number; message: string }> = {
  AUTH_TOKEN_INVALID: { status: 401, message: 'Authentication token is invalid' },
  PROFILE_INACTIVE: { status: 403, message: 'Profile is inactive' },
  PROFILE_SYNC_UNAVAILABLE: {
    status: 503,
    message: 'Profile synchronization is unavailable',
  },
  FINANCIAL_CLIENT_UPDATE_REQUIRED: {
    status: 426,
    message: 'Update your app to write after a financial reset',
  },
  FINANCIAL_GENERATION_STALE: {
    status: 409,
    message: 'Refresh financial data or update the app before writing',
  },
  FINANCIAL_CAPTURE_BEFORE_RESET: {
    status: 409,
    message: 'This capture predates the financial reset',
  },
  FINANCIAL_RESET_ACTIVE_HOLD: {
    status: 409,
    message: 'Financial data is subject to a retention hold',
  },
  FINANCIAL_RESET_WORK_BUSY: { status: 409, message: 'Financial work is still completing' },
  FINANCIAL_RESET_CLEANUP_PENDING: {
    status: 409,
    message: 'Previous reset cleanup is still in progress',
  },
  VERSION_CONFLICT: { status: 409, message: 'Resource version conflict' },
  INVALID_CURSOR: { status: 400, message: 'Cursor is invalid' },
  RECENT_AUTH_REQUIRED: { status: 403, message: 'Recent authentication is required' },
  APPLE_AUTHORIZATION_REQUIRED: {
    status: 409,
    message: 'Confirm the linked Apple account on iPhone',
  },
  DEVICE_NOT_FOUND: { status: 404, message: 'Device not found' },
  PUSH_TOKEN_CONFLICT: { status: 409, message: 'Push token is already registered' },
  PROVIDER_UNAVAILABLE: { status: 503, message: 'Provider is unavailable' },
  INVALID_WEBHOOK: { status: 400, message: 'Webhook payload is invalid' },
  WEBHOOK_SIGNATURE_INVALID: { status: 401, message: 'Webhook signature is invalid' },
  WEBHOOK_EVENT_CONFLICT: {
    status: 409,
    message: 'Webhook event conflicts with an existing delivery',
  },
  INBOX_UNAVAILABLE: { status: 503, message: 'Webhook inbox is unavailable' },
  INVALID_CURRENCY: { status: 400, message: 'Currency is invalid' },
  CATEGORY_INVALID: { status: 409, message: 'Category is invalid' },
  CATEGORY_CYCLE: { status: 409, message: 'Category hierarchy would contain a cycle' },
  CATEGORY_USAGE_CHANGED: {
    status: 409,
    message: 'Category usage changed; review and retry the action',
  },
  ACCOUNT_CURRENCY_LOCKED: { status: 409, message: 'Account currency cannot be changed' },
  ACCOUNT_CLOSED: { status: 409, message: 'Account is closed' },
  DUPLICATE_RESOURCE: { status: 409, message: 'Resource already exists' },
  LEDGER_NOT_AVAILABLE: { status: 409, message: 'Ledger operation is not available' },
  FX_UNAVAILABLE: { status: 404, message: 'Exchange rate is unavailable' },
  IDEMPOTENCY_KEY_REQUIRED: { status: 400, message: 'Idempotency key is required' },
  LEDGER_RECEIPT_NOT_FOUND: { status: 404, message: 'Ledger receipt not found' },
  IDEMPOTENCY_KEY_REUSED: { status: 409, message: 'Idempotency key was already used' },
  IDEMPOTENCY_IN_PROGRESS: { status: 409, message: 'Idempotent request is in progress' },
  IDEMPOTENCY_REPLAY_UNAVAILABLE: {
    status: 503,
    message: 'Idempotency replay is unavailable',
  },
  ACCOUNT_NOT_POSTABLE: { status: 409, message: 'Account cannot accept this transaction' },
  TRACKING_ACCOUNT_BLOCKED: {
    status: 409,
    message: 'Automatic tracking is disabled for this account',
  },
  CURRENCY_MISMATCH: { status: 409, message: 'Currencies do not match' },
  AMOUNT_OUT_OF_RANGE: { status: 400, message: 'Amount is out of range' },
  TRANSACTION_NOT_EDITABLE: { status: 409, message: 'Transaction cannot be changed' },
  TRANSACTION_HAS_DEPENDENTS: { status: 409, message: 'Transaction has dependent records' },
  REVERSAL_EXISTS: { status: 409, message: 'Transaction was already reversed' },
  REFUND_EXCEEDS_AVAILABLE: {
    status: 409,
    message: 'Refund exceeds the available amount',
  },
  AMOUNT_BELOW_REFUNDED: {
    status: 409,
    message: 'Expense amount cannot be less than its confirmed refunds',
  },
  UNDO_EXPIRED: { status: 409, message: 'Undo window has expired' },
  LEDGER_BUSY: { status: 409, message: 'Ledger is busy' },
  LEDGER_UNAVAILABLE: { status: 503, message: 'Ledger is unavailable' },
  REFERENCE_UNAVAILABLE: { status: 503, message: 'Reference service is unavailable' },
  SYNC_CURSOR_INVALID: { status: 400, message: 'Sync cursor is invalid' },
  SYNC_CURSOR_AHEAD: { status: 409, message: 'Sync cursor is ahead of the server' },
  SYNC_CURSOR_EXPIRED: { status: 409, message: 'Sync cursor has expired' },
  SYNC_CURSOR_NOT_ISSUED: {
    status: 409,
    message: 'Sync cursor was not issued to this device',
  },
  SYNC_PAYLOAD_TOO_LARGE: { status: 413, message: 'Sync payload is too large' },
  SYNC_OPERATION_ID_REUSED: { status: 409, message: 'Sync operation ID was already used' },
  SYNC_MUTATION_NOT_FOUND: { status: 404, message: 'Sync mutation was not found' },
  SYNC_CONFLICT_NOT_FOUND: { status: 404, message: 'Sync conflict was not found' },
  SYNC_CONFLICT_ALREADY_RESOLVED: { status: 409, message: 'Sync conflict is already resolved' },
  PLANNING_NOT_FOUND: { status: 404, message: 'Planning resource was not found' },
  PLANNING_VERSION_CONFLICT: { status: 409, message: 'Planning resource version conflict' },
  PLANNING_LIFECYCLE_INVALID: {
    status: 409,
    message: 'Planning lifecycle transition is invalid',
  },
  PLANNING_CURRENCY_MISMATCH: { status: 409, message: 'Planning currencies do not match' },
  PLANNING_LEDGER_STATE_INVALID: { status: 409, message: 'Planning ledger state is invalid' },
  PLANNING_TRANSACTION_DUPLICATE: {
    status: 409,
    message: 'Planning transaction is already linked',
  },
  PLANNING_ALLOCATION_INVALID: { status: 409, message: 'Planning allocation is invalid' },
  PLANNING_PROGRESS_INSUFFICIENT: {
    status: 409,
    message: 'Planning progress is insufficient',
  },
  PLANNING_REVIEW_REQUIRED: { status: 409, message: 'Planning review is required' },
  PLANNING_RATE_LIMITED: { status: 409, message: 'Planning operation is rate limited' },
  TRACKING_VERSION_CONFLICT: { status: 409, message: 'Tracking preferences changed' },
  TRACKING_RULE_CONFLICT: { status: 409, message: 'Tracking rule changed' },
  REVIEW_VERSION_CONFLICT: { status: 409, message: 'Review item changed' },
  DUPLICATE_VERSION_CONFLICT: { status: 409, message: 'Duplicate candidate changed' },
  IMPORT_LEASE_STALE: { status: 409, message: 'Import lease is stale' },
  ADMIN_VERSION_CONFLICT: { status: 409, message: 'Admin resource changed' },
  UNSAFE_IMPORT: { status: 400, message: 'Import content is unsafe' },
  IMPORT_LIMIT_EXCEEDED: { status: 413, message: 'Import payload exceeds its limit' },
  TRACKING_STORAGE_UNAVAILABLE: { status: 503, message: 'Import storage is unavailable' },
  AI_CONSENT_REQUIRED: { status: 403, message: 'Assistant consent is required' },
  AI_CONSENT_POLICY_STALE: { status: 409, message: 'Assistant consent policy changed' },
  AI_EVIDENCE_INCOMPLETE: { status: 409, message: 'Assistant data is incomplete' },
  AI_CONTEXT_STALE: { status: 409, message: 'Assistant data needs refreshing' },
  AI_ACTION_CONFLICT: { status: 409, message: 'AI action changed' },
  AI_UNAVAILABLE: { status: 503, message: 'AI is unavailable' },
  VOICE_AUTOMATIC_UNAVAILABLE: { status: 503, message: 'Voice is unavailable' },
  AI_TEMPORARILY_UNAVAILABLE: { status: 503, message: 'AI is temporarily unavailable' },
  AI_TRAFFIC_LIMITED: { status: 429, message: 'Too many AI requests. Try again shortly' },
  AI_QUOTA_EXCEEDED: { status: 429, message: 'AI request quota is exhausted' },
  IMPORT_QUOTA_EXCEEDED: { status: 429, message: 'Import quota is exhausted' },
  REPORT_QUOTA_EXCEEDED: { status: 429, message: 'Report generation quota is exhausted' },
  AI_BUDGET_EXHAUSTED: { status: 429, message: 'AI budget is exhausted' },
};

type FieldError = { field: string; code: string; message: string };
type SafeError = {
  code: string;
  message: string;
  requestId: string;
  fieldErrors?: FieldError[];
  currentVersion?: number;
  limit?: number;
  used?: number;
  resetsAt?: string;
};

const safeField = /^[A-Za-z0-9_.-]{1,128}$/;
const safeCode = /^[A-Z][A-Z0-9_]{0,63}$/;
const safeMessage = /^[A-Za-z0-9 .,:'()_-]{1,256}$/;

function sanitizeFieldError(error: FieldError): FieldError {
  return safeField.test(error.field) && safeCode.test(error.code) && safeMessage.test(error.message)
    ? error
    : { field: 'request', code: 'INVALID', message: 'Invalid value' };
}

function staleFinancialGeneration(exception: unknown): boolean {
  return (
    exception instanceof Error &&
    exception.message === 'FINANCIAL_GENERATION_STALE' &&
    'code' in exception &&
    exception.code === '40001'
  );
}

function resetConflict(exception: unknown): string | undefined {
  if (!(exception instanceof Error) || !('code' in exception) || exception.code !== '55000')
    return undefined;
  return [
    'FINANCIAL_RESET_ACTIVE_HOLD',
    'FINANCIAL_RESET_WORK_BUSY',
    'FINANCIAL_RESET_CLEANUP_PENDING',
  ].includes(exception.message)
    ? exception.message
    : undefined;
}

function clientUpdateRequired(exception: unknown): boolean {
  if (exception instanceof HttpException) {
    const response = exception.getResponse();
    return (
      typeof response === 'object' &&
      'code' in response &&
      response.code === 'FINANCIAL_CLIENT_UPDATE_REQUIRED'
    );
  }
  return (
    exception instanceof Error &&
    exception.message === 'FINANCIAL_CLIENT_UPDATE_REQUIRED' &&
    'code' in exception &&
    exception.code === '40001'
  );
}

function exceptionStatus(exception: unknown): number {
  if (clientUpdateRequired(exception)) return 426;
  if (resetConflict(exception)) return 409;
  if (staleFinancialGeneration(exception)) return 409;
  if (exception instanceof HttpException) return exception.getStatus();
  if (typeof exception !== 'object' || exception === null || !('type' in exception)) return 500;
  const type = Reflect.get(exception, 'type');
  if (type === 'entity.too.large') return HttpStatus.PAYLOAD_TOO_LARGE;
  if (type === 'encoding.unsupported') return HttpStatus.UNSUPPORTED_MEDIA_TYPE;
  if (type === 'entity.parse.failed') return HttpStatus.BAD_REQUEST;
  return 500;
}

function exceptionDomainCode(exception: unknown, status: number): string | undefined {
  if (clientUpdateRequired(exception)) return 'FINANCIAL_CLIENT_UPDATE_REQUIRED';
  if (staleFinancialGeneration(exception)) return 'FINANCIAL_GENERATION_STALE';
  const reset = resetConflict(exception);
  if (reset) return reset;
  if (!(exception instanceof HttpException)) return undefined;
  const response = exception.getResponse();
  if (typeof response !== 'object' || !('code' in response)) return undefined;
  const code = (response as { code?: unknown }).code;
  return typeof code === 'string' && domainErrors[code]?.status === status ? code : undefined;
}

export function safeError(
  status: number,
  requestId?: string,
  fieldErrors: FieldError[] = [],
  domainCode?: string,
  metadata?: unknown,
): SafeError {
  const domain = domainCode === undefined ? undefined : domainErrors[domainCode];
  const mapped =
    domainCode !== undefined && domain !== undefined
      ? { code: domainCode, message: domain.message }
      : (errors[status] ?? {
          code: 'INTERNAL_ERROR',
          message: 'Internal server error',
        });
  const bounded = fieldErrors.slice(0, 50).map(sanitizeFieldError);
  const details =
    metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>) : {};
  const currentVersion = typeof metadata === 'number' ? metadata : details.currentVersion;
  const quotaMetadata =
    (domainCode === 'AI_QUOTA_EXCEEDED' || domainCode === 'AI_BUDGET_EXHAUSTED') &&
    typeof details.limit === 'number' &&
    Number.isSafeInteger(details.limit) &&
    details.limit >= 1 &&
    details.limit <= 1000 &&
    typeof details.used === 'number' &&
    Number.isSafeInteger(details.used) &&
    details.used >= details.limit &&
    typeof details.resetsAt === 'string' &&
    Number.isFinite(Date.parse(details.resetsAt))
      ? { limit: details.limit, used: details.used, resetsAt: details.resetsAt }
      : {};
  return {
    ...mapped,
    requestId: normalizeRequestId(requestId),
    ...(bounded.length > 0 ? { fieldErrors: bounded } : {}),
    ...((domainCode === 'VERSION_CONFLICT' ||
      domainCode === 'PLANNING_VERSION_CONFLICT' ||
      domainCode === 'AI_ACTION_CONFLICT' ||
      domainCode === 'AI_ADMIN_CONFLICT' ||
      domainCode === 'AI_CONVERSATION_CONFLICT') &&
    typeof currentVersion === 'number' &&
    Number.isSafeInteger(currentVersion) &&
    currentVersion >= 1
      ? { currentVersion }
      : {}),
    ...quotaMetadata,
  };
}

@Catch()
export class SafeExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ManualFinanceDiagnostics');
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { requestId?: string }>();
    const response = http.getResponse<Response>();
    const status = exceptionStatus(exception);
    const domainCode = exceptionDomainCode(exception, status);
    const domainResponse =
      exception instanceof HttpException && typeof exception.getResponse() === 'object'
        ? (exception.getResponse() as { currentVersion?: unknown; retryAfter?: unknown })
        : undefined;
    if (
      domainCode &&
      /^\/api\/v1\/(transactions(?:\/|$)|transfers(?:\/|$)|accounts\/[^/]+\/summary(?:\/|$))/.test(
        request.path,
      )
    )
      recordPlatformMetric(LEDGER_METRICS.error, 1, { reason: domainCode });
    const envelope = safeError(status, request.requestId, [], domainCode, domainResponse);
    if (status >= 500) {
      this.logger.error('http.failed', {
        context: 'Http',
        requestId: envelope.requestId,
        httpStatus: status,
        code: envelope.code,
        ...workerErrorFields(exception),
      });
    }
    if (
      process.env.MASARIFI_FINANCE_DIAGNOSTICS_ENABLED === 'true' &&
      isProjectRuntimeEnvironment(process.env) &&
      request.path === '/api/v1/transactions'
    ) {
      const operation = request.headers['idempotency-key'];
      this.logger.warn('manual.finance_rejected', {
        context: 'ManualFinanceDiagnostics',
        failureStage: 'api-rejection',
        httpStatus: status,
        code: envelope.code,
        requestId: envelope.requestId,
        ...(typeof operation === 'string' && /^[0-9a-f-]{36}$/i.test(operation)
          ? { resourceId: createHash('sha256').update(operation).digest('hex').slice(0, 16) }
          : {}),
      });
    }
    if (domainCode === 'AI_TRAFFIC_LIMITED') response.setHeader('X-Masarifi-AI-Limit', 'traffic');
    const retryAfter = domainResponse?.retryAfter;
    if (
      status === 429 &&
      typeof retryAfter === 'number' &&
      Number.isSafeInteger(retryAfter) &&
      retryAfter > 0
    ) {
      response.setHeader('Retry-After', String(retryAfter));
    }
    response.status(status).json(envelope);
  }
}
