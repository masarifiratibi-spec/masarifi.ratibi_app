import type { ReviewItem } from '@/domain/automatic-tracking';
import type {
  AutomaticTrackingService,
  TrackingPage
} from '@/services/contracts/automatic-tracking-service';

import { TrackingError } from '@/services/contracts/automatic-tracking-service';

export async function listPendingReviews(ports: {
  allowPartial?: boolean;
  list: AutomaticTrackingService['listReviewItems'];
  assertCurrent(): void;
}): Promise<TrackingPage<ReviewItem>> {
  const reviews = new Map<string, ReviewItem>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    ports.assertCurrent();
    let page: TrackingPage<ReviewItem>;
    try {
      page = await ports.list({ status: 'pending', pageSize: 100, cursor });
    } catch (error) {
      ports.assertCurrent();
      const unavailable =
        (error instanceof TrackingError && ['offline', 'unknown'].includes(error.code)) ||
        (error instanceof TypeError && /network request failed|failed to fetch/i.test(error.message));
      if (!ports.allowPartial || !cursor || !reviews.size || !unavailable) throw error;
      // Preserve the continuation so the queue never presents a partial count as final.
      return { items: [...reviews.values()], nextCursor: cursor, total: reviews.size };
    }
    ports.assertCurrent();
    for (const review of page.items)
      if (review.status === 'pending') reviews.set(review.id, review);
    cursor = page.nextCursor;
    if (cursor && cursors.has(cursor))
      throw Error('review_cursor_loop');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return {
    items: [...reviews.values()],
    nextCursor: null,
    total: reviews.size
  };
}
