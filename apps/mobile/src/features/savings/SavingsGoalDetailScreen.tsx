import React, { useState } from 'react';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { spacing } from '@/design-system/tokens';
import type {
  SavingsLifecycle,
  Calculation
} from '@/domain/financial-planning';
import { useAccounts } from '@/features/core-finance/core-finance-queries';
import {
  PlanningScreen,
  PlanningState,
  planningReason
} from '@/features/financial-planning/PlanningScaffold';
import { currentLocale, translate, type MessageKey } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { usePlanningMutation, useSavingsGoal } from './savings-queries';
import { QuickSaveCard } from './QuickSaveCard';
import {
  SavingsHeader,
  SavingsProgressBar,
  savingsDate,
  savingsStyles as styles
} from './SavingsVisuals';

export function SavingsGoalDetailScreen({ goalId = '' }: { goalId?: string }) {
  const query = useSavingsGoal(goalId);
  const { fontScale } = useWindowDimensions();
  const actionStyle = { flexGrow: 1, flexBasis: 150 * Math.max(1, fontScale) };
  const direction = usePreferenceStore((state) => state.direction);
  const accounts = useAccounts();
  const item = query.data?.goal;
  const theme = useTheme();
  const hideBalances = usePreferenceStore((s) => s.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const hidden = hideBalances && !revealed;
  const [moreOpen, setMoreOpen] = useState(false);
  const lifecycle = usePlanningMutation((status: SavingsLifecycle) =>
    financialPlanningService.setGoalStatus(
      goalId,
      item!.version,
      status,
      `goal-status:${goalId}:${status}:${Date.now()}`
    )
  );
  const amount = (minor: number) =>
    hidden
      ? translate('planning.state.hidden')
      : `\u2066${formatMinorAmount(minor, item?.currencyCode ?? 'SAR', currentLocale())}\u2069`;
  const calculated = (calculation?: Calculation<number>) =>
    hidden
      ? translate('planning.state.hidden')
      : calculation?.status === 'available'
        ? amount(calculation.value)
        : calculation?.status === 'unavailable'
          ? planningReason(calculation.reason)
          : translate('reports.state.unavailable');
  const percentage = query.data?.progress.percentage;
  const quiet = { color: theme.colors.content.secondary };
  return (
    <PlanningScreen
      titleKey="planning.savings.detail"
      hideHeader
      backgroundColor={theme.colors.surfaces.page}
    >
      <FinancialRefreshStatus query={query} />
      {!goalId ? (
        <PlanningState state="empty" />
      ) : query.isLoading ? (
        <PlanningState state="loading" />
      ) : !query.data || !item || !hasReadableSnapshot(query) ? (
        <PlanningState state="error" onRetry={() => void query.refetch()} />
      ) : (
        <>
          <SavingsHeader
            title={translate('planning.savings.detail')}
            description={item.title}
            label={translate('planning.savings.savedSoFar')}
            amount={calculated(query.data.progress.currentMinor)}
            amountIsText={
              hidden || query.data.progress.currentMinor.status !== 'available'
            }
            action={{
              icon: 'more',
              label: translate('planning.savings.moreActions'),
              onPress: () => setMoreOpen(!moreOpen)
            }}
          >
            {!hidden && (
              <SavingsProgressBar
                percentage={
                  percentage?.status === 'available' ? percentage.value : null
                }
                hidden={hidden}
                inverse
              />
            )}
            <View style={styles.detailsRow}>
              <StyledText style={styles.headerCopy}>
                {translate('planning.field.target')} ·{' '}
                {amount(item.targetMinor)}
              </StyledText>
              <StyledText style={styles.headerCopy}>
                {translate('planning.field.remaining')} ·{' '}
                {calculated(query.data.progress.remainingMinor)}
              </StyledText>
            </View>
          </SavingsHeader>
          {moreOpen ? (
            <SurfaceCard style={styles.card}>
              <StyledText variant="subtitle">{translate('planning.savings.moreActions')}</StyledText>
              <View style={[local.actionRow, { direction }]}>
                {item.status === 'active' ? (
                  <ActionButton
                    style={actionStyle}
                    label={translate('planning.savings.pause')}
                    loading={lifecycle.isPending}
                    onPress={() => lifecycle.mutate('paused')}
                    variant="secondary"
                  />
                ) : null}
                {item.status === 'paused' ? (
                  <ActionButton
                    style={actionStyle}
                    label={translate('planning.savings.resume')}
                    loading={lifecycle.isPending}
                    onPress={() => lifecycle.mutate('active')}
                    variant="secondary"
                  />
                ) : null}
                {!['completed', 'archived'].includes(item.status) ? (
                  <ActionButton
                    style={actionStyle}
                    label={translate('planning.savings.complete')}
                    loading={lifecycle.isPending}
                    onPress={() => lifecycle.mutate('completed')}
                    variant="secondary"
                  />
                ) : null}
              </View>
            </SurfaceCard>
          ) : null}
          <QuickSaveCard
            goal={item}
            accounts={accounts.data ?? []}
            hidden={hidden}
          />
          {lifecycle.isError ? (
            <StyledText accessibilityRole="alert">
              {translate('planning.state.error')}
            </StyledText>
          ) : null}
          <SurfaceCard style={[styles.card, local.compactCard]}>
            <Detail
              label={translate('planning.savings.targetDate')}
              value={savingsDate(item.targetDate)}
            />
            <Detail
              label={translate('planning.savings.linkedAccount')}
              value={
                accounts.data?.find((a) => a.id === item.linkedAccountId)
                  ?.name ?? translate('reports.state.unavailable')
              }
            />
            <Detail
              label={translate('planning.field.status')}
              value={translate(
                `planning.savings.status.${item.status}` as MessageKey
              )}
            />
          </SurfaceCard>
          <SurfaceCard style={[styles.card, local.compactCard]}>
            <StyledText variant="subtitle">
              {translate('planning.savings.history')}
            </StyledText>
            {!query.data.movements.length ? (
              <StyledText>
                {translate('planning.savings.noMovements')}
              </StyledText>
            ) : (
              query.data.movements.map((movement, index, movements) => {
                const startsDay = movements[index - 1]?.movementDate !== movement.movementDate;
                const directional =
                  movement.status !== 'reversed' &&
                  ['contribution', 'withdrawal', 'correction'].includes(
                    movement.kind
                  );
                const negative =
                  movement.amountMinor < 0 || movement.kind === 'withdrawal';
                return (
                  <React.Fragment key={movement.id}>
                    {startsDay && (
                      <View style={[local.day, { backgroundColor: theme.colors.surfaces.inset }]}>
                        <StyledText accessibilityRole="header" variant="subtitle">
                          {savingsDate(movement.movementDate)}
                        </StyledText>
                      </View>
                    )}
                    <View
                      style={[
                        styles.detailsRow,
                        styles.separator,
                        local.movementRow,
                        { borderColor: theme.colors.border }
                      ]}
                    >
                      <View style={local.movementCopy}>
                        <StyledText>
                          {translate(
                            `planning.savings.movement.${movement.kind}` as MessageKey
                          )}
                        </StyledText>
                        {movement.status === 'reversed' ? (
                          <StyledText variant="caption" style={quiet}>
                            {translate('coreFinance.status.reversed')}
                          </StyledText>
                        ) : null}
                      </View>
                      {/* Hidden rows show a short mask in a neutral colour: the
                          sign colour would hint at the direction of money. */}
                      <StyledText
                        accessibilityLabel={
                          hidden ? translate('planning.state.hidden') : undefined
                        }
                        testID={`savings-movement-amount-${movement.id}`}
                        style={[
                          styles.money,
                          {
                            color: hidden
                              ? theme.colors.content.secondary
                              : !directional
                                ? theme.colors.content.primary
                                : negative
                                  ? theme.colors.financialNegative
                                  : theme.colors.financialPositive
                          }
                        ]}
                      >
                        {hidden
                          ? HIDDEN_ROW_AMOUNT
                          : `${directional ? (negative ? '−' : '+') : ''}${amount(Math.abs(movement.amountMinor))}`}
                      </StyledText>
                    </View>
                  </React.Fragment>
                );
              })
            )}
          </SurfaceCard>
          <View style={styles.footer}>
            <ActionButton
              size="large"
              label={translate('planning.savings.addMovement')}
              labelStyle={{ flex: 1, textAlign: 'center' }}
              onPress={() => router.push(`/savings/${goalId}/movement`)}
              style={styles.button}
            />
            <ActionButton
              label={translate('planning.action.edit')}
              onPress={() => router.push(`/savings/${goalId}/edit`)}
              variant="quiet"
            />
          </View>
        </>
      )}
    </PlanningScreen>
  );
}

const HIDDEN_ROW_AMOUNT = '••••';

function Detail({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.detailsRow, local.detailRow]}>
      <StyledText
        variant="caption"
        style={{ color: theme.colors.content.secondary }}
      >
        {label}
      </StyledText>
      <StyledText style={{ flexShrink: 1 }}>{value}</StyledText>
    </View>
  );
}

const local = StyleSheet.create({
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  compactCard: { gap: spacing.xs },
  // Read-only rows: no touch target to keep, so no tall minimum height.
  detailRow: { minHeight: 0, paddingVertical: spacing.xs },
  day: { marginTop: spacing.sm, padding: spacing.sm, borderRadius: spacing.sm },
  movementCopy: { flexGrow: 1, flexBasis: 130 },
  movementRow: { flexWrap: 'wrap', rowGap: spacing.xs, paddingVertical: spacing.md }
});
