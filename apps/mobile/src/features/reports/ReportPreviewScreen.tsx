import { isFixtureModeEnabled } from '@/config/demo-mode';
import { useReportAnchorDate } from './useReportAnchorDate';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Platform, Share, ScrollView, StyleSheet, View } from 'react-native';

import { DesignIcon } from '@/design-system/icons';
import { useTheme } from '@/state/theme-context';
import { router } from 'expo-router';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import type { ReportBreakdown, ReportOutputAttempt } from '@/domain/reports';
import { currentLocale, translate, type MessageKey } from '@/localization/i18n';
import { useAppShellStore } from '@/state/app-shell';
import { reportsService } from '@/services/reports-service';
import { usePreferenceStore } from '@/state/preferences';
import { useCoreFinanceViewState } from '@/state/core-finance-view-state';
import { useAccounts } from '@/features/core-finance/core-finance-queries';
import { useReportsViewState } from '@/state/reports-view-state';
import {
  formatDate,
  formatDateTime,
  formatMinorAmount
} from '@/utils/format-financial-value';
import {
  useReportAttempt,
  useReportInput,
  useReportMutation,
  useReportPreview,
  useReportSchedule
} from './report-queries';
import { outputStateTitle, reportStateTitle } from './report-state';
import { pdfClearance, ReportPdfExport } from './ReportPdfExport';
import { reportBreakdownItemLabel } from './report-labels';

type OutputRequest = Parameters<typeof reportsService.requestOutput>[0];
let outputOperationSequence = 0;

