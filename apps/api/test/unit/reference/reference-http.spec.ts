import { createHash } from 'node:crypto';
import type { Response } from 'express';

import { ReferenceController } from '../../../src/reference/reference.controller';
import { safeError } from '../../../src/platform/http/safe-exception.filter';

describe('reference HTTP contract', () => {
  it('sets a canonical ETag and returns no body for a match', async () => {
    const payload = [{ code: 'SAR', name: 'Saudi Riyal', minorUnit: 2, version: 1 }];
    const service = { execute: jest.fn().mockResolvedValue(payload) };
    const controller = new ReferenceController(service as never);
    const etag = `"${createHash('sha256').update(JSON.stringify(payload)).digest('hex')}"`;
    const setHeader = jest.fn(),
      status = jest.fn().mockReturnThis();
    const response = {
      setHeader,
      status,
    } as unknown as Response;
    const request = {
      clerkPrincipal: { userId: 'user_1', sessionId: 's', factorAgeSeconds: 0 },
      requestId: 'request-1',
    } as never;
    await expect(
      controller.execute({
        operation: 'listCurrencies',
        request,
        body: {},
        query: {},
        params: {},
        ifNoneMatch: etag,
        response,
      }),
    ).resolves.toBeUndefined();
    expect(setHeader).toHaveBeenCalledWith('ETag', etag);
    expect(status).toHaveBeenCalledWith(304);
  });

  const account = { id: 'card-id', reminderLeadDays: 5 };
  const legacy = { id: account.id };
  it.each([
    [
      'listAccounts',
      { items: [account], nextCursor: 'next' },
      { items: [legacy], nextCursor: 'next' },
    ],
    [
      'createAccount',
      { account, openingTransactionId: 'opening' },
      { account: legacy, openingTransactionId: 'opening' },
    ],
    ['getAccount', account, legacy],
    ['updateAccount', account, legacy],
    ['restoreAccount', account, legacy],
    ['closeAccount', account, legacy],
  ] as const)(
    'negotiates %s after reading the canonical response',
    async (operation, canonical, original) => {
      const service = { execute: jest.fn().mockResolvedValue(canonical) };
      const controller = new ReferenceController(service as never);
      const vary = jest.fn();
      const read = (version?: string) =>
        controller.execute({
          operation,
          request: {
            clerkPrincipal: {},
            get: (name: string) => (name === 'X-Account-Response-Version' ? version : undefined),
          } as never,
          body: {},
          query: {},
          params: {},
          response: { vary } as unknown as Response,
        });
      await expect(read()).resolves.toEqual(original);
      await expect(read('2')).resolves.toEqual(canonical);
      await expect(read('1')).resolves.toEqual(original);
      expect(vary).toHaveBeenCalledWith('X-Account-Response-Version');
    },
  );

  it.each([
    [409, 'ACCOUNT_CURRENCY_LOCKED'],
    [409, 'LEDGER_NOT_AVAILABLE'],
    [404, 'FX_UNAVAILABLE'],
    [409, 'CATEGORY_CYCLE'],
    [409, 'CATEGORY_USAGE_CHANGED'],
    [400, 'IDEMPOTENCY_KEY_REQUIRED'],
  ])('keeps %s %s in the safe allowlist', (status, code) => {
    expect(safeError(status, 'request-1', [], code)).toMatchObject({
      code,
      requestId: 'request-1',
    });
  });
});
