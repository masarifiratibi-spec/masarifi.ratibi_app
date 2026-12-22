import { SmsImportQueue } from '@/storage/sms-import-queue';
import { captureTrackingAdmission } from '@/state/tracking-admission';

export async function androidTrackingReviews(ownerId: string, dismissId?: string) {
  const check = captureTrackingAdmission(ownerId);
  const queue = new SmsImportQueue();
  const state = dismissId === undefined
    ? await queue.load(ownerId)
    : await queue.dismissLocalReview(ownerId, dismissId);
  check();
  return (state.diagnostics ?? []).filter(row => row.reasonCodes[0] === 'local_review')
    .map(row => ({ id: row.sourceItemKey, created: row.receivedAt, reason: row.reasonCodes[1], pending: false }))
    .reverse();
}
