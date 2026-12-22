import { useEffect, useState } from 'react';
import { androidTrackingReviews } from '@/services/android-tracking-reviews';
import { LocalTrackingItems, type LocalItem } from './LocalTrackingItems';

export function AndroidTrackingItems({ ownerId, revision }: { ownerId: string; revision: string }) {
  const [rows, setRows] = useState<LocalItem[]>([]);
  useEffect(() => {
    let active = true;
    void androidTrackingReviews(ownerId).then(items => {
      if (active) setRows(items);
    }).catch(() => { if (active) setRows([]); });
    return () => { active = false; };
  }, [ownerId, revision]);
  return <LocalTrackingItems items={rows} onUpdate={async row => {
    setRows(await androidTrackingReviews(ownerId, row.id));
  }} />;
}
