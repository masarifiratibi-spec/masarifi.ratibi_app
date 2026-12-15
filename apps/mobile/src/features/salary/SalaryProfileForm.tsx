import { parseUserAmountToMinor as parseAmountToMinor } from '@/domain/user-amount';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, View } from 'react-native';

import { PlanningArchiveAction } from '@/features/financial-planning/PlanningArchiveAction';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { FormField } from '@/design-system/components/forms/FormField';
import { Toggle } from '@/design-system/components/forms/SelectionControls';
import { DesignIcon } from '@/design-system/icons';
import { layoutDirectionStyle, leadingTextStyle } from '@/design-system/direction';
import {
  minTouchTarget,
  radius,
  spacing
} from '@/design-system/tokens';
import { minorToMajorAmountText } from '@/domain/currencies';
import { type Account } from '@/domain/core-finance';
import { normalizeLocalizedNumber } from '@/domain/localized-number';
import { useAccounts } from '@/features/core-finance/core-finance-queries';
import {
  PlanningScreen,
  PlanningState
} from '@/features/financial-planning/PlanningScaffold';
import { usePlanningFormDraft } from '@/features/financial-planning/usePlanningDraft';
import { currentLocale, translate } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { SalaryJourneyTop } from './SalaryJourneyTop';
import { usePlanningMutation, useSalaryProfile } from './salary-queries';

type EditableField = 'amount' | 'salaryDay' | 'sourceName' | 'account';

