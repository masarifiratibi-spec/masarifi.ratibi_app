import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { NavigationRow } from '@/design-system/components/navigation/GroupedList';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { SegmentedControl } from '@/design-system/components/navigation/NavigationControls';
import { leadingTextStyle } from '@/design-system/direction';
import { spacing } from '@/design-system/tokens';
import { formatDateTime } from '@/utils/format-financial-value';
import { currentLocale, translate, translateDynamic } from '@/localization/i18n';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import {
  smsHistoryImportStore,
  type SmsHistoryImportState,
  type SmsHistoryMonths
} from '@/services/sms-history-import-progress';

import {
  runSmsHistoryImport,
  undoSmsHistoryImport
} from './sms-history-import';
import { useSmsHistoryProgress, useTrackingStatus } from './useAutomaticTracking';

type Phase =
  | { kind: 'idle' }
  | { kind: 'running'; found: number }
  | { kind: 'done'; found: number; runId?: string; scanFailed?: boolean; undoFailed?: boolean }
  | { kind: 'failed' }
  | { kind: 'undoing' }
  | { kind: 'undone'; runId?: string; removed?: number };

const monthOptions: SmsHistoryMonths[] = [1, 3, 6];

type HistoryScreenProps = {
  run?: typeof runSmsHistoryImport;
  undo?: typeof undoSmsHistoryImport;
};

export function SmsHistoryImportScreen(props: HistoryScreenProps) {
  const session = useAppShellStore(state => state.session);
  const ownerId = session?.status === 'authenticated' ? session.userId : null;
  return <SmsHistoryImportForOwner key={ownerId} ownerId={ownerId} {...props} />;
}