export function ReportPreviewScreen() {
  const fixtureMode = isFixtureModeEnabled();
  const anchorDate = useReportAnchorDate();
  const baseCurrencyCode = usePreferenceStore(
    (state) => state.baseCurrencyCode
  );
  const selectedAccountId = useCoreFinanceViewState(
    (state) => state.selectedAccountId
  );
  const accounts = useAccounts(false);
  const currencyCode =
    accounts.data?.find((account) => account.id === selectedAccountId)
      ?.currencyCode ?? baseCurrencyCode;
  const locale = usePreferenceStore((state) => state.locale);
  const selectedKind = useReportsViewState((state) => state.selectedKind);
  const schedule = useReportSchedule();
  const direction = usePreferenceStore((state) => state.direction);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const downloadFlight = useRef(false);
  const [pendingOutput, setPendingOutput] = useState<{
    id: string;
    kind: 'send_test' | 'send_now' | 'download' | 'share';
    owner: string | null | undefined;
  } | null>(null);
  const [currentOutput, setCurrentOutput] = useState<{
    owner: string | null | undefined;
    value: ReportOutputAttempt;
  } | null>(null);
  const owner = useAppShellStore((state) => state.session?.userId);
  const pendingAttempt = useReportAttempt(
    pendingOutput?.owner === owner ? pendingOutput?.id : undefined
  );
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [detailLevel, setDetailLevel] = useState<'summary' | 'detailed'>(
    isFixtureModeEnabled()
      ? (schedule.data?.detailLevel ?? 'summary')
      : 'summary'
  );
  const recipientEmail =
    schedule.data?.recipient.status === 'verified'
      ? schedule.data.recipient.normalizedEmail
      : null;
  const input = {
    ...useReportInput(
      selectedKind,
      anchorDate,
      currencyCode,
      selectedAccountId ? [selectedAccountId] : []
    ),
    language: locale,
    detailLevel,
    recipientEmail
  };
  const preview = useReportPreview(input);
  const output = useReportMutation((request: OutputRequest) =>
    reportsService.requestOutput(
      request,
      `report-output:${request.kind}:${Date.now()}:${++outputOperationSequence}`
    )
  );

  const submit = (kind: 'send_test' | 'send_now' | 'download' | 'share') => {
    if (preview.data)
      output.mutate(
        { kind, previewId: preview.data.previewId },
        {
          onSuccess: (result) => {
            if (owner !== useAppShellStore.getState().session?.userId) return;
            setCurrentOutput({ owner, value: result.value });
            setPendingOutput({
              id: result.value.id,
              kind,
              owner: useAppShellStore.getState().session?.userId
            });
          }
        }
      );
  };
  const download = useCallback(
    async (
      attempt: ReportOutputAttempt,
      kind: 'download' | 'share' = 'download'
    ) => {
      if (downloadFlight.current) return;
      downloadFlight.current = true;
      const owner = useAppShellStore.getState().session?.userId;
      setDownloading(true);
      setDownloadFailed(false);
      try {
        const fresh = await reportsService.getAttempt(attempt.id);
        if (owner !== useAppShellStore.getState().session?.userId) return;
        if (
          fresh.id !== attempt.id ||
          fresh.status !== 'ready' ||
          !fresh.downloadUrl ||
          (fresh.downloadUrlExpiresAt ?? 0) <= Date.now()
        )
          throw new Error('REPORT_NOT_READY');
        if (kind === 'share')
          await Share.share({
            message: fresh.downloadUrl,
            url: fresh.downloadUrl
          });
        else await Linking.openURL(fresh.downloadUrl);
      } catch {
        if (owner === useAppShellStore.getState().session?.userId)
          setDownloadFailed(true);
      } finally {
        downloadFlight.current = false;
        setDownloading(false);
      }
    },
    []
  );
  useEffect(() => {
    if (!pendingOutput) return;
    const attempt = pendingAttempt.data;
    if (attempt && attempt.id !== pendingOutput.id) {
      setPendingOutput(null);
      setDownloadFailed(true);
      return;
    }
    if (!attempt || ['scheduled', 'sending'].includes(attempt.status)) return;
    setPendingOutput(null);
    if (pendingOutput.owner !== useAppShellStore.getState().session?.userId)
      return;
    setCurrentOutput({ owner: pendingOutput.owner, value: attempt });
    if (attempt.status === 'failed') setDownloadFailed(true);
    else if (
      !isFixtureModeEnabled() &&
      attempt.status === 'ready' &&
      (pendingOutput.kind === 'download' || pendingOutput.kind === 'share')
    )
      void download(attempt, pendingOutput.kind);
  }, [pendingAttempt.data, pendingOutput, download]);
  const snapshot = preview.data?.snapshot;
  const { colors } = useTheme();
  const panel = [styles.panel, { backgroundColor: colors.surfaces.card, borderColor: colors.border }];

  return (
    <View style={styles.screen}>
      <AppBar
        title={translate('reports.preview.title')}
        direction={direction}
        variant="page"
        onBack={() => router.canGoBack() ? router.back() : router.replace('/reports')}
      />
      <ScrollView
        testID="report-preview-scroll"
        style={{ flex: 1 }}
        contentContainerStyle={styles.stack}
      >
        {snapshot ? (
          <View style={styles.details}>
            <View style={[styles.panel,{backgroundColor:colors.surfaces.brandSubtle,borderColor:colors.borders.strong}]}>
            <StyledText variant="subtitle">{translate('reports.preview.summaryHeading')}</StyledText>
            <StyledText>{`${translate('reports.preview.period')}: ${formatDate(snapshot.period.startInstant, currentLocale(), snapshot.period.timeZone)} – ${formatDate(snapshot.period.endExclusiveInstant - 1, currentLocale(), snapshot.period.timeZone)}`}</StyledText>
            <View style={{flexDirection:'row',direction,gap:8,alignItems:'center'}}>
              <DesignIcon decorative name={snapshot.dataState === 'partial' ? 'warning' : 'info'} color={snapshot.dataState === 'partial' ? colors.status.warning : colors.primary} size="md"/>
              <StyledText variant="subtitle" style={{ flexShrink: 1 }}>{reportStateTitle(snapshot.dataState)}</StyledText>
            </View>
            {snapshot.dataState === 'partial' && (
              <StyledText variant="body" style={{ color: colors.textSecondary }}>
                {translate('reports.pdf.partialHint')}
              </StyledText>
            )}
            </View>
            <View style={panel}>
            {(['income', 'expense', 'netCashFlow'] as const).map((metric) => (
              <View key={metric} style={[styles.line, {direction, borderColor:colors.border}]}><StyledText style={styles.lineLabel}>
                {translate(`reports.metric.${metric}`)}</StyledText><StyledText
                    variant="subtitle"
                    accessibilityLabel={hideBalances ? translate('designSystem.privacy.hidden') : undefined}
                  >
                {hideBalances
                  ? '••••'
                  : snapshot.summary[metric].value
                    ? formatMinorAmount(
                        snapshot.summary[metric].value.minorUnits,
                        snapshot.currencyCode,
                        currentLocale()
                      )
                    : '—'}
              </StyledText></View>
            ))}
            </View>
        <View style={panel}>
        <StyledText variant="subtitle">
          {translate('reports.preview.privacy')}
        </StyledText>
        <StyledText>{`${translate('reports.preview.privacyWarning')}: ${translate('reports.preview.emailWarning')}`}</StyledText>
            {fixtureMode && (
              <StyledText>
                {`${translate('reports.preview.recipient')}: ${recipientEmail ?? translate('reports.preview.notSet')}`}
              </StyledText>
            )}
        </View>
            {snapshot.breakdowns.some(section => section.items.length > 0) && <View style={panel}>
            <StyledText variant="subtitle">{translate('reports.preview.breakdownHeading')}</StyledText>
            {snapshot.breakdowns
              .flatMap(({ dimension, items }) =>
                items.map((item) => ({ dimension, item }))
              )
              .map(({ dimension, item }) => (
                <View key={`${dimension}:${item.id}`} style={[styles.line, {direction,borderColor: colors.border}]}><StyledText style={styles.lineLabel}>
                  {dimension === 'category'
                    ? reportBreakdownItemLabel(item, snapshot.language)
                    : item.label}
                  </StyledText><StyledText
                    variant="subtitle"
                    accessibilityLabel={hideBalances ? translate('designSystem.privacy.hidden') : undefined}
                  >
                  {hideBalances
                    ? '••••'
                    : item.value.value
                      ? formatMinorAmount(
                          item.value.value.minorUnits,
                          snapshot.currencyCode,
                          currentLocale()
                        )
                      : '—'}
                </StyledText></View>
              ))}
            </View>}
            <View style={panel}>
              <StyledText variant="subtitle">{translate('reports.preview.settingsHeading')}</StyledText>
              {[
                [translate('reports.preview.generated'), formatDateTime(snapshot.generatedAt, currentLocale())],
                [translate('reports.preview.dataAsOf'), formatDateTime(snapshot.dataAsOf, currentLocale())],
                [translate('reports.preview.language'), translate(snapshot.language === 'ar' ? 'common.arabic' : 'common.english')],
                [translate('reports.preview.currency'), snapshot.currencyCode],
                [translate('reports.preview.sections'), snapshot.breakdowns.map((item: ReportBreakdown) =>
                  translate(`reports.dimension.${item.dimension}` as MessageKey)
                ).join(snapshot.language === 'ar' ? '، ' : ', ')],
                [translate('reports.preview.detail'), translate(`reports.schedule.${snapshot.detailLevel}` as MessageKey)]
              ].map(([label, value]) => (
                <View accessible key={label} accessibilityLabel={`${label}: ${value}`}
                  style={[styles.setting, { direction }]}>
                  <StyledText style={{ color: colors.textSecondary }}>{label}</StyledText>
                  <StyledText style={styles.settingValue}>{value}</StyledText>
                </View>
              ))}
            </View>
          </View>
        ) : (
          <StyledText>
            {translate(
              (preview.error as { code?: string } | null)?.code ===
                'report_account_scope_unavailable'
                ? 'reports.preview.accountScopeUnavailable'
                : preview.isError
                  ? 'reports.state.error'
                  : 'reports.state.loading'
            )}
          </StyledText>
        )}

        {!snapshot && <View style={panel}>
        <StyledText variant="subtitle">
          {translate('reports.preview.privacy')}
        </StyledText>
        <StyledText>{`${translate('reports.preview.privacyWarning')}: ${translate('reports.preview.emailWarning')}`}</StyledText>
        </View>}
        {isFixtureModeEnabled() ? (
          <View style={styles.actions}>
            <ActionButton
              label={translate('reports.schedule.summary')}
              onPress={() => setDetailLevel('summary')}
              variant="secondary"
            />
            <ActionButton
              label={translate('reports.schedule.detailed')}
              onPress={() => setDetailLevel('detailed')}
              variant="secondary"
            />
          </View>
        ) : null}
        {isFixtureModeEnabled() ? (
          <StyledText>{translate('reports.preview.mockNotice')}</StyledText>
        ) : null}

        {fixtureMode ? (
          <View style={styles.actions}>
            <ActionButton
              size="large"
              disabled={
                !preview.data ||
                !recipientEmail ||
                output.isPending ||
                downloading
              }
              label={translate('reports.action.sendTest')}
              onPress={() => submit('send_test')}
            />
            <ActionButton
              size="large"
              disabled={
                !preview.data ||
                !recipientEmail ||
                output.isPending ||
                downloading
              }
              label={translate('reports.action.sendNow')}
              onPress={() => submit('send_now')}
            />
            <ActionButton
              disabled={!preview.data || output.isPending || downloading}
              label={translate('reports.action.download')}
              onPress={() => submit('download')}
              variant="secondary"
            />
            <ActionButton
              disabled={!preview.data || output.isPending || downloading}
              label={translate('reports.action.share')}
              onPress={() => submit('share')}
              variant="secondary"
            />
          </View>
        ) : null}

        {currentOutput && currentOutput.owner === owner ? (
          <StyledText accessibilityLiveRegion="polite">
            {outputStateTitle(currentOutput.value.status)}
          </StyledText>
        ) : null}
        {output.isError || downloadFailed ? (
          <StyledText accessibilityRole="alert">
            {translate('reports.state.error')}
          </StyledText>
        ) : null}
        {pendingAttempt.isError ? (
          <ActionButton
            label={translate('reports.action.retry')}
            loading={pendingAttempt.isFetching}
            onPress={() => void pendingAttempt.refetch()}
          />
        ) : null}
      </ScrollView>
      {!fixtureMode && (
        <View
          testID="report-preview-export"
          style={[
            styles.exportArea,
            Platform.OS === 'ios' && direction === 'rtl' && styles.iosRtlExportArea,
            { borderTopColor: colors.border }
          ]}
        >
          <StyledText style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 22 }}>
            {translate('reports.pdf.reviewHint')}
          </StyledText>
          <ReportPdfExport input={input} offline={!preview.data && preview.isError} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  exportArea: {
    direction: 'ltr',
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: pdfClearance,
    paddingLeft: 16,
    paddingRight: pdfClearance + 8,
    paddingVertical: 12,
    justifyContent: 'center'
  },
  iosRtlExportArea: { paddingLeft: pdfClearance + 8, paddingRight: 16 },
  stack: { gap: 12, padding: 16 },
  panel: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1 },
  lineLabel: { flexGrow: 1, flexBasis: 136 },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 4,
    minHeight: 40,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth
  },
  setting: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 },
  settingValue: { fontWeight: '600', flexShrink: 1 },
  details: { gap: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }
});
