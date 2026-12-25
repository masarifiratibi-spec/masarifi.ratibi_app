import { useState } from 'react';
import { router } from 'expo-router';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { translate, translateDynamic, type MessageKey } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { formatMinorAmount } from '@/utils/format-financial-value';

export type LocalItem = {
  id: string; pending: boolean; created: number; reason: string;
  amountMinor?: number; currency?: string; phrase?: string;
};
export type LocalItemMeaning = 'expense' | 'withdrawal' | 'ignore';
const reasons = new Set(['amount', 'currency', 'destination', 'original', 'counterparty',
  'expired', 'verify', 'session', 'queued', 'incoming', 'outgoing']);

export function LocalTrackingItems({ items, onUpdate, onChoose }: {
  items: LocalItem[];
  onUpdate: (item: LocalItem) => Promise<void>;
  // Only a platform that can save the held payment itself offers a choice.
  onChoose?: (item: LocalItem, meaning: LocalItemMeaning) => Promise<void>;
}) {
  const locale = usePreferenceStore((state) => state.locale);
  const hidden = usePreferenceStore((state) => state.hideBalances);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<MessageKey>();
  const [limit, setLimit] = useState(10);
  if (!items.length) return null;
  async function run(action: () => Promise<void>, failure: MessageKey) {
    if (busy) return;
    setBusy(true);
    setFailed(undefined);
    try { await action(); }
    catch { setFailed(failure); }
    finally { setBusy(false); }
  }
  return (
    <SurfaceCard>
      <StyledText variant="subtitle">{translate('tracking.review.title')} ({items.length})</StyledText>
      {items.slice(0, limit).map((item) => {
        const { amountMinor, currency, phrase } = item;
        const choose = !item.pending && onChoose && amountMinor && currency ? onChoose : undefined;
        const amount = choose && !hidden && formatMinorAmount(amountMinor!, currency!, locale);
        return (
        <SurfaceCard key={item.id}>
          <StyledText>{new Date(item.created).toLocaleString()}</StyledText>
          {choose ? (
            <>
              {amount ? <StyledText variant="subtitle">{amount}</StyledText> : null}
              <StyledText>{translate('tracking.local.question')}</StyledText>
              {phrase ? (
                <StyledText variant="caption">
                  {translateDynamic('tracking.local.remember', { phrase })}
                </StyledText>
              ) : null}
              {(['expense', 'withdrawal'] as const).map((meaning) => (
                <ActionButton key={meaning} variant="secondary" disabled={busy}
                  label={`tracking.local.choice.${meaning}`}
                  onPress={() => void run(() => choose(item, meaning), 'tracking.local.choiceFailed')} />
              ))}
              <ActionButton variant="secondary" label="tracking.local.choice.transfer"
                accessibilityHint={translate('tracking.local.transferHint')}
                onPress={() => router.push('/(tabs)/add')} />
              {phrase ? (
                <ActionButton variant="quiet" disabled={busy} label="tracking.local.choice.ignore"
                  onPress={() => void run(() => choose(item, 'ignore'), 'tracking.local.failed')} />
              ) : null}
            </>
          ) : (
          <StyledText>{translate(('tracking.local.' +
            (reasons.has(item.reason) ? item.reason : 'uncertain')) as MessageKey)}</StyledText>
          )}
          {!choose && !item.pending && item.reason !== 'verify' && (
            <ActionButton label="tracking.local.manual" variant="secondary"
              onPress={() => router.push('/(tabs)/add')} />
          )}
          <ActionButton variant="quiet" disabled={busy}
            label={item.pending ? 'designSystem.action.retry' : 'tracking.local.dismiss'}
            onPress={() => void run(() => onUpdate(item), 'tracking.local.failed')} />
        </SurfaceCard>
        );
      })}
      {items.length > limit && <ActionButton label="tracking.review.detail" variant="quiet"
        onPress={() => setLimit(limit + 10)} />}
      {failed && <StyledText accessibilityRole="alert">{translate(failed)}</StyledText>}
    </SurfaceCard>
  );
}
