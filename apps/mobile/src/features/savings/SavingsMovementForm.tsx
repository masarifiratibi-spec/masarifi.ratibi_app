import { parseUserAmountToMinor as parseAmountToMinor } from '@/domain/user-amount';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { StateView } from '@/design-system/components/feedback/StateView';
import { FormField } from '@/design-system/components/forms/FormField';
import { normalizeLocalizedNumber } from '@/domain/localized-number';
import {
  emptyTransactionFilters,
  type Transaction
} from '@/domain/core-finance';
import { minorToMajorAmountText } from '@/domain/currencies';
import { useInfiniteTransactions, useTransaction } from '@/features/core-finance/core-finance-queries';
import { localDateInTimeZone } from '@/domain/financial-period';
import {
  localDateFromTimestamp,
  parseLocalDate,
  type GoalMovement,
  type LocalDate
} from '@/domain/financial-planning';
import {
  PlanningScreen,
  PlanningState
} from '@/features/financial-planning/PlanningScaffold';
import { usePlanningFormDraft } from '@/features/financial-planning/usePlanningDraft';
import { TransactionDateField } from '@/features/transactions/TransactionDateField';
import {
  currentLocale,
  translate,
  translateDynamic,
  type MessageKey
} from '@/localization/i18n';
import type { GoalMovementPreview } from '@/services/contracts/financial-planning-service';
import { financialPlanningService } from '@/services/financial-planning-service';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { usePreferenceStore } from '@/state/preferences';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { usePlanningMutation, useSavingsGoal } from './savings-queries';
import { useTheme } from '@/state/theme-context';
import {
  SavingsHeader,
  SavingsInfo,
  SavingsSegments,
  savingsDate,
  savingsStyles as styles
} from './SavingsVisuals';
import {
  GOAL_LINK_WINDOW_MS,
  awaitingSyncTransactions,
  linkableTransactions
} from './goal-link';
import { quickSaveRoute } from './quick-save';

type MovementKind = Extract<
  GoalMovement['kind'],
  'contribution' | 'withdrawal'
>;

