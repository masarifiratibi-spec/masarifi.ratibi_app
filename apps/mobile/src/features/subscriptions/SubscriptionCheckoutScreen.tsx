import React from 'react';
import { ScrollView } from 'react-native';
import { useTheme } from '@/state/theme-context';
import { router } from 'expo-router';

import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { ConfirmationDialog } from '@/design-system/components/overlays/ConfirmationDialog';
import type { SubscriptionOffer } from '@/domain/subscriptions';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { useStartSubscriptionOperation, useSubscriptionCatalog, useSubscriptionState } from './subscription-queries';
import { StyledText } from '@/components/StyledText';
import { translateDynamic } from '@/localization/i18n';

export function SubscriptionCheckoutScreen({ offerId }: { offerId?: string }) {
  const catalog = useSubscriptionCatalog();
  const theme = useTheme();
  const state = useSubscriptionState();
  const start = useStartSubscriptionOperation();
  const [confirmVisible, setConfirmVisible] = React.useState(false);
  const [submitted, setSubmitted] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  if (catalog.isLoading || state.isLoading) return <StateView state="loading" title={translateDynamic('subscriptions.state.loading')} />;
  if (catalog.isError || state.isError || !catalog.data || !state.data) return <StateView state="error" title={translateDynamic('subscriptions.state.error')} />;
  const offer = (catalog.data.offers as SubscriptionOffer[]).find((item) => item.offerId === offerId);
  if (!offer || state.data.catalogVersion !== catalog.data.version) {
    return (
      <ScrollView style={{ backgroundColor: theme.colors.surfaces.page }} contentContainerStyle={{ flexGrow: 1, padding: 24, justifyContent: 'center' }}>
        <StateView state="stale" title={translateDynamic('subscriptions.checkout.changed')} />
      </ScrollView>
    );
  }

  const terms = [offer.renewalTermsKey, offer.cancellationTermsKey]
    .filter(Boolean)
    .map(key => translateDynamic(key))
    .filter((text) => text !== offer.renewalTermsKey && text !== offer.cancellationTermsKey);
  const limits = Object.entries(offer.limits).flatMap(([name, count]) => {
    const key = `subscriptions.limit.${name}`;
    const text = translateDynamic(key, { count });
    return text === key ? [] : [text];
  });

  return (
    <ScrollView style={{ backgroundColor: theme.colors.surfaces.page }} contentContainerStyle={{ gap: 16, padding: 16, paddingBottom: 32 }}>
      <StyledText variant="title" accessibilityRole="header">subscriptions.checkout.title</StyledText>
      <SurfaceCard style={{ gap: 8 }}>
        <StyledText variant="subtitle">{translateDynamic(`subscriptions.plan.${offer.plan}`)}</StyledText>
        <StyledText variant="title" style={{ fontVariant: ['tabular-nums'] }}>{priceFor(offer)}</StyledText>
        <StyledText style={{ color: theme.colors.content.secondary }}>
          {translateDynamic('subscriptions.checkout.catalogVersion', { version: catalog.data.version })}
        </StyledText>
      </SurfaceCard>
      {offer.trial.eligible || limits.length || terms.length ? (
        <SurfaceCard style={{ gap: 10 }}>
          {offer.trial.eligible && (
            <StyledText variant="subtitle">
              {translateDynamic('subscriptions.trial.eligible', { days: offer.trial.durationDays })}
            </StyledText>
          )}
          {limits.map(text => <StyledText key={text}>{text}</StyledText>)}
          {terms.map(text => <StyledText key={text} style={{ lineHeight: 25 }}>{text}</StyledText>)}
        </SurfaceCard>
      ) : null}
      <StyledText style={{ lineHeight: 25 }}>subscriptions.representative.notice</StyledText>
      {failed ? <StyledText accessibilityRole="alert">subscriptions.checkout.failed</StyledText> : null}
      {!confirmVisible && (
        <ActionButton size="large" label="subscriptions.checkout.confirm" loading={start.isPending} onPress={() => setConfirmVisible(true)} />
      )}
      <ConfirmationDialog
        visible={confirmVisible}
        title="subscriptions.checkout.confirm.title"
        message="subscriptions.checkout.confirm.message"
        messageStyle={{ fontSize: 16, lineHeight: 26, color: theme.colors.content.primary }}
        confirmLabel="subscriptions.checkout.confirmNow"
        onCancel={() => setConfirmVisible(false)}
        onConfirm={() => {
          if (submitted) return;
          setSubmitted(true);
          setFailed(false);
          start.mutate(
            {
              input: { kind: offer.trial.eligible ? 'start_trial' : 'change_plan', offerId: offer.offerId, catalogVersion: catalog.data.version },
              expectedVersion: state.data.version,
              operationId: `subscription-purchase-${Date.now()}`
            },
            {
              onSuccess: (result: { value: { operationId: string } }) => router.replace(`/subscriptions/manage?operationId=${result.value.operationId}`),
              onError: () => {
                setSubmitted(false);
                setFailed(true);
              }
            }
          );
        }}
      />
    </ScrollView>
  );
}

function priceFor(offer: SubscriptionOffer) {
  const formattedAmount = formatMinorAmount(
    offer.priceMinor,
    offer.currency,
    'en'
  );
  return translateDynamic('subscriptions.price', {
    amount: formattedAmount.slice(0, -`\u00a0${offer.currency}`.length),
    currency: offer.currency,
    period: translateDynamic(`subscriptions.period.${offer.billingPeriod}`)
  });
}
