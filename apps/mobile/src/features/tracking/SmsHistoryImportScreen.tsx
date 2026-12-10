import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { SegmentedControl } from '@/design-system/components/navigation/NavigationControls';
import { leadingTextStyle } from '@/design-system/direction';
import { spacing } from '@/design-system/tokens';
import { translate, translateDynamic } from '@/localization/i18n';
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
  | { kind: 'done'; found: number; runId?: string; undoFailed?: boolean }
  | { kind: 'failed' }
  | { kind: 'undoing' }
  | { kind: 'undone'; removed: number };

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

  // Show the last finished run so the user can still undo it after leaving the screen.
  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    void smsHistoryImportStore.load(ownerId).then((last) => {
      if (active && last && (last.status === 'done' || (last.status === 'failed' && last.found > 0)))
        setPhase({ kind: 'done', found: last.found, runId: last.runId });
    });
    return () => {
      active = false;
    };
  }, [ownerId]);

  const counts = useSmsHistoryProgress(ownerId, phase.kind === 'done' ? phase.runId : undefined,
    phase.kind === 'done' ? phase.found : 0).data;
  const smsReady =
    status.data?.smsTrackingEnabled === true &&
    status.data?.smsPermissionStatus === 'granted';

  const refresh = () => queryClient.invalidateQueries();

  const start = async () => {
    if (!ownerId) return;
    setPhase({ kind: 'running', found: 0 });
    const result: SmsHistoryImportState = await run(
      ownerId,
      months,
      (progress) => setPhase({ kind: 'running', found: progress.found })
    ).catch(() => ({ status: 'failed' }) as SmsHistoryImportState);
    setPhase(
      result.status === 'done' || (result.status === 'failed' && result.found > 0)
        ? { kind: 'done', found: result.found, runId: result.runId }
        : { kind: 'failed' }
    );
    void refresh();
  };

  const undoRun = async () => {
    if (!ownerId || phase.kind !== 'done' || !phase.runId) return;
    setPhase({ kind: 'undoing' });
    const removed = await undo(ownerId, phase.runId).catch(() => null);
    setPhase(
      removed === null ? { ...phase, undoFailed: true } : { kind: 'undone', removed }
    );
    void refresh();
  };

  const text = leadingTextStyle(direction);
  const secondary = { color: theme.colors.content.secondary };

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

        {!smsReady && status.isSuccess ? (
          <View style={styles.block}>
            <StyledText variant="body" style={text}>
              {translate('tracking.history.importNeedsSms')}
            </StyledText>
            <ActionButton
              label={translate('tracking.history.importTurnOnSms')}
              onPress={() => router.push('/tracking')}
            />
          </View>
        ) : null}

        {smsReady && (phase.kind === 'idle' || phase.kind === 'failed') ? (
          <View style={styles.block}>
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
              label={translate('tracking.history.importStart')}
              onPress={() => void start()}
            />
          </View>
        ) : null}

        {phase.kind === 'running' ? (
          <View style={styles.block}>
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

        {phase.kind === 'done' ? (
          <View style={styles.block}>
            <StyledText variant="subtitle" style={text}>
              {phase.found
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
            <ActionButton
              label={translate('tracking.history.importOpenTransactions')}
              onPress={() => router.push('/(tabs)/transactions')}
            />
            {phase.undoFailed ? <StyledText variant="body">{translate('tracking.history.importFailed')}</StyledText> : null}
            {counts ? <StyledText variant="body">{translateDynamic('tracking.history.importCounts', {
              posted: counts.posted, review: counts.review, pending: Math.max(0, phase.found - counts.processed)
            })}</StyledText> : null}
            {phase.runId && phase.found ? (
              <ActionButton
                variant="secondary"
                label={translate('tracking.history.importUndo')}
                onPress={() => void undoRun()}
              />
            ) : null}
          </View>
        ) : null}

        {phase.kind === 'undoing' ? (
          <ActionButton
            label={translate('tracking.history.importUndoing')}
            loading
          />
        ) : null}

        {phase.kind === 'undone' ? (
          <StyledText variant="subtitle" style={text}>
            {translateDynamic('tracking.history.importUndone', {
              count: phase.removed
            })}
          </StyledText>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md },
  block: { gap: spacing.md, marginTop: spacing.sm }
});
