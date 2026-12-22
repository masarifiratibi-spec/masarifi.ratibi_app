import { useState } from 'react';
import { router } from 'expo-router';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { translate, type MessageKey } from '@/localization/i18n';

export type LocalItem = { id: string; pending: boolean; created: number; reason: string };
const reasons = new Set(['amount', 'currency', 'destination', 'original', 'counterparty',
  'expired', 'verify', 'session', 'queued', 'incoming', 'outgoing']);

export function LocalTrackingItems({ items, onUpdate }: {
  items: LocalItem[];
  onUpdate: (item: LocalItem) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(10);
  if (!items.length) return null;
  return (
    <SurfaceCard>
      <StyledText variant="subtitle">{translate('tracking.review.title')} ({items.length})</StyledText>
      {items.slice(0, limit).map((item) => (
        <SurfaceCard key={item.id}>
          <StyledText>{new Date(item.created).toLocaleString()}</StyledText>
          <StyledText>{translate(('tracking.local.' +
            (reasons.has(item.reason) ? item.reason : 'uncertain')) as MessageKey)}</StyledText>
          {!item.pending && item.reason !== 'verify' && (
            <ActionButton label="tracking.local.manual" variant="secondary"
              onPress={() => router.push('/(tabs)/add')} />
          )}
          <ActionButton variant="quiet" disabled={busy}
            label={item.pending ? 'designSystem.action.retry' : 'tracking.local.dismiss'}
            onPress={async () => {
              if (busy) return;
              setBusy(true);
              setFailed(false);
              try { await onUpdate(item); }
              catch { setFailed(true); }
              finally { setBusy(false); }
            }} />
        </SurfaceCard>
      ))}
      {items.length > limit && <ActionButton label="tracking.review.detail" variant="quiet"
        onPress={() => setLimit(limit + 10)} />}
      {failed && <StyledText accessibilityRole="alert">tracking.local.failed</StyledText>}
    </SurfaceCard>
  );
}
