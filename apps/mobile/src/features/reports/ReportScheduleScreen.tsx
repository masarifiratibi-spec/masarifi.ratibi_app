import { isFixtureModeEnabled } from '@/config/demo-mode';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/state/theme-context';
import { router } from 'expo-router';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { StyledText } from '@/components/StyledText';
import { DesignIcon } from '@/design-system/icons';
import { ActionButton } from '@/design-system/components/ActionButton';
import { ChipSelector } from '@/design-system/components/forms/ChipControls';
import { FormField } from '@/design-system/components/forms/FormField';
import { SwitchRow } from '@/design-system/components/forms/SelectionControls';
import type {
  RecipientVerification,
  ReportSchedule,
  ReportScheduleInput
} from '@/domain/reports';
import { currentLocale, translate } from '@/localization/i18n';
import { reportsService } from '@/services/reports-service';
import { usePreferenceStore } from '@/state/preferences';
import { formatDate } from '@/utils/format-financial-value';
import { useReportMutation, useReportSchedule } from './report-queries';
import { scheduleStateTitle } from './report-state';
import { makeReportScheduleDraft, reportDraftStore } from './useReportDraft';
import { useFooterKeyboardLift } from '@/design-system/useFooterKeyboardLift';
import { KeyboardAwareScrollView } from '@/design-system/components/KeyboardAwareScrollView';

const frequencies = ['monthly', 'three_months', 'half_year', 'annual'] as const;

export function ReportScheduleScreen() {
  const direction = usePreferenceStore((state) => state.direction);
  return (
    <View style={{ flex: 1 }}>
      <AppBar
        title={translate('reports.schedule.title')}
        direction={direction}
        variant="page"
        onBack={() => router.canGoBack() ? router.back() : router.replace('/reports')}
      />
      <ScheduleForm />
    </View>
  );
}