export function SalaryProfileForm() {
  const router = useRouter();
  const accounts = useAccounts();
  const profile = useSalaryProfile();
  const profileSnapshotReadable = hasReadableSnapshot(profile);
  const theme = useTheme();
  const storedDirection = usePreferenceStore((state) => state.direction);
  const direction = currentLocale() === 'ar' ? 'rtl' : storedDirection;
  const baseCurrencyCode = usePreferenceStore(
    (state) => state.baseCurrencyCode
  );
  const [amount, setAmount] = useState('');
  const [salaryDay, setSalaryDay] = useState('1');
  const [otherDay, setOtherDay] = useState(false);
  const [sourceName, setSourceName] = useState('');
  const [accountId, setAccountId] = useState('');
  const [automaticDetectionEnabled, setAutomaticDetectionEnabled] =
    useState(false);
  const [editingField, setEditingField] = useState<EditableField | null>(null);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const privateAmount = hideBalances && !revealed;
  useEffect(() => {
    if (!hideBalances) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        setEditingField((current) => current === 'amount' ? null : current);
      }
    });
    return () => subscription.remove();
  }, [hideBalances]);
  const [error, setError] = useState<string>();
  const [savedPayload, setSavedPayload] = useState<string>();
  const profileLoaded = useRef(false);
  const selectedAccount = accountId
    ? accounts.data?.find((account: Account) => account.id === accountId)
    : accounts.data?.find((account: Account) =>
        !profile.data || account.currencyCode === profile.data.currencyCode
      );
  const currencyCode =
    selectedAccount?.currencyCode ??
    profile.data?.currencyCode ??
    baseCurrencyCode;
  const amountMinor = parseAmountToMinor(
    normalizeLocalizedNumber(amount),
    currencyCode
  );
  const payload = {
    amount,
    salaryDay,
    sourceName,
    accountId,
    automaticDetectionEnabled
  };
  const payloadKey = JSON.stringify(payload);
  const saved = savedPayload === payloadKey;
  const amountDisplay = amountMinor
    ? formatMinorAmount(amountMinor, currencyCode, currentLocale()).replace(
        '\u00a0',
        ' '
      )
    : `${amount || '0'} ${currencyCode}`;
  const save = usePlanningMutation(
    (input: Parameters<typeof financialPlanningService.saveSalaryProfile>[0]) =>
      financialPlanningService.saveSalaryProfile(
        input,
        `salary-profile:${Date.now()}`
      )
  );

  useEffect(() => {
    if (
      profileLoaded.current ||
      profile.isLoading ||
      (profile.isError && !profileSnapshotReadable)
    )
      return;
    profileLoaded.current = true;
    if (!profile.data) return;
    setAmount(
      minorToMajorAmountText(
        profile.data.expectedAmountMinor,
        profile.data.currencyCode
      )
    );
    setSalaryDay(String(profile.data.salaryDay));
    setSourceName(profile.data.sourceName);
    setAccountId(profile.data.receivingAccountId ?? '');
    setAutomaticDetectionEnabled(profile.data.automaticDetectionEnabled);
  }, [
    profile.data,
    profile.isLoading,
    profile.isError,
    profileSnapshotReadable
  ]);

  const { draftReady, discardDraft } = usePlanningFormDraft({
    id: 'planning-form-salary',
    kind: 'salary',
    entityId: null,
    payload,
    meaningful: !saved && Boolean(amount || sourceName || accountId),
    enabled:
      !profile.isLoading && (!profile.isError || hasReadableSnapshot(profile)),
    restore: (payload) => {
      const draft = payload as Partial<{
        amount: string;
        salaryDay: string;
        sourceName: string;
        accountId: string;
        automaticDetectionEnabled: boolean;
      }>;
      if (typeof draft.amount === 'string') setAmount(draft.amount);
      if (typeof draft.salaryDay === 'string') setSalaryDay(draft.salaryDay);
      if (typeof draft.sourceName === 'string') setSourceName(draft.sourceName);
      if (typeof draft.accountId === 'string') setAccountId(draft.accountId);
      if (typeof draft.automaticDetectionEnabled === 'boolean')
        setAutomaticDetectionEnabled(draft.automaticDetectionEnabled);
    },
    onError: () => setError(translate('planning.state.error'))
  });

  useEffect(() => {
    if (saved) {
      let active = true;
      void discardDraft().then(() => {
        if (active) router.replace('/salary');
      }).catch(() => setError(translate('planning.state.error')));
      return () => { active = false; };
    }
  }, [saved, discardDraft, router]);

  const submit = () => {
    if (save.isPending) return;
    const expectedAmountMinor = amountMinor;
    const dayText = normalizeLocalizedNumber(salaryDay);
    const day = Number(dayText);
    if (
      !/^\d{1,2}$/.test(dayText) ||
      !Number.isInteger(day) ||
      day < 1 ||
      day > 31
    ) {
      setError(translate('planning.salary.dayHelper'));
      return;
    }
    const receivingAccountId = selectedAccount?.id;
    if (
      expectedAmountMinor === null ||
      expectedAmountMinor <= 0 ||
      !sourceName.trim() ||
      !receivingAccountId
    ) {
      setError(translate('planning.validation.required'));
      return;
    }
    setError(undefined);
    save.mutate(
      {
        expectedAmountMinor,
        currencyCode,
        salaryDay: day,
        sourceName: sourceName.trim(),
        receivingAccountId,
        automaticDetectionEnabled
      },
      {
        onSuccess: () => {
          setSavedPayload(payloadKey);
        },
        onError: () => setError(translate('planning.state.error'))
      }
    );
  };

  const toggleField = (field: EditableField) =>
    setEditingField((current) => (current === field ? null : field));

  return (
    <PlanningScreen
      backgroundColor={theme.colors.surfaces.page}
      hideHeader
      titleKey="planning.salary.setup"
    >
      <SalaryJourneyTop onBack={() => router.back()} />
      {(accounts.isError && !hasReadableSnapshot(accounts)) ||
      (profile.isError && !hasReadableSnapshot(profile)) ? (
        <PlanningState
          state="error"
          onRetry={() => {
            void accounts.refetch();
            void profile.refetch();
          }}
        />
      ) : accounts.isLoading || profile.isLoading || !draftReady ? (
        <PlanningState state="loading" />
      ) : (
        <>
          <View style={[styles.intro, { direction }]}>
            <StyledText
              style={{ color: theme.colors.content.secondary }}
              variant="caption"
            >
              {translate('planning.salary.detailsGroup')}
            </StyledText>
            <StyledText accessibilityRole="header" variant="headline">
              {translate('planning.salary.setup')}
            </StyledText>
            <StyledText style={{ color: theme.colors.content.secondary }}>
              {translate('planning.salary.setupSubtitle')}
            </StyledText>
          </View>

          <View style={[styles.fields, { direction }]}>
            <SalarySettingRow
              direction={direction}
              editableText
              expanded={editingField === 'amount'}
              label={translate('planning.salary.amount')}
              onPress={() => toggleField('amount')}
              value={privateAmount ? translate('planning.state.hidden') : amountDisplay}
              valueDirection={privateAmount ? direction : 'ltr'}
            >
              <FormField
                autoFocus
                helperText={currencyCode}
                label={translate('planning.salary.amount')}
                labelPlacement="accessibility-only"
                onChangeText={setAmount}
                style={{ textAlign: direction === 'rtl' ? 'right' : 'left' }}
                value={amount}
                variant="amount"
              />
            </SalarySettingRow>
            <SalarySettingRow
              direction={direction}
              expanded={editingField === 'salaryDay'}
              label={translate('planning.salary.day')}
              onPress={() => toggleField('salaryDay')}
              value={salaryDay}
              valueDirection="ltr"
            >
              <SalaryDayOptions
                direction={direction}
                value={salaryDay}
                other={otherDay || !SALARY_DAY_PRESETS.includes(normalizeLocalizedNumber(salaryDay))}
                onSelect={(day) => {
                  setOtherDay(false);
                  setSalaryDay(day);
                  setEditingField(null);
                }}
                onOther={() => {
                  setOtherDay(true);
                  if (SALARY_DAY_PRESETS.includes(normalizeLocalizedNumber(salaryDay))) setSalaryDay('');
                }}
              />
              {otherDay || !SALARY_DAY_PRESETS.includes(normalizeLocalizedNumber(salaryDay)) ? (
                <FormField
                  autoFocus
                  helperText={translate('planning.salary.dayHelper')}
                  keyboardType="number-pad"
                  label={translate('planning.salary.day')}
                  labelPlacement="accessibility-only"
                  onChangeText={setSalaryDay}
                  style={{ textAlign: direction === 'rtl' ? 'right' : 'left' }}
                  value={salaryDay}
                  variant="amount"
                />
              ) : null}
            </SalarySettingRow>
            <SalarySettingRow
              direction={direction}
              expanded={editingField === 'account'}
              label={translate('planning.salary.account')}
              onPress={() => toggleField('account')}
              value={
                selectedAccount?.name ?? translate('reports.state.unavailable')
              }
              valueDirection={direction}
            >
              <InlineAccountOptions
                accounts={accounts.data ?? []}
                direction={direction}
                selectedId={selectedAccount?.id}
                onSelect={(account) => {
                  setAccountId(account.id);
                  setEditingField(null);
                }}
              />
            </SalarySettingRow>
            <SalarySettingRow
              direction={direction}
              editableText
              expanded={editingField === 'sourceName'}
              label={translate('planning.salary.source')}
              onPress={() => toggleField('sourceName')}
              value={sourceName}
              valueDirection={direction}
            >
              <FormField
                autoFocus
                label={translate('planning.salary.source')}
                labelPlacement="accessibility-only"
                maxLength={120}
                onChangeText={setSourceName}
                style={{
                  textAlign: direction === 'rtl' ? 'right' : 'left',
                  writingDirection: direction
                }}
                value={sourceName}
              />
            </SalarySettingRow>
            <View
              style={[
                styles.switchRow,
                {
                  backgroundColor: theme.colors.surfaceMuted,
                  borderColor: theme.colors.border
                }
              ]}
            >
              <View
                style={[
                  styles.switchCopy,
                  {
                    alignItems: 'flex-start'
                  }
                ]}
              >
                <StyledText
                  style={[
                    styles.switchLabel,
                    {
                      textAlign:
                        Platform.OS === 'ios' && direction === 'rtl' ? 'right' : 'left',
                      writingDirection: direction
                    }
                  ]}
                  variant="subtitle"
                >
                  {translate('planning.salary.automaticDetection')}
                </StyledText>
                <StyledText
                  style={{
                    color: theme.colors.content.secondary,
                    textAlign:
                      Platform.OS === 'ios' && direction === 'rtl' ? 'right' : 'left',
                    writingDirection: direction
                  }}
                  variant="caption"
                >
                  {translate('planning.salary.automaticDetectionSubtitle')}
                </StyledText>
              </View>
              <Toggle
                accessibilityLabel={translate(
                  'planning.salary.automaticDetection'
                )}
                onValueChange={setAutomaticDetectionEnabled}
                value={automaticDetectionEnabled}
              />
            </View>
          </View>

          {error ? (
            <StyledText
              accessibilityRole="alert"
              style={{ color: theme.colors.status.danger }}
            >
              {error}
            </StyledText>
          ) : null}
          <ActionButton
            size="large"
            label={translate('planning.action.save')}
            loading={save.isPending}
            onPress={submit}
            style={styles.saveButton}
          />
          {profile.data?.status === 'active' ? (
            <View style={{marginTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.colors.border, paddingTop: 12}}>
            <PlanningArchiveAction appearance="row" kind="salary"  id={profile.data.id} version={profile.data.version} name={profile.data.sourceName} />
            </View>
          ) : null}
          {saved ? (
            <StyledText
              accessibilityRole="alert"
              style={{ color: theme.colors.status.success }}
            >
              {translate('planning.state.saved')}
            </StyledText>
          ) : null}
        </>
      )}
    </PlanningScreen>
  );
}

