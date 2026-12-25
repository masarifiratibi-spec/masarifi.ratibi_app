import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  AppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { DesignIcon } from '@/design-system/icons';
import { SwitchRow } from '@/design-system/components/forms/SelectionControls';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { layoutDirectionStyle } from '@/design-system/direction';
import { radius, spacing } from '@/design-system/tokens';
import type { NotificationPermissionState } from '@/domain/notifications';
import {
  translate,
  translateDynamic,
  type MessageKey
} from '@/localization/i18n';
import { useNotificationAmountPrivacy } from '@/features/security/use-notification-amount-privacy';
import { watchBankSmsSetup } from '@/services/platform/bank-sms-refresh.ios';
import { subscribeTrackingSaves } from '@/services/tracking-save-events';
import { phoneNotificationService } from '@/services/platform/phone-notification-service';
import {
  updateBankSmsItem,
  completeBankSmsSetup,
  disableBankSms,
  enableBankSms,
  readBankSmsSetup,
  forgetBankSmsWord,
  refreshEnabledBankSms,
  resolveBankSmsItem,
  subscribeBankSmsOutcome,
  subscribeBankSmsVerification
} from '@/services/platform/bank-sms-setup.ios';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import type { BankSmsConfiguration } from '@/services/platform/bank-sms-bridge.ios';
import { LocalTrackingItems } from './LocalTrackingItems';
import { BankSmsFilters, type FilterDraft } from './BankSmsFilters.ios';
import { BankSmsGuide } from './BankSmsGuide.ios';
import { BankSmsExplain } from './BankSmsExplain.ios';
import { BankSmsTestMode } from './BankSmsTestMode.ios';
import { BankSmsLearnedWords } from './BankSmsLearnedWords.ios';
import { BankSmsSetupFields, missingPurchaseAccount } from './BankSmsSetupFields.ios';

const steps = [
  {
    title: 'tracking.bankSms.permissionTitle',
    description: 'tracking.bankSms.permissionBody'
  },
  {
    title: 'tracking.bankSms.keywordsTitle',
    description: 'tracking.bankSms.keywordsBody'
  },
  {
    title: 'tracking.bankSms.guideTitle',
    description: 'tracking.bankSms.guideBody'
  }
] as const;

type SetupState =
  Awaited<ReturnType<typeof readBankSmsSetup>> | 'loading' | 'unavailable';

export default function IosShortcutScreen() {
  const owner = useAppShellStore((state) => state.session?.userId);
  return <ShortcutSetup key={owner} />;
}