function ScheduleForm() {
  const { colors } = useTheme();
  const panel = [styles.panel, {backgroundColor: colors.surfaces.card, borderColor: colors.border}];
  const inactive = { backgroundColor: colors.surfaces.inset, borderColor: colors.border, opacity: 1 };
  const currencyCode = usePreferenceStore((state) => state.baseCurrencyCode);
  const locale = usePreferenceStore((state) => state.locale);
  const schedule = useReportSchedule();
  const [input, setInput] = useState<ReportScheduleInput>(() =>
    defaultInput(locale, currencyCode)
  );
  const [verification, setVerification] =
    useState<RecipientVerification | null>(null);
  const verify = useReportMutation((email: string) =>
    reportsService.verifyRecipient(
      email,
      `verify:${email.trim().toLowerCase()}`
    )
  );
  const save = useReportMutation((scheduleInput: ReportScheduleInput) =>
    reportsService.saveSchedule(
      scheduleInput,
      schedule.data?.version ?? null,
      `schedule:${schedule.data?.version ?? 0}:${scheduleInput.recipientEmail.trim().toLowerCase()}`
    )
  );
  const changeStatus = useReportMutation(
    (status: 'active' | 'paused' | 'disabled') =>
      reportsService.setScheduleStatus(
        status,
        schedule.data!.version,
        `schedule-status:${schedule.data!.version}:${status}`
      )
  );

  useEffect(() => {
    if (schedule.data) {
      setInput(inputFromSchedule(schedule.data));
      setVerification(schedule.data.recipient);
      return;
    }
    if (!schedule.isLoading) {
      void reportDraftStore.load().then((draft) => {
        if (draft) setInput(draft.payload);
      });
    }
  }, [schedule.data, schedule.isLoading]);

  const updateInput = <Key extends keyof ReportScheduleInput>(
    key: Key,
    value: ReportScheduleInput[Key]
  ) => {
    const next = { ...input, [key]: value };
    setInput(next);
    if (key === 'recipientEmail') setVerification(null);
    if (next.recipientEmail.trim())
      void reportDraftStore.save(
        makeReportScheduleDraft(next, schedule.data?.version ?? null)
      );
  };

  const verified =
    verification?.status === 'verified' &&
    verification.normalizedEmail === input.recipientEmail.trim().toLowerCase();
  const frequencyLabels = frequencies.map((frequency) =>
    translate(`reports.period.${frequency}`)
  );
  const languages = ['ar', 'en'] as const;
  const languageLabels = languages.map((language) =>
    translate(language === 'ar' ? 'common.arabic' : 'common.english')
  );
  const detailLevels = ['summary', 'detailed'] as const;
  const detailLabels = detailLevels.map((detailLevel) =>
    translate(`reports.schedule.${detailLevel}`)
  );

  const footerLift = useFooterKeyboardLift(true);
  return (
    <View style={{ flex: 1, paddingBottom: footerLift }}>
    <KeyboardAwareScrollView
      pinnedFooter
      style={{ flex: 1 }}
      contentContainerStyle={styles.stack}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[styles.panel, { backgroundColor: colors.surfaces.brandSubtle, borderColor: colors.surfaces.brandSubtle }]}>
      <StyledText variant="subtitle">
        {schedule.data
          ? scheduleStateTitle(schedule.data.status)
          : translate('reports.schedule.empty')}
      </StyledText>
      {schedule.data && <StyledText>{`${translate('reports.schedule.nextDelivery')}: ${schedule.data?.nextDeliveryAt ? formatDate(schedule.data.nextDeliveryAt, currentLocale()) : translate('reports.schedule.noDelivery')}`}</StyledText>}
      <StyledText>
        {translate(
          isFixtureModeEnabled()
            ? 'reports.schedule.mockNotice'
            : 'reports.schedule.liveSettings'
        )}
      </StyledText>

      </View>
      <View style={panel}>
      <FormField
        label={translate('reports.schedule.recipient')}
        autoCapitalize="none"
        autoComplete="email"
        placeholder={translate('reports.schedule.exampleAddress')}
        keyboardType="email-address"
        onChangeText={(recipientEmail) =>
          updateInput('recipientEmail', recipientEmail)
        }
        style={styles.latinInput}
        value={input.recipientEmail}
      />
      <ActionButton
        size="large"
        variant="secondary"
        style={!input.recipientEmail.trim() ? inactive : undefined}
        labelStyle={!input.recipientEmail.trim() ? { color: colors.textSecondary } : undefined}
        icon={!input.recipientEmail.trim() ? <DesignIcon decorative name="lock" color={colors.textSecondary} size="sm" /> : undefined}
        disabled={!input.recipientEmail.trim()}
        label={translate('reports.schedule.verify')}
        loading={verify.isPending}
        onPress={() =>
          verify.mutate(input.recipientEmail, {
            onSuccess: (result) => setVerification(result.value)
          })
        }
      />
      {verified ? (
        <StyledText>{translate('reports.schedule.verified')}</StyledText>
      ) : null}

      {!verified && <StyledText style={{ color: colors.textSecondary, lineHeight: 24 }}>{translate('reports.schedule.steps')}</StyledText>}
      </View>
      <View style={panel}>
      <FieldLabel label={translate('reports.schedule.frequency')} />
      <ChipSelector
        columns={2}
        options={frequencyLabels}
        selected={[translate(`reports.period.${input.frequency}`)]}
        onToggle={(label) =>
          updateInput(
            'frequency',
            frequencies[frequencyLabels.indexOf(label)] ?? input.frequency
          )
        }
      />

      {isFixtureModeEnabled() ? (
        <>
          <FormField
            label={translate('reports.schedule.deliveryDay')}
            variant="amount"
            onChangeText={(deliveryDay) =>
              updateInput('deliveryDay', Number(deliveryDay))
            }
            value={String(input.deliveryDay)}
          />
          <FieldLabel label={translate('reports.schedule.language')} />
          <ChipSelector
            options={languageLabels}
            selected={[
              translate(
                input.language === 'ar' ? 'common.arabic' : 'common.english'
              )
            ]}
            onToggle={(label) =>
              updateInput(
                'language',
                languages[languageLabels.indexOf(label)] ?? input.language
              )
            }
          />
          <FormField
            label={translate('reports.schedule.currency')}
            autoCapitalize="characters"
            maxLength={3}
            onChangeText={(nextCurrency) =>
              updateInput('currencyCode', nextCurrency.toUpperCase())
            }
            value={input.currencyCode}
          />
        </>
      ) : null}
      <FormField
        label={translate('reports.schedule.timeZone')}
        style={styles.latinInput}
        value={input.timeZone}
        autoCapitalize="none"
        onChangeText={(value) => updateInput('timeZone', value.trim())}
      />
      <StyledText>{`${translate('reports.schedule.coveredPeriod')}: ${translate(`reports.period.${input.frequency}`)}`}</StyledText>

      {isFixtureModeEnabled() ? (
        <>
          <ChipSelector
            options={detailLabels}
            selected={[translate(`reports.schedule.${input.detailLevel}`)]}
            onToggle={(label) =>
              updateInput(
                'detailLevel',
                detailLevels[detailLabels.indexOf(label)] ?? input.detailLevel
              )
            }
          />
          {input.detailLevel === 'detailed' ? (
            <StyledText>
              {translate('reports.schedule.detailWarning')}
            </StyledText>
          ) : (
            <StyledText>{translate('reports.schedule.summaryOnly')}</StyledText>
          )}
          <SwitchRow
            label={translate('reports.schedule.assistantSummary')}
            value={input.includeAssistantSummary}
            onValueChange={(value) =>
              updateInput('includeAssistantSummary', value)
            }
          />
        </>
      ) : null}
      </View>
      {save.isError || verify.isError || changeStatus.isError ? (
        <StyledText accessibilityRole="alert">
          {translate('reports.state.error')}
        </StyledText>
      ) : null}
      {schedule.isError ? (
        <ActionButton
          label={translate('reports.action.retry')}
          onPress={() => void schedule.refetch()}
        />
      ) : null}
      <LifecycleActions
        status={schedule.data?.status}
        pending={changeStatus.isPending}
        onChange={(status) => changeStatus.mutate(status)}
      />

    </KeyboardAwareScrollView>
    <View
      testID="schedule-save-footer"
      style={[styles.footer, { backgroundColor: colors.surfaces.page, borderTopColor: colors.border }]}
    >
      <ActionButton
        size="large"
        style={!verified ? inactive : undefined}
        labelStyle={!verified ? { color: colors.textSecondary } : undefined}
        variant={!verified ? "secondary" : "primary"}
        icon={!verified ? <DesignIcon decorative name="lock" color={colors.textSecondary} size="sm" /> : undefined}
        disabled={!verified}
        label={translate('reports.action.saveSchedule')}
        loading={save.isPending}
        onPress={() => save.mutate(input)}
      />
    </View>
    </View>
  );
}