function SalarySettingRow({
  editableText = false,
  direction,
  expanded,
  label,
  value,
  valueDirection,
  onPress,
  children
}: {
  direction: 'ltr' | 'rtl';
  editableText?: boolean;
  expanded: boolean;
  label: string;
  value: string;
  valueDirection: 'ltr' | 'rtl';
  onPress: () => void;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <StyledText
        style={{
          textAlign: Platform.OS === 'ios' && direction === 'rtl' ? 'right' : 'left',
          writingDirection: direction
        }}
        variant="subtitle"
      >
        {label}
      </StyledText>
      <Pressable
        accessibilityLabel={`${label} ${value}`}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onPress}
        style={({ pressed }) => [
          styles.settingRow,
          {
            backgroundColor: pressed || expanded
              ? theme.colors.surfaceMuted
              : theme.colors.surfaces.card,
            borderColor: expanded ? theme.colors.primary : theme.colors.border,
            direction
          }
        ]}
      >
        <StyledText
          style={[
            styles.rowValue,
            {
              textAlign: Platform.OS === 'ios' && direction === 'rtl' ? 'right' : 'left',
              writingDirection: valueDirection
            }
          ]}
        >
          {value || '—'}
        </StyledText>
        <DesignIcon
          name={editableText && !expanded ? 'edit' : 'chevronDown'}
          decorative
          color={theme.colors.content.secondary}
          style={expanded ? styles.expandedChevron : undefined}
        />
      </Pressable>
      {expanded ? (
        <View style={[styles.inlineEditor, { direction }]}>{children}</View>
      ) : null}
    </View>
  );
}

