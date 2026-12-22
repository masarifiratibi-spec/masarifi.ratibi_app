import { useEffect, useState } from 'react';
import { SmsImportQueue, type SmsImportQueueState } from '@/storage/sms-import-queue';
import { captureTrackingAdmission } from '@/state/tracking-admission';
import { LocalTrackingItems, type LocalItem } from './LocalTrackingItems';

function items(state: SmsImportQueueState): LocalItem[] {
  return (state.diagnostics ?? []).filter(row => row.reasonCodes[0] === 'local_review')
    .map(row => ({ id: row.sourceItemKey, created: row.receivedAt, reason: row.reasonCodes[1], pending: false }))
    .reverse();
}

export function AndroidTrackingItems({ ownerId, revision }: { ownerId: string; revision: string }) {
  const [rows, setRows] = useState<LocalItem[]>([]);
  useEffect(() => {
    let active = true;
    void (async () => {
      const check = captureTrackingAdmission(ownerId);
      const state = await new SmsImportQueue().load(ownerId);
      check();
      if (active) setRows(items(state));
    })().catch(() => { if (active) setRows([]); });
    return () => { active = false; };
  }, [ownerId, revision]);
  return <LocalTrackingItems items={rows} onUpdate={async row => {
    const check = captureTrackingAdmission(ownerId);
    const state = await new SmsImportQueue().dismissLocalReview(ownerId, row.id);
    check();
    setRows(items(state));
  }} />;
}