function ShortcutSetup() {
  const hidden = usePreferenceStore((state) => state.hideBalances);
  const lockEnabled = useAppShellStore((state) => state.privacyLock?.enabled);
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const reducedMotion = usePreferenceStore((state) => state.reducedMotion);
  const [helpOpen, setHelpOpen] = useState(false);
  const [reviewGuide, setReviewGuide] = useState(false);
  const [guideSection, setGuideSection] = useState<number | null>(0);
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(false);
  const guideRef = useRef<View>(null);
  const statusRef = useRef<View>(null);
  const insets = useContext(SafeAreaInsetsContext);
  const { colors } = useTheme();
  const scroll = useRef<ScrollView>(null);
  const content = useRef<View>(null);
  const accountSection = useRef<View>(null);

  function reveal(section: React.RefObject<View | null>) {
    requestAnimationFrame(() => {
      if (!content.current) return;
      section.current?.measureLayout(content.current, (_, y) => {
        scroll.current?.scrollTo({ y, animated: !reducedMotion });
      });
    });
  }
  const requests = useRef({
    revision: 0,
    noticeRevision: 0,
    asking: false
  }).current;
  const [step, setStep] = useState(0);
  const [filters, setFilters] = useState<FilterDraft[]>([{ sender: '', phrase: '' }]);
  const [configuration, setConfiguration] = useState<BankSmsConfiguration>();
  const [status, setStatus] = useState<SetupState>('loading');
  const [busy, setBusy] = useState(false);
  const [noticePermission, setNoticePermission] =
    useState<NotificationPermissionState>();
  const privacy = useNotificationAmountPrivacy(noticePermission === 'granted');
  const [requestingNotice, setRequestingNotice] = useState(false);
  const [error, setError] = useState<MessageKey>();
  const enabled = typeof status === 'object' && status.enabled;
  const ready = enabled && status.accounts?.some((account) => account.automaticRouting);
  const incompleteEnding = Object.values(configuration?.links ?? {}).some(
    ({ accountEnding }) => Boolean(accountEnding && accountEnding.length !== 4)
  );
  const needsPurchaseAccount =
    typeof status === 'object' && missingPurchaseAccount(status, configuration);
  const incomplete = incompleteEnding || needsPurchaseAccount;
  const lastStep = steps.length - 1;
  const current = steps[step];
  const modern = Number.parseInt(String(Platform.Version), 10) >= 27;
  // Finishing the guide never proves that Shortcuts delivered a message.
  const receipt =
    typeof status === 'object' &&
    ready &&
    ((step === 0 && status.setupCompleted) || step === lastStep)
      ? status
      : null;
  const receiptKey: MessageKey = receipt?.verificationEpoch
    ? 'tracking.bankSms.verifyPending'
    : receipt?.pending
      ? 'tracking.bankSms.pending'
      : receipt?.outcome === 'duplicate'
        ? 'tracking.bankSms.duplicateStatus'
        : receipt?.outcome && !['enabled', 'saved'].includes(receipt.outcome)
          ? 'tracking.bankSms.notSavedStatus'
          : receipt?.outcome === 'saved' || (!receipt?.outcome && receipt?.lastSaved)
            ? 'tracking.bankSms.confirmed'
            : 'tracking.bankSms.waiting';
  const confirmed = Boolean(
    receipt && receiptKey === 'tracking.bankSms.confirmed'
  );
  const showGuide = step === lastStep && (!confirmed || reviewGuide);
  const stillWaiting = checked && receiptKey === 'tracking.bankSms.waiting';
  const savedId = confirmed ? receipt?.lastTransactionId : undefined;
  const savedAt = confirmed ? receipt?.lastSaved : undefined;
  const savedTime =
    savedAt && Number.isFinite(new Date(savedAt).getTime())
      ? new Intl.DateTimeFormat(locale === 'ar' ? 'ar-u-ca-gregory-nu-latn' : 'en', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: 'numeric',
          minute: '2-digit'
        }).format(savedAt)
      : undefined;
  const stepLabel = translateDynamic('tracking.bankSms.step', {
    current: String(step + 1),
    total: String(steps.length)
  });
  const muted = { color: colors.textSecondary, lineHeight: 24 };
  const noticeSettings = [
    'granted',
    'permanently_denied',
    'unavailable'
  ].includes(noticePermission ?? '');

  const refresh = useCallback(async () => {
    const request = ++requests.revision;
    const setup = await readBankSmsSetup().catch(() => null);
    if (request !== requests.revision) return null;
    setStatus(setup ?? 'unavailable');
    if (setup?.enabled && !setup.accounts?.some((account) => account.automaticRouting))
      setStep(0);
    return setup;
  }, [requests]);

  useEffect(() => {
    if (confirmed && step === lastStep) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [confirmed, step, lastStep]);

  const refreshNotice = useCallback(async () => {
    if (requests.asking) return;
    const revision = ++requests.noticeRevision;
    const permission = await phoneNotificationService
      .getPermission()
      .catch(() => 'unavailable' as const);
    if (revision === requests.noticeRevision) setNoticePermission(permission);
  }, [requests]);

  const returningFromAccounts = useRef(false);
  function openAccounts() {
    returningFromAccounts.current = true;
    router.push('/accounts');
  }

  const reloadAccounts = useCallback(async () => {
    setBusy(true);
    setError(undefined);
    try {
      await refreshEnabledBankSms();
      await refresh();
    } catch {
      setError('tracking.bankSms.setupFailed');
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  useFocusEffect(useCallback(() => {
    if (returningFromAccounts.current) {
      returningFromAccounts.current = false;
      void reloadAccounts();
    }
  }, [reloadAccounts]));

  useEffect(() => {
    const reload = () => {
      void refresh();
      void refreshNotice();
    };
    // AppState can fire before the account refresh finishes. Re-read after
    // publication, and on a confirmed save, without resetting draft links.
    const readCurrentStatus = () => {
      if (AppState.currentState === 'active') void refresh();
    };
    const stopWatching = watchBankSmsSetup(() => { void refresh(); });
    const outcome = subscribeBankSmsOutcome(readCurrentStatus);
    const verification = subscribeBankSmsVerification(readCurrentStatus);
    const stopSaves = subscribeTrackingSaves(({ ownerId }) => {
      if (ownerId === useAppShellStore.getState().session?.userId) void refresh();
    });
    // Opening setup after an account edit may not trigger an AppState change.
    void refresh().then((setup) => {
      if (setup?.enabled && !setup.accounts?.some((account) => account.automaticRouting))
        void reloadAccounts();
    });
    void refreshNotice();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') reload();
    });
    return () => {
      requests.revision++;
      requests.noticeRevision++;
      stopWatching();
      outcome?.remove();
      verification?.remove();
      stopSaves();
      subscription.remove();
    };
  }, [refresh, refreshNotice, reloadAccounts, requests]);

  function goTo(next: number) {
    setStep(next);
    setChecked(false);
    setReviewGuide(false);
    setError(undefined);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  async function setConsent(allowed: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      await (allowed ? enableBankSms() : disableBankSms());
      if (!allowed) {
        setConfiguration(undefined);
        setFilters([{ sender: '', phrase: '' }]);
        setGuideSection(0);
        setChecked(false);
      }
      await refresh();
    } catch {
      setError('tracking.bankSms.setupFailed');
    } finally {
      setBusy(false);
    }
  }

  async function next() {
    if (!ready || busy || (step === 0 && incomplete)) return;
    if (step === 1) {
      goTo(lastStep);
      return;
    }
    if (step === lastStep) {
      if (!confirmed) {
        router.replace('/(tabs)/home');
        return;
      }
      setBusy(true);
      setError(undefined);
      try {
        await completeBankSmsSetup();
        router.replace('/(tabs)/home');
      } catch {
        await refresh();
        setError('tracking.bankSms.setupFailed');
      } finally {
        setBusy(false);
      }
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      // Publish account links together with the existing classification preferences.
      await enableBankSms(configuration);
      setConfiguration(undefined);
      const setup = await refresh();
      if (setup?.enabled && setup.accounts?.some((account) => account.automaticRouting)) goTo(1);
    } catch {
      setError('tracking.bankSms.setupFailed');
    } finally {
      setBusy(false);
    }
  }

  async function openShortcuts() {
    setError(undefined);
    try {
      await Linking.openURL('shortcuts://');
    } catch {
      setError('tracking.bankSms.openFailed');
    }
  }

  async function retrySetup(checkStatus = false) {
    if (busy) return;
    setBusy(true);
    setChecking(checkStatus);
    setError(undefined);
    try {
      const result = await refresh();
      setChecked(checkStatus && Boolean(result?.enabled));
      if (checkStatus && result?.enabled) reveal(statusRef);
    } finally {
      setChecking(false);
      setBusy(false);
    }
  }

  async function enableSaveNotices() {
    if (requests.asking || !noticePermission) return;
    requests.asking = true;
    const revision = ++requests.noticeRevision;
    setRequestingNotice(true);
    setError(undefined);
    try {
      if (noticeSettings) await Linking.openSettings();
      const permission = noticeSettings
        ? await phoneNotificationService.getPermission()
        : await phoneNotificationService.requestPermission();
      if (revision === requests.noticeRevision) {
        setNoticePermission(permission);
        if (permission === 'unavailable')
          setError('tracking.bankSms.savedAlertSettingsFailed');
      }
    } catch {
      if (revision === requests.noticeRevision)
        setError('tracking.bankSms.savedAlertSettingsFailed');
    } finally {
      requests.asking = false;
      if (revision === requests.noticeRevision) setRequestingNotice(false);
    }
  }

  const showSummary = confirmed && savedId && !hidden && receipt?.savedTitle;
  const compact = receiptKey === 'tracking.bankSms.waiting' && !checked;
  const statusCard = receipt ? (
    <View ref={statusRef} collapsable={false}>
      <SurfaceCard style={compact ? styles.notices : styles.recordingCard}>
        <View style={styles.instruction}>
          <DesignIcon
            name={confirmed ? 'check' : 'info'}
            size="sm"
            decorative
            color={colors.content.link}
          />
          <StyledText
            variant="subtitle"
            accessibilityRole="header"
            style={styles.instructionText}
          >
            {translate(confirmed ? 'tracking.bankSms.confirmed' : 'tracking.bankSms.statusTitle')}
          </StyledText>
        </View>
        {showSummary ? (
          <StyledText accessibilityLiveRegion="polite" variant="title">
            {receipt.savedTitle}
          </StyledText>
        ) : !confirmed ? (
          <StyledText accessibilityLiveRegion="polite">
            {translate(stillWaiting ? 'tracking.bankSms.checkedWaiting' : receiptKey)}
          </StyledText>
        ) : null}
        {showSummary && receipt.savedBody ? (
          <StyledText style={muted}>{receipt.savedBody}</StyledText>
        ) : null}
        {savedTime && (
          <StyledText variant="caption" style={muted}>
            {translateDynamic('tracking.bankSms.lastSavedAt', {
              time: savedTime
            })}
          </StyledText>
        )}
        {savedId && (
          <ActionButton
            variant="secondary"
            label="tracking.bankSms.reviewSaved"
            disabled={busy}
            onPress={() => router.push(`/transactions/${savedId}`)}
          />
        )}
        {stillWaiting && (
          <StyledText style={muted}>tracking.bankSms.waitingHelp</StyledText>
        )}
        {showGuide &&
          (stillWaiting ||
            receiptKey === 'tracking.bankSms.notSavedStatus') && (
            <ActionButton
              variant="secondary"
              label="tracking.bankSms.reviewInput"
              disabled={busy}
              onPress={() => {
                setGuideSection(1);
                reveal(guideRef);
              }}
            />
          )}
        <ActionButton
          variant="quiet"
          label={translate('tracking.bankSms.checkStatus')}
          onPress={() => void retrySetup(true)}
          loading={checking}
          disabled={busy}
        />
      </SurfaceCard>
    </View>
  ) : null;
  return (
    <KeyboardAvoidingView
      behavior="padding"
      testID="shortcut-setup"
      style={[styles.screen, { backgroundColor: colors.surfaces.page }]}
    >
      <View style={styles.bar}>
        <AppBar
          title={translate('tracking.bankSms.title')}
          direction={direction}
          onBack={() => {
            if (step > 0) goTo(step - 1);
            else if (router.canGoBack()) router.back();
            else router.replace('/(tabs)/more');
          }}
        />
      </View>
      <ScrollView
        ref={scroll}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View
          ref={content}
          collapsable={false}
          style={[styles.layout, layoutDirectionStyle(direction)]}
        >
          <View style={styles.heading}>
            <View
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={stepLabel}
              accessibilityValue={{
                min: 1,
                max: steps.length,
                now: step + 1
              }}
              style={styles.heading}
            >
              <StyledText variant="caption" style={muted} accessible={false}>
                {stepLabel}
              </StyledText>
              <View style={styles.progress} accessible={false}>
                {steps.map(({ title }, index) => (
                  <View
                    key={title}
                    style={[
                      styles.segment,
                      {
                        backgroundColor:
                          index <= step
                            ? colors.interactions.primary
                            : colors.borders.subtle
                      }
                    ]}
                  />
                ))}
              </View>
            </View>
            {step !== lastStep || showGuide ? (
              <>
                <StyledText variant="title" accessibilityRole="header">
                  {translate(step === 0 && enabled ? 'tracking.bankSms.linkAccount' : current.title)}
                </StyledText>
                <StyledText style={muted}>
                  {translate(
                    step === 0 && enabled && !ready
                      ? 'tracking.bankSms.needsAccount'
                      : step === 0 && ready
                      ? incompleteEnding
                        ? 'tracking.bankSms.invalidAccountHint'
                        : needsPurchaseAccount
                          ? 'tracking.bankSms.choosePurchaseAccount'
                          : 'tracking.bankSms.readyHint'
                      : current.description
                  )}
                </StyledText>
              </>
            ) : null}
          </View>
          {statusCard}
          {step === 0 ? (
            <View style={styles.preparation}>
              <SurfaceCard
                style={[
                  styles.recordingCard,
                  enabled && { borderColor: colors.borders.selected }
                ]}
              >
                <SwitchRow
                  label="tracking.bankSms.recordingPermission"
                  value={enabled}
                  disabled={busy || typeof status !== 'object'}
                  onValueChange={(value) => void setConsent(value)}
                />
                <StyledText style={muted}>
                  tracking.bankSms.recordingScope
                </StyledText>
              </SurfaceCard>
              {typeof status === 'object' && status.enabled ? (
                <View ref={accountSection} collapsable={false}>
                  <LocalTrackingItems
                    items={status.localItems ?? []}
                    onUpdate={async (item) => {
                      await updateBankSmsItem(item.id, !item.pending);
                      await refresh();
                    }}
                    onChoose={async (item, meaning) => {
                      await resolveBankSmsItem(item.id, meaning);
                      await refresh();
                    }}
                  />
                  <BankSmsLearnedWords
                    words={status.learned ?? []}
                    onForget={async (phrase) => {
                      await forgetBankSmsWord(phrase);
                      await refresh();
                    }}
                  />
                  <BankSmsSetupFields
                    onManageAccounts={openAccounts}
                    onExpand={() => reveal(accountSection)}
                    setup={status}
                    value={configuration}
                    disabled={busy}
                    onChange={setConfiguration}
                  />
                  {!ready && (
                    <ActionButton
                      variant="quiet"
                      label="tracking.bankSms.refreshAccounts"
                      disabled={busy}
                      onPress={() => void reloadAccounts()}
                    />
                  )}
                </View>
              ) : null}
              <SurfaceCard style={styles.notices}>
                <StyledText variant="caption" style={muted}>
                  tracking.bankSms.noticeOptional
                </StyledText>
                <ActionButton
                  variant="secondary"
                  label={
                    !noticePermission
                      ? 'tracking.bankSms.checkingNotices'
                      : noticePermission === 'granted'
                        ? 'tracking.bankSms.savedAlertEnabled'
                        : noticeSettings
                          ? 'tracking.bankSms.savedAlertSettings'
                          : 'tracking.bankSms.allowSavedAlerts'
                  }
                  accessibilityHint={
                    noticeSettings
                      ? translate('tracking.bankSms.openSettingsHint')
                      : undefined
                  }
                  icon={
                    <DesignIcon
                      name="notifications"
                      size="sm"
                      decorative
                      color={colors.content.link}
                    />
                  }
                  disabled={!noticePermission}
                  loading={requestingNotice}
                  onPress={() => void enableSaveNotices()}
                />
                {noticePermission === 'denied' ||
                noticePermission === 'permanently_denied' ||
                noticePermission === 'unavailable' ? (
                  <StyledText
                    variant="caption"
                    accessibilityLiveRegion="polite"
                    style={muted}
                  >
                    {translate(
                      noticePermission === 'unavailable'
                        ? 'tracking.bankSms.noticesUnavailable'
                        : 'tracking.bankSms.noticesOff'
                    )}
                  </StyledText>
                ) : null}
                {noticePermission === 'granted' && (
                  <>
                    {privacy.liveOwner && (
                      <SwitchRow
                        label="tracking.bankSms.preview"
                        value={privacy.lockScreenAllowed && !privacy.balancesHidden && !lockEnabled}
                        disabled={privacy.balancesHidden || lockEnabled || !privacy.settings.isSuccess || privacy.mutation.isPending}
                        onValueChange={privacy.setLockScreenAllowed}
                      />
                    )}
                    <StyledText variant="caption" style={muted}>
                      {translate(privacy.balancesHidden || lockEnabled
                        ? 'tracking.bankSms.privateAlert'
                        : privacy.mutation.isError || privacy.settings.isError
                          ? 'tracking.bankSms.previewError'
                          : 'tracking.bankSms.detailedAlert')}
                    </StyledText>
                  </>
                )}
              </SurfaceCard>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={translate('tracking.bankSms.how')}
                onPress={() => setHelpOpen(true)}
                style={styles.link}
              >
                <StyledText
                  variant="subtitle"
                  style={{ color: colors.content.link }}
                >
                  tracking.bankSms.how
                </StyledText>
              </Pressable>
              {helpOpen && (
                <AppSheet
                  visible
                  appearance="menu"
                  animationType={reducedMotion ? 'none' : 'slide'}
                  title={translate('tracking.bankSms.how')}
                  onDismiss={() => setHelpOpen(false)}
                >
                  <ScrollView
                    style={styles.helpScroll}
                    contentContainerStyle={styles.helpText}
                  >
                    {([
                      'tracking.bankSms.helpLink',
                      'tracking.bankSms.helpAutomation',
                      'tracking.bankSms.helpMatch'
                    ] as const).map((key, index) => (
                      <View key={key} style={[styles.helpStep, layoutDirectionStyle(direction)]}>
                        <StyledText
                          variant="subtitle"
                          style={[styles.stepNumber, {
                            backgroundColor: colors.surfaces.brandSubtle,
                            color: colors.content.link
                          }]}
                        >
                          {String(index + 1)}
                        </StyledText>
                        <StyledText style={styles.stepText}>{translate(key)}</StyledText>
                      </View>
                    ))}
                    <StyledText style={[muted, styles.syncNote, { borderTopColor: colors.borders.default }]}>
                      tracking.bankSms.helpSync
                    </StyledText>
                  </ScrollView>
                  <ActionButton
                    size="large"
                    label="tracking.bankSms.understood"
                    onPress={() => setHelpOpen(false)}
                  />
                </AppSheet>
              )}
              {status === 'loading' ? (
                <StyledText variant="caption" style={muted}>
                  {translate('tracking.bankSms.checking')}
                </StyledText>
              ) : null}
            </View>
          ) : step === 1 ? (
            <>
              {typeof status === 'object' && enabled && <BankSmsExplain names={status} />}
              <BankSmsFilters
                accounts={typeof status === 'object' ? status.accounts ?? [] : []}
                filters={filters}
                onChange={setFilters}
              />
            </>
          ) : (
            <>
              {confirmed && (
                <ActionButton
                  variant="quiet"
                  label="tracking.bankSms.guideAgain"
                  accessibilityState={{ expanded: reviewGuide }}
                  onPress={() => setReviewGuide(!reviewGuide)}
                />
              )}
              {showGuide && (
                <View ref={guideRef} collapsable={false} style={styles.preparation}>
                  <BankSmsFilters summary filters={filters} />
                  <BankSmsGuide
                    modern={modern}
                    open={guideSection}
                    onOpen={setGuideSection}
                    reveal={reveal}
                  />
                </View>
              )}
              {receipt && <BankSmsTestMode setup={receipt} onChanged={refresh} />}
            </>
          )}
          {showGuide && ready && (
            <ActionButton
              variant="secondary"
              label={
                confirmed
                  ? 'tracking.bankSms.done'
                  : 'tracking.bankSms.finishLater'
              }
              disabled={busy}
              onPress={() => void next()}
            />
          )}
        </View>
      </ScrollView>
      <View
        style={[
          styles.navigation,
          {
            borderColor: colors.borders.subtle,
            backgroundColor: colors.surfaces.card,
            paddingBottom: Math.max(spacing.md, insets?.bottom ?? 0)
          }
        ]}
      >
        {status === 'unavailable' ? (
          <StyledText accessibilityRole="alert" style={muted}>
            {translate('tracking.bankSms.unavailable')}
          </StyledText>
        ) : null}
        {step > 0 && typeof status === 'object' && !enabled ? (
          <StyledText accessibilityRole="alert" style={muted}>
            {translate('tracking.bankSms.disabled')}
          </StyledText>
        ) : null}
        {error ? (
          <StyledText
            accessibilityRole="alert"
            style={{ color: colors.status.danger }}
          >
            {translate(error)}
          </StyledText>
        ) : null}

        {step === 0 && typeof status === 'object' && !ready ? (
          <ActionButton
            size="large"
            label={enabled ? 'tracking.bankSms.manageAccounts' : 'tracking.bankSms.enable'}
            onPress={enabled ? openAccounts : () => void setConsent(true)}
            loading={busy}
          />
        ) : showGuide && ready ? (
          <ActionButton
            size="large"
            label="tracking.shortcut.open"
            onPress={() => void openShortcuts()}
            disabled={busy}
          />
        ) : (
          <ActionButton
            size="large"
            label={translate(
              status === 'unavailable'
                ? 'tracking.bankSms.retry'
                : step > 0 && !enabled
                  ? 'tracking.bankSms.back'
                  : step === lastStep
                    ? 'tracking.bankSms.done'
                    : step === 1
                      ? 'tracking.bankSms.toAutomation'
                      : 'tracking.bankSms.next'
            )}
            onPress={() => {
              if (status === 'unavailable') void retrySetup();
              else if (step > 0 && !enabled) goTo(0);
              else void next();
            }}
            loading={busy}
            disabled={
              status !== 'unavailable' &&
              step === 0 &&
              (!ready || incomplete)
            }
          />
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { paddingHorizontal: spacing.lg },
  content: { flexGrow: 1, padding: spacing.lg, paddingBottom: spacing.xl },
  layout: { flexGrow: 1, gap: spacing.lg },
  heading: { gap: spacing.sm },
  progress: { flexDirection: 'row', gap: spacing.sm },
  segment: { flex: 1, height: 4, borderRadius: radius.pill },
  preparation: { gap: spacing.lg },
  recordingCard: { gap: spacing.md },
  helpScroll: { flexGrow: 0, flexShrink: 1 },
  helpStep: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  stepNumber: {
    minWidth: 32,
    flexShrink: 0,
    lineHeight: 32,
    textAlign: 'center',
    borderRadius: radius.pill,
    overflow: 'hidden',
    paddingHorizontal: spacing.sm
  },
  stepText: { flex: 1, lineHeight: 26 },
  syncNote: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.md, lineHeight: 24 },
  helpText: { gap: spacing.md, paddingVertical: spacing.lg },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  notices: { gap: spacing.sm },
  instruction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md
  },
  instructionText: { flex: 1, lineHeight: 28 },
  navigation: {
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.md,
    paddingHorizontal: spacing.lg
  }
});
