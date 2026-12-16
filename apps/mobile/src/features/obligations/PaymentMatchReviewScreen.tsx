import { UnavailablePage } from '@/design-system/components/feedback/UnavailablePage';
import React from 'react';
import { router } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { FinancialTransition } from '@/design-system/components/financial/FinancialTransition';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { DesignIcon } from '@/design-system/icons';
import { radius, spacing } from '@/design-system/tokens';
import { safeMinorSum } from '@/domain/core-finance';
import { PlanningScreen, PlanningState } from '@/features/financial-planning/PlanningScaffold';
import { currentLocale, translate, type MessageKey } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { formatDate, formatMinorAmount } from '@/utils/format-financial-value';
import { ObligationHeroHeader, obligationVisual } from './ObligationVisuals';
import { usePaymentMatch, usePlanningMutation } from './payment-queries';

export function PaymentMatchReviewScreen({ matchId = '' }: { matchId?: string }) {
  const { width, fontScale } = useWindowDimensions();
  const direction = usePreferenceStore((state) => state.direction);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const compact = width / fontScale < 420;
  const query = usePaymentMatch(matchId);
  const theme = useTheme();
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const resolve = usePlanningMutation((input: Parameters<typeof financialPlanningService.resolvePaymentMatch>[0]) =>
    financialPlanningService.resolvePaymentMatch(input, `payment-match:${matchId}:${input.action}`)
  );
  const match = query.data;
  const terminal = match?.status === 'resolved' || match?.status === 'ignored';
  const canConfirm = Boolean(match?.transaction && match.candidate && match.suggestedAllocation && match.transaction.currencyCode === match.candidate.currencyCode);
  const after = match?.candidate && match.suggestedAllocation ? safeMinorSum(match.candidate.remainingMinor, -match.suggestedAllocation.amountMinor) : null;
  const money = (minor: number | null, currency = match?.candidate?.currencyCode ?? 'SAR') =>
    minor === null ? translate('reports.state.unavailable') : hideBalances && !revealed ? translate('planning.state.hidden') : formatMinorAmount(minor, currency, currentLocale());

  const strong = canConfirm && match?.status === 'clear' && (match.advisoryConfidence ?? 0) >= 0.8;
  const ready = Boolean(matchId && match && !query.isLoading && !query.isError);
  const footer = ready && !terminal ? (
    <>
      {resolve.isError && (
        <StyledText accessibilityRole="alert" style={{ color: theme.colors.status.danger }}>
          {translate('planning.state.error')}
        </StyledText>
      )}
      {!canConfirm ? (
        <StyledText accessibilityRole="alert" style={{ color: theme.colors.status.danger }}>
          {translate('planning.paymentMatch.refreshRequired')}
        </StyledText>
      ) : null}
      <View style={[styles.actions, { direction }, compact && styles.stackedActions]}>
        {match?.candidate ? (
          <View style={!compact ? styles.primary : undefined}>
            <ActionButton size="large" disabled={!canConfirm || resolve.isPending} label={translate('planning.paymentMatch.confirm')} loading={resolve.isPending}
              onPress={() => resolve.mutate({ matchId, obligationId: match.candidate!.id, action: 'confirm' })} />
          </View>
        ) : null}
        <ActionButton disabled={resolve.isPending} label={translate('planning.paymentMatch.ignore')} loading={resolve.isPending}
          onPress={() => resolve.mutate({ matchId, obligationId: null, action: 'ignore' })} variant="secondary" />
      </View>
      {!canConfirm ? <ActionButton label={translate('planning.action.retry')} onPress={() => void query.refetch()} variant="quiet" /> : null}
    </>
  ) : undefined;

  if (!matchId) {
    return (
      <UnavailablePage
        icon="transfer"
        title={translate('planning.paymentMatch.missing')}
        detail={translate('planning.paymentMatch.guidance')}
        onBack={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/home')}
      >
        <ActionButton
          emphasized
          size="large"
          label="coreFinance.viewTransactions"
          onPress={() => router.replace('/(tabs)/transactions')}
        />
      </UnavailablePage>
    );
  }

  return (
    <PlanningScreen titleKey="planning.obligations.match" hideHeader footer={footer}>
      {query.isLoading ? <PlanningState state="loading" /> : query.isError || !match ? (
        <PlanningState state="error" onRetry={() => void query.refetch()} />
      ) : (
        <>
          <ObligationHeroHeader
            variant="compact"
            title={translate('planning.obligations.match')}
            eyebrow={translate(!terminal && !canConfirm
              ? 'planning.paymentMatch.status.review_required'
              : `planning.paymentMatch.status.${match.status}` as MessageKey)}
            onBack={() => router.back()}
          />
          <SurfaceCard style={styles.pair}>
            <View style={[styles.cardRow, { direction }, compact && styles.wrap]}>
              <View style={[styles.iconTile, { backgroundColor: theme.colors.surfaceMuted }]}>
                <DesignIcon name="card" decorative color={theme.colors.content.secondary} />
              </View>
              <View style={styles.cardCopy}>
                <StyledText variant="body" style={{ color: theme.colors.content.secondary }}>{translate('planning.paymentMatch.transaction')}</StyledText>
                <StyledText variant="subtitle">{match.transaction?.merchant ?? match.transaction?.title ?? translate('reports.state.unavailable')}</StyledText>
                {match.transaction ? <StyledText variant="body" style={{ color: theme.colors.content.secondary }}>{formatDate(match.transaction.occurredAt, currentLocale(), timeZone)} · {match.transaction.sourceAccountName ?? translate('reports.state.unavailable')}</StyledText> : null}
              </View>
              <StyledText variant="subtitle" style={[styles.amount, compact && styles.stackedAmount]}>{match.transaction ? money(match.transaction.amountMinor, match.transaction.currencyCode) : translate('reports.state.unavailable')}</StyledText>
            </View>
            <View style={styles.link}>
              <View style={[styles.linkLine, { backgroundColor: theme.colors.borders.default }]} />
              <DesignIcon name="arrowUp" decorative size="sm" color={theme.colors.primary} style={styles.linkArrow} />
              <View style={[styles.linkLine, { backgroundColor: theme.colors.borders.default }]} />
            </View>
            <View style={[styles.cardRow, { direction }, compact && styles.wrap]}>
              {(() => {
                const visual = obligationVisual(match.candidate?.type ?? 'custom');
                const colors = theme.colors.iconBadges.category[visual.paletteIndex];
                return (
                  <View style={[styles.iconTile, { backgroundColor: colors.background }]}>
                    <DesignIcon name={visual.icon} decorative color={colors.foreground} />
                  </View>
                );
              })()}
              <View style={styles.cardCopy}>
                <StyledText variant="body" style={{ color: theme.colors.content.secondary }}>{translate('planning.paymentMatch.suggestedObligation')}</StyledText>
                <StyledText variant="subtitle">{match.candidate?.title ?? translate('reports.state.unavailable')}</StyledText>
                {match.candidate?.provider ? <StyledText variant="body" style={{ color: theme.colors.content.secondary }}>{match.candidate.provider}</StyledText> : null}
              </View>
              <StyledText variant="subtitle" style={[styles.amount, compact && styles.stackedAmount]}>{match.suggestedAllocation ? money(match.suggestedAllocation.amountMinor) : translate('reports.state.unavailable')}</StyledText>
            </View>
          </SurfaceCard>
          {!terminal && <SurfaceCard style={[styles.card, { backgroundColor: theme.colors.surfaces.brandSubtle }]}>
            <View style={[styles.confidence, { direction }]}>
              <View style={[styles.badge, { backgroundColor: (strong ? theme.colors.iconBadges.success : theme.colors.iconBadges.warning).background }]}>
                <DesignIcon name={strong ? 'checkCircle' : 'warning'} decorative size="sm" color={(strong ? theme.colors.iconBadges.success : theme.colors.iconBadges.warning).foreground} />
                <StyledText variant="body" style={{ flexShrink: 1, color: (strong ? theme.colors.iconBadges.success : theme.colors.iconBadges.warning).foreground, fontWeight: '700' }}>
                  {translate(strong ? 'planning.paymentMatch.confidenceStrong' : 'planning.paymentMatch.confidenceReview')}
                </StyledText>
              </View>
            </View>
            {match.reasonCodes.map((reason) => <StyledText key={reason} variant="body" style={{ color: theme.colors.content.secondary }}>• {translate(`planning.paymentMatch.reason.${reason}` as MessageKey)}</StyledText>)}
          </SurfaceCard>}
          {!terminal && <FinancialTransition beforeLabel={translate('planning.paymentMatch.remainingBefore')} before={money(match.candidate?.remainingMinor ?? null)} afterLabel={translate('planning.paymentMatch.remainingAfter')} after={money(after)} />}
        </>
      )}
    </PlanningScreen>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, gap: spacing.sm },
  pair: { borderRadius: radius.card, gap: spacing.sm },
  cardRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  cardCopy: { flex: 1, gap: 2, minWidth: 0 },
  iconTile: { alignItems: 'center', borderRadius: 14, height: 48, justifyContent: 'center', width: 48 },
  wrap: { flexWrap: 'wrap' },
  stackedAmount: { width: '100%' },
  amount: { maxWidth: '100%', flexShrink: 1, fontVariant: ['tabular-nums'], fontWeight: '700' },
  link: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, paddingStart: 14 },
  linkLine: { flex: 1, height: StyleSheet.hairlineWidth },
  linkArrow: { transform: [{ rotate: '180deg' }] },
  confidence: { flexWrap: 'wrap', alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  badge: { maxWidth: '100%', alignItems: 'center', borderRadius: radius.pill, flexDirection: 'row', gap: 6, paddingHorizontal: spacing.md, paddingVertical: 6 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  stackedActions: { flexDirection: 'column' },
  primary: { flex: 1 }
});
