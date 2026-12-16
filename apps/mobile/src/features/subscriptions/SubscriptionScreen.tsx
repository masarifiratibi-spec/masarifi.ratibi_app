import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTheme } from '@/state/theme-context';
import { router } from 'expo-router';

import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { StateView } from '@/design-system/components/feedback/StateView';
import type { SubscriptionOffer } from '@/domain/subscriptions';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { useStartSubscriptionOperation, useSubscriptionCatalog, useSubscriptionState } from './subscription-queries';
import { StyledText } from '@/components/StyledText';
import { translateDynamic } from '@/localization/i18n';

export function SubscriptionScreen() {
  const catalog = useSubscriptionCatalog();
  const theme = useTheme();
  const state = useSubscriptionState();
  const start = useStartSubscriptionOperation();

  if (catalog.isLoading || state.isLoading || catalog.isError || state.isError || !catalog.data || !state.data) {
    const loading = catalog.isLoading || state.isLoading;
    return (
      <ScrollView style={{ backgroundColor: theme.colors.surfaces.page }} contentContainerStyle={styles.stack}>
        <StyledText variant="title" accessibilityRole="header">subscriptions.title</StyledText>
        <SurfaceCard style={styles.offer}>
          <StateView
            state={loading ? 'loading' : 'error'}
            title={translateDynamic(loading ? 'subscriptions.state.loading' : 'subscriptions.state.error')}
            actionLabel={loading ? undefined : translateDynamic('coreFinance.action.retry')}
            onAction={() => {
              void catalog.refetch();
              void state.refetch();
            }}
          />
        </SurfaceCard>
      </ScrollView>
    );
  }

  const offers = catalog.data.offers as SubscriptionOffer[];
  const restoreOffer = offers.find((offer) => offer.plan !== 'free') ?? offers[0];

  return (
    <ScrollView style={{ backgroundColor: theme.colors.surfaces.page }} contentContainerStyle={styles.stack}>
      <StyledText variant="title" accessibilityRole="header">subscriptions.title</StyledText>
      <SurfaceCard style={styles.offer}>
        <StyledText variant="subtitle">{translateDynamic('subscriptions.current', { plan: planLabel(state.data.plan) })}</StyledText>
      </SurfaceCard>
      {state.data.status === 'expired' ? <StyledText>subscriptions.state.expired</StyledText> : null}
      {state.data.paidContentAccess === 'read_only' ? <StyledText>subscriptions.access.readOnly</StyledText> : null}
      {state.data.status === 'expired' ? <StyledText>subscriptions.limit.reached</StyledText> : null}
      {offers.map((offer) => (
        <SurfaceCard key={offer.offerId} style={styles.offer}>
          <View style={[styles.heading, { borderColor: theme.colors.borders.default }]}>
            <StyledText variant="subtitle" accessibilityRole="header">{planLabel(offer.plan)}</StyledText>
            <StyledText style={styles.price}>{priceFor(offer)}</StyledText>
          </View>
          {offer.features.map((feature) => <StyledText key={feature} style={styles.term}>{feature.startsWith('subscriptions.') ? feature : `subscriptions.feature.${feature}`}</StyledText>)}
          {Object.entries(offer.limits).map(([key, value]) => <StyledText key={key} style={{ color: theme.colors.content.secondary, lineHeight: 24 }}>{translateDynamic(`subscriptions.limit.${key}`, { count: value })}</StyledText>)}
          {offer.trial.eligible ? <StyledText>{translateDynamic('subscriptions.trial.eligible', { days: offer.trial.durationDays })}</StyledText> : null}
          <View style={[styles.terms, { borderColor: theme.colors.borders.default }]}>
            <StyledText style={styles.term}>{offer.renewalTermsKey}</StyledText>
            <StyledText style={styles.term}>{offer.cancellationTermsKey}</StyledText>
          </View>
          {offer.plan !== 'free' ? <ActionButton size="large" label={translateDynamic('subscriptions.action.choose', { plan: planLabel(offer.plan) })} onPress={() => router.push(`/subscriptions/checkout?offerId=${offer.offerId}`)} /> : null}
        </SurfaceCard>
      ))}
      <StyledText style={{ lineHeight: 25 }}>subscriptions.representative.notice</StyledText>
      <ActionButton
        label="subscriptions.action.restore"
        onPress={() => start.mutate({
          input: { kind: 'restore', offerId: restoreOffer.offerId, catalogVersion: catalog.data.version },
          expectedVersion: state.data.version,
          operationId: `subscription-restore-${Date.now()}`
        })}
      />
      <ActionButton label="subscriptions.action.manage" variant="secondary" onPress={() => router.push('/subscriptions/manage')} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 16,
    padding: 16,
    paddingBottom: 32
  },
  heading: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between',
    columnGap: 12, rowGap: 4, borderBottomWidth: 1, paddingBottom: 12, marginBottom: 4
  },
  terms: { gap: 6, paddingTop: 12, marginVertical: 4, borderTopWidth: 1 },
  term: { lineHeight: 25 },
  price: { fontSize: 22, lineHeight: 32, fontWeight: '700', fontVariant: ['tabular-nums'] },
  offer: {
    gap: 8
  }
});

function planLabel(plan: SubscriptionOffer['plan']) {
  return translateDynamic(`subscriptions.plan.${plan}`);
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
