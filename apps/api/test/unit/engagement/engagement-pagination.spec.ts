import { validateEngagementCommand } from '../../../src/engagement/engagement.dto';
import { EngagementRepository } from '../../../src/engagement/engagement.repository';
import type { PoolService } from '../../../src/platform/database/pool.service';
import type { PlatformConfigService } from '../../../src/platform/config/platform-config.service';

const principal = { userId: 'user-1', sessionId: 'session-1', factorAgeSeconds: 0 };

test('filters notification category and exact type before cursor pagination', async () => {
  const firstId = '20000000-0000-4000-8000-000000000002';
  const secondId = '10000000-0000-4000-8000-000000000001';
  const at = '2026-09-05T07:00:00.000Z';
  let listCalls = 0;
  let secondValues: unknown[] | undefined;
  let listSql = '';
  const query = jest.fn((sql: string, values?: unknown[]) => {
    if (
      sql.includes('from public.notification_events where user_id') &&
      !sql.includes('count(*)')
    ) {
      listCalls += 1;
      listSql = sql;
      if (listCalls === 2) secondValues = values;
      return Promise.resolve({
        rows:
          listCalls === 1
            ? [
                { value: { id: firstId }, sort_at: at, sort_id: firstId },
                { value: { id: secondId }, sort_at: at, sort_id: secondId },
              ]
            : [{ value: { id: secondId }, sort_at: at, sort_id: secondId }],
      });
    }
    if (sql.includes('count(*)')) return Promise.resolve({ rows: [{ count: '2' }] });
    return Promise.resolve({ rows: [] });
  });
  const pool = {
    withClient: <T>(run: (client: { query: typeof query }) => Promise<T>) => run({ query }),
  };
  const repository = new EngagementRepository(
    pool as unknown as PoolService,
    { getRequired: () => false } as unknown as PlatformConfigService,
  );

  const filter = { limit: 1, category: 'transaction', type: 'transaction.created' };
  const first = (await repository.execute(principal, {
    operation: 'listNotifications',
    query: filter,
    requestId: 'r1',
  })) as { nextCursor: string; items: unknown[]; unreadCount: number };
  expect(first).toMatchObject({ items: [{ id: firstId }], unreadCount: 2 });
  await repository.execute(
    principal,
    validateEngagementCommand({
      operation: 'listNotifications',
      query: { ...filter, cursor: first.nextCursor },
      requestId: 'r2',
    }),
  );
  expect(secondValues).toEqual([
    'user-1',
    at,
    firstId,
    'transaction.created',
    null,
    'transaction',
    2,
  ]);
  expect(listSql).toContain('type=$4');
  expect(listSql).toMatch(
    /split_part\(type,'\.',1\) in \('transaction','transfer','balance'\).*order by created_at desc,id desc limit \$7/su,
  );
});

test('only accepts the supported notification category on the notification list', () => {
  expect(() =>
    validateEngagementCommand({
      operation: 'listNotifications',
      query: { category: 'transaction' },
      requestId: 'r1',
    }),
  ).not.toThrow();
  expect(() =>
    validateEngagementCommand({
      operation: 'listNotifications',
      query: { category: 'unknown' },
      requestId: 'r1',
    }),
  ).toThrow('ENGAGEMENT_INPUT_INVALID');
  expect(() =>
    validateEngagementCommand({
      operation: 'listPublishedContent',
      query: { locale: 'en', category: 'transaction' },
      requestId: 'r1',
    }),
  ).toThrow('ENGAGEMENT_INPUT_INVALID');
});