function SmsHistoryImportForOwner({
  ownerId,
  run = runSmsHistoryImport,
  undo = undoSmsHistoryImport
}: HistoryScreenProps & { ownerId: string | null }) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const status = useTrackingStatus();
  const queryClient = useQueryClient();
  const [months, setMonths] = useState<SmsHistoryMonths>(3);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });

  const [runs, setRuns] = useState<SmsHistoryImportState[]>([]);
  const interacted = useRef(false);
  const busy = useRef(false);
  const selectRun = (item: SmsHistoryImportState) => {
    if (item.status === 'undone') setPhase({ kind: 'undone', runId: item.runId });
    else if (item.status !== 'running') setPhase({ kind: 'done', found: item.found, runId: item.runId, scanFailed: item.status === 'failed' });
  };
  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    void smsHistoryImportStore.list(ownerId).then(items => {
      if (!active || interacted.current) return;
      setRuns(items);
      if (items[0]) selectRun(items[0]);
    }).catch(() => { if (active && !interacted.current) setPhase({ kind: 'failed' }); });
    return () => {
      active = false;
    };
  }, [ownerId]);

  const counts = useSmsHistoryProgress(ownerId, phase.kind === 'done' ? phase.runId : undefined,
    phase.kind === 'done' ? phase.found : 0).data;
  const smsReady =
    status.isSuccess &&
    status.data?.smsTrackingEnabled === true &&
    status.data?.smsPermissionStatus === 'granted';

  const refresh = () => queryClient.invalidateQueries();

  const start = async () => {
    if (!ownerId || busy.current) return;
    interacted.current = true;
    busy.current = true;
    setPhase({ kind: 'running', found: 0 });
    const result: SmsHistoryImportState = await run(
      ownerId,
      months,
      (progress) => setPhase({ kind: 'running', found: progress.found })
    ).catch(() => ({ status: 'failed' }) as SmsHistoryImportState);
    if (result.ownerId === ownerId) {
      const stored = await smsHistoryImportStore.list(ownerId).catch(() => []);
      setRuns([result, ...stored.filter(item => item.runId !== result.runId)]);
    }
    busy.current = false;
    setPhase(
      result.status === 'done' || (result.status === 'failed' && result.runId)
        ? { kind: 'done', found: result.found, runId: result.runId, scanFailed: result.status === 'failed' }
        : { kind: 'failed' }
    );
    void refresh();
  };

  const undoRun = async () => {
    if (!ownerId || phase.kind !== 'done' || !phase.runId || busy.current) return;
    interacted.current = true;
    busy.current = true;
    setPhase({ kind: 'undoing' });
    const removed = await undo(ownerId, phase.runId).catch(() => null);
    busy.current = false;
    if (removed !== null) setRuns(previous => previous.map(item =>
      item.runId === phase.runId ? { ...item, status: 'undone' } : item));
    setPhase(
      removed === null ? { ...phase, undoFailed: true } : { kind: 'undone', runId: phase.runId, removed }
    );
    void refresh();
  };

  function runLabel(item: SmsHistoryImportState, index: number) {
    return translateDynamic('tracking.history.runLabel', {
      number: runs.length - index, date: formatDateTime(item.startedAt, currentLocale()), months: item.months
    });
  }
  const selectedIndex = phase.kind === 'done' || phase.kind === 'undone'
    ? runs.findIndex(item => item.runId === phase.runId)
    : -1;
  const selectedRun = runs[selectedIndex];
  const text = leadingTextStyle(direction);
  const secondary = { color: theme.colors.content.secondary, fontSize: 15, lineHeight: 23 };

  const hasResults = phase.kind === 'done' &&
    (phase.found > 0 || (counts?.posted ?? 0) > 0 || (counts?.review ?? 0) > 0);
  const resultStyle = selectedRun
    ? [styles.selectedRun, { backgroundColor: theme.colors.surfaces.brandSubtle, borderStartColor: theme.colors.primary, direction }]
    : [styles.block, { backgroundColor: theme.colors.surfaces.card, borderColor: theme.colors.border }];
  const resultCard = phase.kind === 'done' ? (
    <View style={resultStyle}>
      {selectedRun ? <StyledText style={[text, secondary]}>{runLabel(selectedRun, selectedIndex)}</StyledText> : null}
      <StyledText variant="subtitle" style={[text, phase.scanFailed && { color: theme.colors.status.danger }]}>
        {phase.scanFailed ? translate('tracking.history.importFailed') : phase.found
          ? translateDynamic('tracking.history.importDone', {
              count: phase.found
            })
          : translate('tracking.history.importNothing')}
      </StyledText>
      {phase.found ? (
        <StyledText variant="caption" style={[text, secondary]}>
          {translate('tracking.history.importReviewHint')}
        </StyledText>
      ) : null}
      {counts && hasResults ? <StyledText variant="body" style={text}>{translateDynamic('tracking.history.importCounts', {
        posted: counts.posted, review: counts.review, pending: Math.max(0, phase.found - counts.processed)
      })}</StyledText> : null}
      {/* Messages waiting for the owner come first: nothing from them is recorded until reviewed. */}
      {counts && counts.review > 0 ? (
        <ActionButton
          size="large"
          label={translateDynamic('tracking.history.importOpenReview', { count: counts.review })}
          onPress={() => router.push('/tracking/review')}
        />
      ) : null}
      {hasResults ? (
        <ActionButton
          label={translate('tracking.history.importOpenTransactions')}
          onPress={() => router.push('/(tabs)/transactions')}
          variant={!smsReady || (counts && counts.review > 0) ? 'secondary' : 'primary'}
        />
      ) : null}
      {phase.undoFailed ? <StyledText accessibilityRole="alert" variant="body" style={[text, { color: theme.colors.status.danger }]}>{translate('tracking.history.importFailed')}</StyledText> : null}
      {phase.runId && (phase.found > 0 || phase.scanFailed) ? (
        <ActionButton
          variant="secondary"
          label={translate('tracking.history.importUndo')}
          onPress={() => void undoRun()}
        />
      ) : null}
    </View>
  ) : phase.kind === 'undone' ? (
    <View style={resultStyle}>
      <StyledText variant="subtitle" style={text}>
        {phase.removed === undefined ? translate('tracking.history.runUndone') :
          translateDynamic('tracking.history.importUndone', { count: phase.removed })}
      </StyledText>
      {selectedRun ? <StyledText style={text}>{runLabel(selectedRun, selectedIndex)}</StyledText> : null}
    </View>
  ) : null;

  return (
    <View
      style={[styles.screen, { backgroundColor: theme.colors.surfaces.page }]}
    >
      <AppBar
        title={translate('tracking.history.importTitle')}
        onBack={() => router.back()}
        direction={direction}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <StyledText variant="body" style={text}>
          {translate('tracking.history.importIntro')}
        </StyledText>
        <StyledText variant="caption" style={[text, secondary]}>
          {translate('tracking.history.importPrivacy')}
        </StyledText>

        {status.isError ? (
          <View style={[styles.block, { backgroundColor: theme.colors.surfaces.card, borderColor: theme.colors.border }]}>
            <StyledText variant="body" style={text}>
              {translate('tracking.history.statusFailed')}
            </StyledText>
            <ActionButton
              label={translate('designSystem.action.retry')}
              loading={status.isFetching}
              onPress={() => void status.refetch()}
            />
          </View>
        ) : null}

        {!smsReady && status.isSuccess ? (
          <View style={[styles.block, { backgroundColor: theme.colors.surfaces.card, borderColor: theme.colors.border }]}>
            <StyledText variant="body" style={text}>
              {translate('tracking.history.importNeedsSms')}
            </StyledText>
            <ActionButton
              size="large"
              label={translate('tracking.history.importTurnOnSms')}
              onPress={() => router.push('/tracking')}
            />
          </View>
        ) : null}

        {smsReady && phase.kind !== 'running' && phase.kind !== 'undoing' ? (
          <View style={[styles.block, { backgroundColor: theme.colors.surfaces.card, borderColor: theme.colors.border }]}>
            <StyledText variant="subtitle" style={text}>
              {translate('tracking.history.importPeriod')}
            </StyledText>
            <SegmentedControl
              options={monthOptions.map((value) => ({
                key: String(value),
                label: translateDynamic(
                  `tracking.history.importMonths.${value}`
                )
              }))}
              selected={String(months)}
              onSelect={(key) => setMonths(Number(key) as SmsHistoryMonths)}
            />
            {phase.kind === 'failed' ? (
              <StyledText
                variant="body"
                style={[text, { color: theme.colors.status.danger }]}
              >
                {translate('tracking.history.importFailed')}
              </StyledText>
            ) : null}
            <ActionButton
              size="large"
              label={translate('tracking.history.importStart')}
              onPress={() => void start()}
            />
          </View>
        ) : null}

        {phase.kind === 'running' ? (
          <View style={[styles.block, { backgroundColor: theme.colors.surfaces.card, borderColor: theme.colors.border }]}>
            <ActionButton
              label={translate('tracking.history.importRunning')}
              loading
            />
            <StyledText variant="body" style={text}>
              {translateDynamic('tracking.history.importFoundSoFar', {
                count: phase.found
              })}
            </StyledText>
          </View>
        ) : null}

        {phase.kind === 'undoing' ? (
          <ActionButton
            label={translate('tracking.history.importUndoing')}
            loading
          />
        ) : null}

        {!selectedRun ? resultCard : null}
        {runs.length > 0 && phase.kind !== 'running' && phase.kind !== 'undoing' ? (
          <View style={[styles.history, { backgroundColor: theme.colors.surfaces.card, borderColor: theme.colors.border }]}>
            <StyledText accessibilityRole="header" variant="subtitle" style={[styles.historyTitle, text]}>
              {translate('tracking.history.runList')}
            </StyledText>
            {runs.map((item, index) => (
              <View key={item.runId ?? 'legacy'}>
                {index === selectedIndex ? resultCard : (
                  <NavigationRow
                    disabled={item.status === 'running'}
                    label={runLabel(item, index)}
                    onPress={() => selectRun(item)}
                  />
                )}
              </View>
            ))}
          </View>
        ) : null}
        {phase.kind === 'done' && !hasResults ? (
          <ActionButton
            variant="quiet"
            label={translate('tracking.history.allTransactions')}
            onPress={() => router.push('/(tabs)/transactions')}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  history: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  selectedRun: { gap: spacing.md, padding: spacing.lg, borderStartWidth: 4 },
  historyTitle: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  block: { gap: spacing.md, padding: spacing.lg, borderWidth: 1, borderRadius: 16 }
});