function FieldLabel({ label }: { label: string }) {
  return (
    <StyledText accessible={false} variant="subtitle">
      {label}
    </StyledText>
  );
}

function LifecycleActions({
  status,
  pending,
  onChange
}: {
  status?: 'verification_required' | 'active' | 'paused' | 'disabled';
  pending: boolean;
  onChange: (status: 'active' | 'paused' | 'disabled') => void;
}) {
  if (!status || status === 'verification_required') return null;
  return (
    <View style={styles.choices}>
      {status === 'active' ? (
        <ActionButton
          label={translate('reports.schedule.pause')}
          loading={pending}
          onPress={() => onChange('paused')}
          variant="secondary"
        />
      ) : null}
      {status === 'paused' ? (
        <ActionButton
          label={translate('reports.schedule.resume')}
          loading={pending}
          onPress={() => onChange('active')}
          variant="secondary"
        />
      ) : null}
      {status !== 'disabled' ? (
        <ActionButton
          label={translate('reports.schedule.disable')}
          loading={pending}
          onPress={() => onChange('disabled')}
          variant="destructive"
        />
      ) : null}
    </View>
  );
}

function defaultInput(
  language: 'ar' | 'en',
  currencyCode: string
): ReportScheduleInput {
  return {
    recipientEmail: '',
    frequency: 'monthly',
    language,
    currencyCode,
    deliveryDay: 1,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Riyadh',
    includeAssistantSummary: false,
    detailLevel: 'summary'
  };
}

function inputFromSchedule(schedule: ReportSchedule): ReportScheduleInput {
  return {
    recipientEmail: schedule.recipient.normalizedEmail,
    frequency: schedule.frequency,
    language: schedule.language,
    currencyCode: schedule.currencyCode,
    deliveryDay: schedule.deliveryDay,
    timeZone: schedule.timeZone,
    includeAssistantSummary: schedule.includeAssistantSummary,
    detailLevel: schedule.detailLevel,
    status: schedule.status
  };
}

const styles = StyleSheet.create({
  latinInput: { writingDirection: 'ltr' },
  panel: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
  footer: { paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  stack: { gap: 12, padding: 16 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }
});