function InlineAccountOptions({
  accounts,
  direction,
  selectedId,
  onSelect
}: {
  accounts: Account[];
  direction: 'ltr' | 'rtl';
  selectedId?: string;
  onSelect: (account: Account) => void;
}) {
  const theme = useTheme();
  return (
    <View>
      {accounts
        .filter((account) => account.status === 'active')
        .map((account, index) => {
          const selected = account.id === selectedId;
          return (
            <Pressable
              key={account.id}
              accessibilityLabel={`${account.name}, ${account.currencyCode}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => onSelect(account)}
              style={({ pressed }) => [
                styles.accountOption,
                { direction },
                index > 0 && {
                  borderTopColor: theme.colors.border,
                  borderTopWidth: StyleSheet.hairlineWidth
                },
                pressed && { backgroundColor: theme.colors.surfaceMuted }
              ]}
            >
              <View style={styles.accountOptionCopy}>
                <StyledText
                  style={{
                    textAlign:
                      Platform.OS === 'ios' && direction === 'rtl' ? 'right' : 'left',
                    writingDirection: direction
                  }}
                  variant="subtitle"
                >
                  {account.name}
                </StyledText>
                <StyledText
                  style={{ color: theme.colors.content.secondary }}
                  variant="caption"
                >
                  {account.currencyCode}
                </StyledText>
              </View>
              {selected ? (
                <DesignIcon
                  name="checkCircle"
                  decorative
                  color={theme.colors.primary}
                />
              ) : null}
            </Pressable>
          );
        })}
    </View>
  );
}

const styles = StyleSheet.create({
  intro: { gap: spacing.xs },
  fields: { gap: spacing.lg },
  field: { gap: spacing.xs },
  settingRow: {
    alignItems: 'center',
    borderRadius: radius.control,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  rowValue: { flex: 1 },
  expandedChevron: { transform: [{ rotate: '180deg' }] },
  inlineEditor: { paddingHorizontal: spacing.xs },
  accountOption: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm
  },
  accountOptionCopy: { gap: spacing.xs },
  switchRow: {
    borderRadius: radius.control,
    borderWidth: 1,
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md
  },
  switchCopy: {
    flex: 1,
    gap: spacing.xs
  },
  switchLabel: { fontSize: 15, lineHeight: 22 },
  saveButton: {
    marginTop: spacing.xs
  }
});

const SALARY_DAY_PRESETS = ['1', '10', '12', '25', '27'];

function SalaryDayOptions({ direction, value, other, onSelect, onOther }: {
  direction: 'ltr' | 'rtl';
  value: string;
  other: boolean;
  onSelect: (day: string) => void;
  onOther: () => void;
}) {
  const theme = useTheme();
  const normalized = normalizeLocalizedNumber(value);
  const chip = (key: string, label: string, selected: boolean, onPress: () => void, accessibilityLabel?: string) => (
    <Pressable
      key={key}
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, checked: selected }}
      onPress={onPress}
      style={[
        dayStyles.chip,
        {
          backgroundColor: selected ? theme.colors.primary : theme.colors.surfaces.card,
          borderColor: selected ? theme.colors.primary : theme.colors.borders.default
        }
      ]}
    >
      <StyledText style={[dayStyles.chipText, { color: selected ? theme.colors.content.inverse : theme.colors.content.primary }]}>
        {label}
      </StyledText>
    </Pressable>
  );
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={translate('planning.salary.dayOptions')} style={dayStyles.group}>
      <StyledText variant="caption" style={[leadingTextStyle(direction), Platform.OS === 'android' && dayStyles.androidLeading, { color: theme.colors.content.secondary }]}>
        {translate('planning.salary.dayOptions')}
      </StyledText>
      <View style={[dayStyles.row, layoutDirectionStyle(direction)]}>
        {SALARY_DAY_PRESETS.map((day) => chip(day, day, !other && normalized === day, () => onSelect(day),
          `${translate('planning.salary.day')} ${day}`))}
        {chip('other', translate('planning.salary.dayOther'), other, onOther)}
      </View>
    </View>
  );
}

const dayStyles = StyleSheet.create({
  group: { gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  androidLeading: { textAlign: 'left' },
  chip: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  chipText: { fontWeight: '600', fontVariant: ['tabular-nums'] }
});