export function SavingsMovementForm({
  goalId = '',
  transactionId = ''
}: {
  goalId?: string;
  /** A transaction to link right away, e.g. the transfer a quick save just recorded. */
  transactionId?: string;
}) {
  const goal = useSavingsGoal(goalId);
  const theme = useTheme();
  const timeZone = usePreferenceStore((s) => s.timeZone);
  const confirmLock = useRef(false);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const [kind, setKind] = useState<MovementKind>('contribution');
  const [amount, setAmount] = useState('');
  const [movementDate, setMovementDate] = useState(() =>
    localDateInTimeZone(Date.now(), timeZone)
  );
  const [preview, setPreview] = useState<GoalMovementPreview>();
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [linkedId, setLinkedId] = useState(transactionId);
  // Once confirmed, the transaction counts as used and leaves the candidates;
  // keep its title so the result still says what was linked.
  const [previewLinkTitle, setPreviewLinkTitle] = useState<string>();
  const autoPreview = useRef(Boolean(transactionId));
  const live = financialPlanningService.metadata.kind === 'live';
  const currencyCode = goal.data?.goal.currencyCode ?? null;
  const since = useMemo(() => Date.now() - GOAL_LINK_WINDOW_MS, []);
  const recent = useInfiniteTransactions(
    {
      ...emptyTransactionFilters,
      periodStart: since,
      amountCurrencyCode: currencyCode,
      types:
        kind === 'contribution' ? ['income', 'transfer'] : ['expense', 'transfer']
    },
    Boolean(goal.data)
  );
  const pages = useMemo(() => recent.data?.pages.flatMap(page => page.items) ?? [], [recent.data]);
  const lookup = useTransaction(linkedId && !pages.some(row => row.id === linkedId) ? linkedId : '');
  const candidates = useMemo(
    () =>
      goal.data
        ? linkableTransactions(
            goal.data.goal,
            kind,
            [...new Map([...pages, ...(lookup.data && lookup.data.occurredAt >= since ? [lookup.data] : [])]
              .map(row => [row.id, row])).values()],
            new Set(
              goal.data.movements.flatMap((item) =>
                item.linkedTransactionId ? [item.linkedTransactionId] : []
              )
            )
          )
        : [],
    [goal.data, kind, pages, lookup.data, since]
  );
  const waitingForSync = useMemo(
    () => (goal.data ? awaitingSyncTransactions(goal.data.goal, kind, pages).length : 0),
    [goal.data, kind, pages]
  );
  const linked = candidates.find((item) => item.id === linkedId || (linkedId && item.id === lookup.data?.id));
  const linkedDate = (item: Transaction) =>
    localDateInTimeZone(item.occurredAt, timeZone);
  const movementKinds: MovementKind[] = ['contribution', 'withdrawal'];
  const confirm = usePlanningMutation((value: GoalMovementPreview) =>
    financialPlanningService.confirmGoalMovement(
      value.previewId,
      `goal-movement:${goalId}:${value.previewId}`
    )
  );
  const draftEnabled = Boolean(goal.data);
  const { draftReady, discardDraft } = usePlanningFormDraft({
    id: `planning-form-goal-movement:${goalId}`,
    kind: 'goal_movement',
    entityId: goalId || null,
    payload: { kind, amount: linkedId ? '' : amount, movementDate, linkedId },
    meaningful: !saved && !confirm.isPending && Boolean(amount || linkedId),
    enabled: draftEnabled,
    restore: (payload) => {
      if (transactionId) return;
      const draft = payload as Partial<{
        linkedId: string;
        kind: MovementKind;
        amount: string;
        movementDate: LocalDate;
      }>;
      if (draft.kind === 'contribution' || draft.kind === 'withdrawal')
        setKind(draft.kind);
      if (typeof draft.linkedId === 'string') setLinkedId(draft.linkedId);
      // Older live drafts may contain a copied bank amount without its transaction.
      if (!live && !draft.linkedId && typeof draft.amount === 'string') setAmount(draft.amount);
      if (typeof draft.movementDate === 'string')
        setMovementDate(draft.movementDate);
    },
    onError: () => setError(translate('planning.state.error'))
  });

  const buildPreview = async () => {
    if (previewing) return;
    if (live && !linked) {
      setError(translate('planning.savings.link.required'));
      return;
    }
    const amountMinor = linked
      ? linked.amountMinor
      : parseAmountToMinor(
          normalizeLocalizedNumber(amount),
          goal.data?.goal.currencyCode ?? 'SAR'
        );
    const date = linked ? linkedDate(linked) : movementDate;
    if (
      !goal.data ||
      !amountMinor ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
      setError(translate('planning.validation.required'));
      return;
    }
    try {
      parseLocalDate(date);
    } catch {
      setError(translate('planning.validation.required'));
      return;
    }
    setPreviewing(true);
    setError(undefined);
    setPreviewLinkTitle(linked?.title);
    try {
      setPreview(
        await financialPlanningService.previewGoalMovement({
          goalId,
          kind,
          amountMinor,
          movementDate: date,
          ...(linked ? { linkedTransactionId: linked.id } : {})
        })
      );
    } catch {
      setError(translate('planning.state.error'));
    } finally {
      setPreviewing(false);
    }
  };

  const select = (item: Transaction) => {
    setError(undefined);
    setLinkedId(item.id);
    setAmount('');
    setMovementDate(linkedDate(item));
  };

  // Arriving with a transaction (after a quick save): select it and go
  // straight to the review, so the person only confirms.
  useEffect(() => {
    if (!autoPreview.current || !linked || preview || previewing) return;
    autoPreview.current = false;
    select(linked);
    void buildPreview();
  });

  const money = (minor: number) =>
    hideBalances && !revealed
      ? translate('planning.state.hidden')
      : formatMinorAmount(minor, currencyCode ?? 'SAR', currentLocale());

  return (
    <PlanningScreen
      titleKey="planning.savings.movement"
      hideHeader
      footer={
        goalId && !goal.isLoading && (!draftEnabled || draftReady) && !goal.isError && goal.data && !preview ? (
          <View style={{ gap: 8 }}>
            {live && !linked ? (
              <StyledText style={{ color: theme.colors.content.secondary, textAlign: 'center' }}>
                {translate('planning.savings.link.required')}
              </StyledText>
            ) : null}
            <ActionButton
              size="large"
              label={translate('planning.savings.previewMovement')}
              disabled={live && !linked}
              loading={previewing}
              onPress={() => void buildPreview()}
              style={[
                styles.button,
                live && !linked && {
                  backgroundColor: theme.colors.borders.disabled,
                  opacity: 0.84,
                  borderWidth: 0
                }
              ]}
              labelStyle={live && !linked ? { color: theme.colors.content.primary } : undefined}
            />
          </View>
        ) : undefined
      }
      backgroundColor={theme.colors.surfaces.page}
    >
      <SavingsHeader
        title={translate('planning.savings.movement')}
        description={goal.data?.goal.title}
        label={translate('planning.savings.savedSoFar')}
        amountIsText={
          (hideBalances && !revealed) ||
          goal.data?.progress.currentMinor.status !== 'available'
        }
        amount={
          hideBalances && !revealed
            ? translate('planning.state.hidden')
            : goal.data?.progress.currentMinor.status === 'available'
              ? formatMinorAmount(
                  goal.data.progress.currentMinor.value,
                  goal.data.goal.currencyCode,
                  currentLocale()
                )
              : translate('reports.state.unavailable')
        }
      />
      {!goalId ? (
        <PlanningState state="empty" />
      ) : goal.isLoading || (draftEnabled && !draftReady) ? (
        <PlanningState state="loading" />
      ) : goal.isError || !goal.data ? (
        // Usually no connection. Say what still holds: a movement needs the
        // server to be recorded once, and a transfer saved offline is kept.
        <StateView
          state="error"
          title={translate('planning.savings.movementUnavailable')}
          message={translate('planning.savings.movementUnavailableDetail')}
          actionLabel={translate('planning.action.retry')}
          onAction={() => void goal.refetch()}
        />
      ) : preview ? (
        <>
          <SurfaceCard style={styles.card}>
            <View style={styles.detailsRow}>
              <StyledText>
                {translate('planning.savings.movementType')}
              </StyledText>
              <StyledText variant="subtitle">
                {translate(
                  `planning.savings.movement.${preview.kind}` as MessageKey
                )}
              </StyledText>
            </View>
            <StyledText>
              {translate('planning.savings.movementAmount')}
            </StyledText>
            <StyledText variant="amount" style={styles.money}>
              {hideBalances && !revealed
                ? translate('planning.state.hidden')
                : formatMinorAmount(
                    preview.amountMinor,
                    goal.data.goal.currencyCode,
                    currentLocale()
                  )}
            </StyledText>
            <StyledText>{savingsDate(movementDate)}</StyledText>
            {previewLinkTitle ? (
              <StyledText variant="body" testID="savings-linked-summary">
                {translateDynamic('planning.savings.link.summary', {
                  title: previewLinkTitle
                })}
              </StyledText>
            ) : null}
          </SurfaceCard>
          <SavingsInfo />
          {saved ? (
            // Recorded once: leave the review instead of offering to edit or confirm again.
            <View style={{ gap: 8 }} testID="savings-movement-saved">
              <StyledText variant="subtitle" accessibilityRole="alert">
                {translate('planning.savings.movementSaved')}
              </StyledText>
              {previewLinkTitle ? (
                <StyledText variant="body">
                  {translate('planning.savings.movementSavedDetail')}
                </StyledText>
              ) : null}
              <ActionButton
                size="large"
                label={translate('planning.savings.backToGoal')}
                style={styles.button}
                onPress={() =>
                  router.replace({
                    pathname: '/savings/[goalId]',
                    params: { goalId }
                  })
                }
              />
            </View>
          ) : (
          <>
          <ActionButton
            label={translate('planning.savings.confirmMovement')}
            loading={confirm.isPending}
            disabled={saved}
            style={styles.button}
            onPress={() => {
              if (saved || confirm.isPending || confirmLock.current) return;
              confirmLock.current = true;
              confirm.mutate(preview, {
                onSuccess: () => {
                  setSaved(true);
                  void discardDraft().catch(() =>
                    setError(translate('planning.state.error'))
                  );
                },
                onError: () => {
                  confirmLock.current = false;
                  setError(translate('planning.state.error'));
                }
              });
            }}
          />
          <ActionButton
            label={translate('planning.action.edit')}
            onPress={() => {
              confirmLock.current = false;
              setPreview(undefined);
              setSaved(false);
            }}
            variant="quiet"
            disabled={confirm.isPending}
          />
          </>
          )}
          {error ? (
            <StyledText accessibilityRole="alert">{error}</StyledText>
          ) : null}
        </>
      ) : (
        <>
          <SavingsSegments
            value={kind}
            disabled={previewing}
            onChange={(value) => {
              setKind(value);
              setLinkedId('');
            }}
            options={movementKinds.map((value) => ({
              value,
              label: translate(
                `planning.savings.movement.${value}` as MessageKey
              )
            }))}
          />
          <SurfaceCard style={styles.card} testID="savings-link-card">
            <StyledText variant="subtitle">
              {translate('planning.savings.link.title')}
            </StyledText>
            {candidates.length || waitingForSync ? (
              <StyledText style={{ color: theme.colors.content.secondary }}>
                {translate(
                  kind === 'contribution'
                    ? 'planning.savings.link.hintContribution'
                    : 'planning.savings.link.hintWithdrawal'
                )}
              </StyledText>
            ) : null}
            {waitingForSync ? (
              // Not selectable: linking waits for the server copy, so it happens once.
              <StyledText testID="savings-link-waiting-sync">
                {translateDynamic('planning.savings.link.waitingSync', {
                  count: waitingForSync
                })}
              </StyledText>
            ) : null}
            {recent.isLoading ? (
              <StyledText>{translate('planning.state.loading')}</StyledText>
            ) : recent.isError && !candidates.length && !recent.hasNextPage ? (
              <PlanningState state="error" onRetry={() => void recent.refetch()} />
            ) : candidates.length === 0 ? (
              waitingForSync ? null : (
                // Only the newest page is loaded; "none in 90 days" holds once nothing older remains.
                <StyledText>
                  {translate(recent.hasNextPage
                    ? 'planning.savings.link.emptyRecent'
                    : 'planning.savings.link.empty')}
                </StyledText>
              )
            ) : (
              <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
                {candidates.map((item) => {
                  const selected = item.id === linkedId;
                  return (
                    <Pressable
                      key={item.id}
                      testID={`savings-link-${item.id}`}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      accessibilityLabel={`${item.title}, ${savingsDate(linkedDate(item))}`}
                      disabled={previewing}
                      onPress={() => select(item)}
                      style={[
                        styles.row,
                        {
                          borderWidth: selected ? 2 : 1,
                          borderRadius: 14,
                          padding: 12,
                          borderColor: selected
                            ? theme.colors.primary
                            : theme.colors.borders.default
                        }
                      ]}
                    >
                      <View style={styles.grow}>
                        <StyledText numberOfLines={2}>{item.title}</StyledText>
                        <StyledText variant="body">
                          {savingsDate(linkedDate(item))}
                        </StyledText>
                      </View>
                      <StyledText variant="subtitle">
                        {money(item.amountMinor)}
                      </StyledText>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {recent.isFetchNextPageError ? (
              <StyledText accessibilityRole="alert">
                {translate('planning.savings.link.olderFailed')}
              </StyledText>
            ) : recent.hasNextPage && pages.length > 0 ? (
              <StyledText variant="caption" accessibilityLiveRegion="polite" style={{ fontSize: 14, lineHeight: 22, color: theme.colors.content.secondary }}>
                {translateDynamic('planning.savings.link.checked', {
                  count: pages.length
                })}
              </StyledText>
            ) : null}
            {recent.hasNextPage ? (
              <ActionButton
                label={translate('planning.savings.link.more')}
                variant={candidates.length ? 'quiet' : 'primary'}
                loading={recent.isFetchingNextPage}
                onPress={() => void recent.fetchNextPage({ cancelRefetch: false })}
              />
            ) : null}
            {kind === 'contribution' && goal.data.goal.linkedAccountId ? (
              <ActionButton
                testID="savings-link-record"
                label={translate('planning.savings.link.record')}
                variant="secondary"
                onPress={() =>
                  router.push(
                    quickSaveRoute({
                      goal: goal.data!.goal,
                      title: translateDynamic(
                        'planning.savings.quick.transferTitle',
                        { goal: goal.data!.goal.title }
                      )
                    })
                  )
                }
              />
            ) : null}
          </SurfaceCard>
          {live && !linked ? (
            <StyledText style={{ color: theme.colors.content.secondary }}>
              {translateDynamic('planning.savings.link.fromSelection', {
                currency: goal.data.goal.currencyCode
              })}
            </StyledText>
          ) : (
            <SurfaceCard style={styles.card}>
              <FormField
                label={translate('planning.savings.movementAmount')}
                onChangeText={setAmount}
                value={linked
                  ? hideBalances && !revealed ? translate('planning.state.hidden') : minorToMajorAmountText(linked.amountMinor, linked.currencyCode)
                  : amount}
                variant="amount"
                helperText={goal.data.goal.currencyCode}
                editable={!live && !previewing && !linked}
              />
              <TransactionDateField
                label={translate('planning.savings.movementDate')}
                value={Date.parse(`${movementDate}T12:00:00`)}
                disabled={live || previewing || Boolean(linked)}
                onChange={(timestamp) =>
                  setMovementDate(localDateFromTimestamp(timestamp))
                }
              />
            </SurfaceCard>
          )}
          {error ? (
            <StyledText accessibilityRole="alert">{error}</StyledText>
          ) : null}
          <SavingsInfo />
        </>
      )}
    </PlanningScreen>
  );
}
