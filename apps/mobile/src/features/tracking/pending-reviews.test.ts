import { TrackingError } from '@/services/contracts/automatic-tracking-service';
import { listPendingReviews } from './pending-reviews';
import type { ReviewItem } from '@/domain/automatic-tracking';
test('fetches pending reviews through every cursor so an older pending capture remains reachable', async () => {
  const seen: unknown[] = [];
  const reviews = await listPendingReviews({
    assertCurrent: () => {},
    list: async (query) => {
      seen.push(query);
      return query?.cursor
        ? {
            items: [{ id: 'older-pending', status: 'pending' } as ReviewItem],
            nextCursor: null,
            total: 1
          }
        : {
            items: Array.from(
              { length: 50 },
              (_, i) =>
                ({ id: `pending-${i}`, status: 'pending' }) as ReviewItem
            ),
            nextCursor: 'next-page',
            total: 50
          };
    }
  });
  expect(reviews.items).toHaveLength(51);
  expect(reviews.items[50].id).toBe('older-pending');
  expect(seen).toEqual([
    { status: 'pending', pageSize: 100, cursor: null },
    { status: 'pending', pageSize: 100, cursor: 'next-page' }
  ]);
});
test('keeps all 58 pending rows in order across overlapping pages', async () => {
  const rows = Array.from({ length: 58 }, (_, i) =>
    ({ id: String(i), status: 'pending' }) as ReviewItem
  );
  const result = await listPendingReviews({
    assertCurrent: () => {},
    list: async (query) => query?.cursor
      ? { items: rows.slice(49), nextCursor: null, total: 9 }
      : { items: rows.slice(0, 50), nextCursor: 'next', total: 50 }
  });
  expect(result.items).toEqual(rows);
  expect(result.total).toBe(58);
});

test('allows a retry after a later network failure without weakening the full iOS read or owner checks', async () => {
  const first = { id: 'first', status: 'pending' } as ReviewItem;
  let error = new TrackingError('offline');
  let current = true;
  const list = jest.fn(async (query?: { cursor?: string | null }) => {
    if (query?.cursor) throw error;
    return { items: [first], total: 1, nextCursor: 'second' };
  });
  const assertCurrent = () => {
    if (!current) throw Error('owner_changed');
  };
  const options = { list, assertCurrent, allowPartial: true };
  await expect(listPendingReviews(options)).resolves.toEqual({
    items: [first], total: 1, nextCursor: 'second'
  });
  await expect(listPendingReviews({ list, assertCurrent })).rejects.toBe(error);
  error = new TrackingError('permission_required');
  await expect(listPendingReviews(options)).rejects.toBe(error);
  list.mockImplementationOnce(async () => ({ items: [first], total: 1, nextCursor: 'second' }))
    .mockImplementationOnce(async () => {
      current = false;
      throw new TrackingError('offline');
    });
  await expect(listPendingReviews(options)).rejects.toThrow('owner_changed');
});

test('refuses pagination after the owner changes and rejects repeated cursors', async () => {
  let current = true;
  await expect(
    listPendingReviews({
      assertCurrent: () => {
        if (!current) throw Error('owner_changed');
      },
      list: async () => {
        current = false;
        return { items: [], nextCursor: 'next', total: 0 };
      }
    })
  ).rejects.toThrow('owner_changed');
  await expect(
    listPendingReviews({
      assertCurrent: () => {},
      list: async () => ({ items: [], nextCursor: 'same', total: 0 })
    })
  ).rejects.toThrow();
});
