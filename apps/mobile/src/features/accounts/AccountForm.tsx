import { parseUserAmountToMinor as parseAmountToMinor } from '@/domain/user-amount';
import React, { useEffect, useState } from 'react';
import {
  AppState,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View
} from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';

import { layoutDirectionStyle, leadingTextStyle } from '@/design-system/direction';
import { RadioCard } from '@/design-system/components/forms/SelectionControls';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { FormField } from '@/design-system/components/forms/FormField';
import { DesignIcon } from '@/design-system/icons';
import { spacing } from '@/design-system/tokens';
import {
  supportsAutomaticTrackingAccountType,
  type Account,
  type AccountType
} from '@/domain/core-finance';
import { minorToMajorAmountText } from '@/domain/currencies';
import { normalizeLocalizedNumber } from '@/domain/localized-number';
import { translate, translateDynamic } from '@/localization/i18n';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { usePreferenceStore } from '@/state/preferences';
import { KeyboardAwareScrollView } from '@/design-system/components/KeyboardAwareScrollView';
import { useFooterKeyboardLift } from '@/design-system/useFooterKeyboardLift';
import { useTheme } from '@/state/theme-context';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { invalidateCoreFinanceScopes } from '@/features/core-finance/core-finance-queries';

import { AccountCardBadge } from './AccountCardBadge';
import { AccountTypeHeroCard } from './AccountTypeHeroCard';
import { AccountSettingCard } from './AccountSettingCard';
import { CardEducationCard } from './CardEducationCard';
import { CurrencyPickerSheet } from './CurrencyPickerSheet';
import { CurrencyRow } from './CurrencyRow';
import { colorTokens } from '@/design-system/tokens';
import { useDraftNavigationGuard } from '@/features/shell/useDraftNavigationGuard';

export function AccountForm({
  account,
  initialType = 'bank',
  directCardCreation = false,
  onBack
}: {
  account?: Account;
  initialType?: AccountType;
  directCardCreation?: boolean;
  onBack?: () => void;
}) {
  const client = useQueryClient();
  const theme = useTheme();
  const keyboardLift = useFooterKeyboardLift(true);
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const baseCurrencyCode = usePreferenceStore(
    (state) => state.baseCurrencyCode
  );
  const { fontScale } = useWindowDimensions();
  const dayFieldStyle = { flexGrow: 1, flexBasis: 152 * Math.max(1, fontScale) };
  const isRtl = direction === 'rtl';

  const t = (key: string) => translateDynamic(key, {}, locale);

  const [name, setName] = useState(account?.name ?? '');
  const [moreCardTerms, setMoreCardTerms] = useState(false);
  const [type, setType] = useState<AccountType>(
    account?.type ?? initialType ?? 'bank'
  );
  const [currency, setCurrency] = useState(
    account?.currencyCode ?? baseCurrencyCode
  );
  const initialBalance = account
    ? minorToMajorAmountText(account.openingBalanceMinor, account.currencyCode)
    : '';
  const [balance, setBalance] = useState(initialBalance);
  const [creditLimit, setCreditLimit] = useState(
    account?.creditLimitMinor
      ? minorToMajorAmountText(account.creditLimitMinor, account.currencyCode)
      : ''
  );
  const [statementDay, setStatementDay] = useState(
    account?.statementDay == null ? '' : String(account.statementDay)
  );
  const [reminderLeadDays, setReminderLeadDays] = useState<0 | 3 | 5>(account ? account.reminderLeadDays ?? 0 : 3);
  const [paymentDueDay, setPaymentDueDay] = useState(
    account?.paymentDueDay == null ? '' : String(account.paymentDueDay)
  );
  const [monthlyInterestRateBasisPoints, setMonthlyInterestRateBasisPoints] =
    useState(
      account?.monthlyInterestRateBasisPoints == null
        ? ''
        : String(account.monthlyInterestRateBasisPoints)
    );
  const [minimumPayment, setMinimumPayment] = useState(
    account?.minimumPaymentMinor == null
      ? ''
      : minorToMajorAmountText(
          account.minimumPaymentMinor,
          account.currencyCode
        )
  );
  const [lastFour, setLastFour] = useState(account?.lastFour ?? '');
  const [isDefault, setDefault] = useState(account?.isDefault ?? false);
  const [automaticTrackingEnabled, setAutomaticTrackingEnabled] = useState(
    account?.automaticTrackingEnabled ?? true
  );

  const [currencySheetVisible, setCurrencySheetVisible] = useState(false);
  const [error, setError] = useState<string>();
  const [errorField, setErrorField] = useState<
    | 'name'
    | 'balance'
    | 'creditLimit'
    | 'statementDay'
    | 'paymentDueDay'
    | 'monthlyInterestRateBasisPoints'
    | 'minimumPayment'
    | 'form'
  >();
  const [saving, setSaving] = useState(false);

  const isEditing = Boolean(account);
  const isCreditCard = type === 'credit_card';
  const editingCard = isCreditCard && isEditing;
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const [focusedTerm, setFocusedTerm] = useState<'limit' | 'minimum' | null>(null);
  const privateTerms = editingCard && hideBalances && !revealed;
  const maskLimit = privateTerms && focusedTerm !== 'limit' && creditLimit !== '';
  const maskMinimum = privateTerms && focusedTerm !== 'minimum' && minimumPayment !== '';
  useEffect(() => {
    if (!hideBalances || !editingCard || !focusedTerm) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        Keyboard.dismiss();
        setFocusedTerm(null);
      }
    });
    return () => subscription.remove();
  }, [editingCard, focusedTerm, hideBalances]);
  const isCash = type === 'cash';
  const isDebitCard = type === 'debit_card';

  const dirty =
    name !== (account?.name ?? '') ||
    type !== (account?.type ?? initialType ?? 'bank') ||
    currency !== (account?.currencyCode ?? baseCurrencyCode) ||
    balance !== initialBalance ||
    creditLimit !==
      (account?.creditLimitMinor
        ? minorToMajorAmountText(account.creditLimitMinor, account.currencyCode)
        : '') ||
    statementDay !==
      (account?.statementDay == null ? '' : String(account.statementDay)) ||
    (type === 'credit_card' && reminderLeadDays !== (account ? account.reminderLeadDays ?? 0 : 3)) ||
    paymentDueDay !==
      (account?.paymentDueDay == null ? '' : String(account.paymentDueDay)) ||
    monthlyInterestRateBasisPoints !==
      (account?.monthlyInterestRateBasisPoints == null
        ? ''
        : String(account.monthlyInterestRateBasisPoints)) ||
    minimumPayment !==
      (account?.minimumPaymentMinor == null
        ? ''
        : minorToMajorAmountText(
            account.minimumPaymentMinor,
            account.currencyCode
          )) ||
    isDefault !== (account?.isDefault ?? false) ||
    automaticTrackingEnabled !== (account?.automaticTrackingEnabled ?? true) ||
    lastFour !== (account?.lastFour ?? '');

  useEffect(() => {
    if (!account) return;
    setName(account.name);
    setType(account.type);
    setCurrency(account.currencyCode);
    setBalance(
      minorToMajorAmountText(account.openingBalanceMinor, account.currencyCode)
    );
    setCreditLimit(
      account.creditLimitMinor
        ? minorToMajorAmountText(account.creditLimitMinor, account.currencyCode)
        : ''
    );
    setStatementDay(
      account.statementDay == null ? '' : String(account.statementDay)
    );
    setReminderLeadDays(account.reminderLeadDays ?? 0);
    setPaymentDueDay(
      account.paymentDueDay == null ? '' : String(account.paymentDueDay)
    );
    setMonthlyInterestRateBasisPoints(
      account.monthlyInterestRateBasisPoints == null
        ? ''
        : String(account.monthlyInterestRateBasisPoints)
    );
    setMinimumPayment(
      account.minimumPaymentMinor == null
        ? ''
        : minorToMajorAmountText(
            account.minimumPaymentMinor,
            account.currencyCode
          )
    );
    setLastFour(account.lastFour ?? '');
    setDefault(account.isDefault);
    setAutomaticTrackingEnabled(account.automaticTrackingEnabled ?? true);
    setError(undefined);
    setErrorField(undefined);
  }, [account]);

  const close = () => {
    if (onBack) onBack();
    else router.back();
  };
  const { requestClose: handleCancel, leaveAfterSave } =
    useDraftNavigationGuard({
      dirty: account?.status !== 'closed' && dirty,
      discard: () => undefined,
      close,
      copy: {
        title: translate('coreFinance.accounts.discardChanges'),
        message: translate('coreFinance.accounts.discardChangesBody'),
        keep: translate('coreFinance.accounts.keepEditing'),
        discard: translate('coreFinance.accounts.discard')
      }
    });

  const handleSave = async () => {
    if (saving || account?.status === 'closed') return;
    let openingBalanceMinor = account
      ? account.openingBalanceMinor
      : parseAmountToMinor(
          balance.trim() || (isCreditCard && !directCardCreation ? '' : '0'),
          currency
        );
    if (!name.trim()) {
      setError(translate('coreFinance.validation.required'));
      setErrorField('name');
      return;
    }
    if (openingBalanceMinor === null) {
      setError(translate('coreFinance.validation.invalid'));
      setErrorField('balance');
      return;
    }

    let creditLimitMinor: number | null = null;
    if (isCreditCard && (!isEditing || creditLimit.trim())) {
      creditLimitMinor = parseAmountToMinor(
        normalizeLocalizedNumber(creditLimit),
        currency
      );
      if (creditLimitMinor === null || creditLimitMinor <= 0) {
        setError(
          translate(
            creditLimit.trim()
              ? 'coreFinance.validation.invalid'
              : 'coreFinance.validation.required'
          )
        );
        setErrorField('creditLimit');
        return;
      }
      if (!isEditing) {
        // Available credit includes the unused limit; only the signed balance is owned.
        openingBalanceMinor = directCardCreation
          ? -openingBalanceMinor || 0
          : openingBalanceMinor - creditLimitMinor;
      }
    }

    const parsedStatementDay = parseOptionalInteger(statementDay, 1, 28);
    if (isCreditCard && parsedStatementDay === undefined) {
      setError(translate('coreFinance.validation.invalid'));
      setErrorField('statementDay');
      return;
    }
    const parsedPaymentDueDay = parseOptionalInteger(paymentDueDay, 1, 28);
    if (isCreditCard && parsedPaymentDueDay === undefined) {
      setError(translate('coreFinance.validation.invalid'));
      setErrorField('paymentDueDay');
      return;
    }
    const parsedMonthlyInterestRateBasisPoints = parseOptionalInteger(
      monthlyInterestRateBasisPoints,
      0,
      10_000
    );
    if (isCreditCard && parsedMonthlyInterestRateBasisPoints === undefined) {
      setMoreCardTerms(true);
      setError(translate('coreFinance.validation.invalid'));
      setErrorField('monthlyInterestRateBasisPoints');
      return;
    }
    const minimumPaymentMinor =
      isCreditCard && minimumPayment.trim()
        ? parseAmountToMinor(minimumPayment, currency)
        : null;
    if (
      isCreditCard &&
      minimumPayment.trim() &&
      (minimumPaymentMinor === null || minimumPaymentMinor <= 0)
    ) {
      setMoreCardTerms(true);
      setError(translate('coreFinance.validation.invalid'));
      setErrorField('minimumPayment');
      return;
    }

    const input = {
      name: name.trim(),
      type,
      currencyCode: currency.toUpperCase(),
      openingBalanceMinor,
      institution: account?.institution ?? null,
      lastFour: lastFour.trim() ? lastFour.trim().slice(-4) : null,
      creditLimitMinor: isCreditCard ? creditLimitMinor : null,
      statementDay: isCreditCard ? parsedStatementDay : null,
      ...(isCreditCard ? { reminderLeadDays } : {}),
      paymentDueDay: isCreditCard ? parsedPaymentDueDay : null,
      monthlyInterestRateBasisPoints: isCreditCard
        ? parsedMonthlyInterestRateBasisPoints
        : null,
      minimumPaymentMinor: isCreditCard ? minimumPaymentMinor : null,
      isDefault,
      automaticTrackingEnabled,
      notes: account?.notes ?? null
    };

    setSaving(true);
    setError(undefined);
    setErrorField(undefined);

    try {
      const result = account
        ? await coreFinanceService.updateAccount(account.id, input)
        : await coreFinanceService.createAccount(input);
      await invalidateCoreFinanceScopes(client, result.affectedScopes);
      leaveAfterSave(() => {
        if (directCardCreation) router.replace(`/accounts/${result.value.id}`);
        else if (editingCard)
          router.dismissTo(`/accounts/${result.value.id}/identity`);
        else router.dismissTo('/accounts');
      });
    } catch {
      setError(translate('coreFinance.state.error'));
      setErrorField('form');
    } finally {
      setSaving(false);
    }
  };

  if (account?.status === 'closed')
    return (
      <StateView
        state="read-only"
        title={translate('coreFinance.accounts.closed')}
        actionLabel={translate('appShell.navigation.back')}
        onAction={close}
      />
    );

  return (
    <View
      style={[styles.screen, { backgroundColor: theme.colors.surfaces.page, paddingBottom: keyboardLift }]}
    >
      <KeyboardAwareScrollView
        pinnedFooter
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Top Header with Progress Accent Bar and Back Button */}
        <View style={styles.topBar}>
          {!isEditing && !directCardCreation ? (
            <View
              style={[
                styles.progressBarTrack,
                { backgroundColor: theme.colors.borders.default },
                styles.physicalLtr,
                { flexDirection: isRtl ? 'row-reverse' : 'row' }
              ]}
            >
              <View style={[styles.progressBarActive, { backgroundColor: theme.colors.primary }]} />
            </View>
          ) : null}

          <View
            style={[
              styles.navRow,
              styles.physicalLtr,
              { flexDirection: isRtl ? 'row-reverse' : 'row' }
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.back')}
              onPress={handleCancel}
              hitSlop={8}
              style={({ pressed }) => [
                styles.backButton,
                pressed && { opacity: 0.7 }
              ]}
            >
              <DesignIcon
                name="chevronStart"
                label={t('common.back')}
                color={theme.colors.textPrimary}
                size="feature"
                direction={direction}
                decorative
              />
            </Pressable>

            {directCardCreation && !isEditing ? (
              <View style={[styles.directTitle, { direction }]}>
                <StyledText
                  accessibilityRole="header"
                  variant="subtitle"
                  style={[styles.mainTitle, leadingTextStyle(direction)]}
                >
                  {t('coreFinance.accounts.addCreditCard')}
                </StyledText>
                {locale === 'ar' ? (
                  <AccountCardBadge
                    kind="Credit"
                    label={translate('coreFinance.accounts.typeSelect.credit_card', 'en')}
                  />
                ) : null}
              </View>
            ) : (
              <Text style={[styles.stepLabel, leadingTextStyle(direction), { color: theme.colors.textSecondary }]}>
                {isEditing ? account?.name : t('coreFinance.accounts.step2Of2')}
              </Text>
            )}
          </View>
        </View>

        {/* Intro section */}
        {!directCardCreation || isEditing ? (
          <View
            style={[
              styles.headingSection,
              styles.physicalLtr,
              {
                alignItems: isRtl ? 'flex-end' : 'flex-start',
                alignSelf: 'stretch',
                width: '100%'
              }
            ]}
          >
            <StyledText
              style={[
                styles.mainTitle,
                {
                  textAlign: isRtl ? 'right' : 'left',
                  writingDirection: direction,
                  alignSelf: isRtl ? 'flex-end' : 'flex-start'
                }
              ]}
              variant="subtitle"
            >
              {isEditing
                ? t(
                    editingCard
                      ? 'coreFinance.accounts.statement.editCard'
                      : 'coreFinance.accounts.edit'
                  )
                : t('coreFinance.accounts.setup.introTitle')}
            </StyledText>
            {!isEditing ? (
              <StyledText
                style={[
                  styles.subTitle,
                  { color: theme.colors.content.secondary },
                  {
                    textAlign: isRtl ? 'right' : 'left',
                    writingDirection: direction,
                    alignSelf: isRtl ? 'flex-end' : 'flex-start'
                  }
                ]}
              >
                {t('coreFinance.accounts.setup.introSubtitle')}
              </StyledText>
            ) : null}
          </View>
        ) : null}

        {/* Selected Account Type Identity Hero */}
        {!editingCard && !directCardCreation ? (
          <AccountTypeHeroCard type={type} />
        ) : null}

        {/* Form Fields Container */}
        <View style={[styles.formContainer, directCardCreation && { gap: spacing.md }]}>
          {/* Account Name */}
          <FormField
            label={t('coreFinance.accounts.name')}
            value={name}
            onChangeText={setName}
            placeholder={
              isCash
                ? t('coreFinance.accounts.setup.nameExample.cash')
                : isCreditCard
                  ? t('coreFinance.accounts.setup.nameExample.credit_card')
                  : isDebitCard
                    ? t('coreFinance.accounts.setup.nameExample.debit_card')
                    : t('coreFinance.accounts.setup.nameExample.bank')
            }
            errorText={errorField === 'name' ? error : undefined}
            autoFocus={!isEditing && !directCardCreation}
          />

          {/* Currency Row */}
          {directCardCreation ? (
            <FormField
              label={t('coreFinance.accounts.setup.lastFour')}
              value={lastFour}
              onChangeText={setLastFour}
              keyboardType="number-pad"
              maxLength={4}
              placeholder={t('common.lastFourPlaceholder')}
            />
          ) : null}
          <CurrencyRow
            currencyCode={currency}
            editable={!account}
            onPress={() => setCurrencySheetVisible(true)}
          />

          {/* BE004 does not return historical opening balances. */}
          {!isEditing ? (
            <FormField
              label={
                isCreditCard
                  ? t(
                      directCardCreation
                        ? 'coreFinance.accounts.usedAtSetup'
                        : 'coreFinance.accounts.setup.availableBalance'
                    )
                  : isDebitCard
                    ? t('coreFinance.accounts.cardBalance')
                    : t('coreFinance.accounts.openingBalance')
              }
              placeholder={t('common.zeroPlaceholder')}
              value={balance}
              onChangeText={setBalance}
              variant="amount"
              errorText={errorField === 'balance' ? error : undefined}
            />
          ) : null}

          {/* Credit Card Specific Fields */}
          {isCreditCard ? (
            <>
              {editingCard ? (
                <StyledText
                  accessibilityRole="header"
                  variant="subtitle"
                  style={{ color: theme.colors.content.link }}
                >
                  {t('coreFinance.accounts.statement.cardTerms')}
                </StyledText>
              ) : null}
              {/* Credit Limit */}
              <FormField
                label={t('coreFinance.accounts.setup.creditLimit')}
                value={maskLimit ? '' : creditLimit}
                onFocus={() => setFocusedTerm('limit')}
                onBlur={() => setFocusedTerm(null)}
                selectTextOnFocus={privateTerms}
                onChangeText={setCreditLimit}
                variant="amount"
                errorText={errorField === 'creditLimit' ? error : undefined}
                placeholder={maskLimit ? '••••' : t('common.zeroPlaceholder')}
              />
              <View style={[styles.billingDays, layoutDirectionStyle(direction)]}>
                <View style={dayFieldStyle}>
                  <FormField
                    label={t('coreFinance.accounts.setup.statementDay')}
                    value={statementDay}
                    onChangeText={setStatementDay}
                    keyboardType="number-pad"
                    errorText={errorField === 'statementDay' ? error : undefined}
                  />
                </View>
                <View style={dayFieldStyle}>
                  <FormField
                    label={t('coreFinance.accounts.setup.dueDay')}
                    value={paymentDueDay}
                    onChangeText={setPaymentDueDay}
                    keyboardType="number-pad"
                    errorText={errorField === 'paymentDueDay' ? error : undefined}
                  />
                </View>
              </View>
              <View style={styles.reminderGroup}>
                <View style={styles.reminderHeading}>
                  <StyledText variant="subtitle" style={leadingTextStyle(direction)}>{t('coreFinance.accounts.setup.reminderTiming')}</StyledText>
                  <StyledText variant="caption" style={[styles.reminderHelp, leadingTextStyle(direction), { color: theme.colors.content.secondary }]}>
                    {t('coreFinance.accounts.setup.reminderHelp')}
                  </StyledText>
                </View>
                <View accessibilityRole="radiogroup" style={styles.reminderOptions}>
                  {([5, 3, 0] as const).map((days) => (
                    <RadioCard
                      key={days}
                      indicator
                      selected={reminderLeadDays === days}
                      label={t(days === 5 ? 'coreFinance.accounts.setup.reminderFive' : days === 3 ? 'coreFinance.accounts.setup.reminderThree' : 'coreFinance.accounts.setup.reminderDue')}
                      onPress={() => setReminderLeadDays(days)}
                    />
                  ))}
                </View>
              </View>
              {directCardCreation ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: moreCardTerms }}
                  style={{ minHeight: 48, justifyContent: 'center' }}
                  onPress={() => setMoreCardTerms(!moreCardTerms)}
                >
                  <StyledText variant="subtitle">
                    {t('planning.savings.optionalDetails')}{' '}
                    {moreCardTerms ? '⌃' : '⌄'}
                  </StyledText>
                </Pressable>
              ) : null}
              {!directCardCreation || moreCardTerms ? (
                <>
                  <FormField
                    label={t(
                      'coreFinance.accounts.setup.monthlyInterestBasisPoints'
                    )}
                    value={monthlyInterestRateBasisPoints}
                    onChangeText={setMonthlyInterestRateBasisPoints}
                    keyboardType="number-pad"
                    errorText={
                      errorField === 'monthlyInterestRateBasisPoints'
                        ? error
                        : undefined
                    }
                  />
                  <FormField
                    label={t('coreFinance.accounts.setup.minimumPayment')}
                    value={maskMinimum ? '' : minimumPayment}
                    placeholder={maskMinimum ? '••••' : undefined}
                    onFocus={() => setFocusedTerm('minimum')}
                    onBlur={() => setFocusedTerm(null)}
                    selectTextOnFocus={privateTerms}
                    onChangeText={setMinimumPayment}
                    variant="amount"
                    errorText={
                      errorField === 'minimumPayment' ? error : undefined
                    }
                  />
                </>
              ) : null}
            </>
          ) : null}

          {/* Bank / Debit / Card Identifier Section */}
          {!isCash && !directCardCreation ? (
            <View style={styles.sectionGroup}>
              <FormField
                label={t('coreFinance.accounts.setup.lastFour')}
                value={lastFour}
                onChangeText={setLastFour}
                placeholder={t('common.lastFourPlaceholder')}
                maxLength={4}
              />
              {!directCardCreation && !editingCard ? (
                <CardEducationCard />
              ) : null}
            </View>
          ) : null}

          {/* Settings: Make Default Account */}
          {!directCardCreation || moreCardTerms ? (
            <>
              <AccountSettingCard
                icon="wallet"
                iconBg={colorTokens.raw['EBF5EC']}
                iconFg={colorTokens.raw['1F7A5A']}
                title={t('coreFinance.accounts.makeDefault')}
                description={t('coreFinance.accounts.setup.makeDefaultDesc')}
                value={isDefault}
                onValueChange={setDefault}
              />

              {supportsAutomaticTrackingAccountType(type) ? (
                <AccountSettingCard
                  icon="check"
                  title={t('coreFinance.accounts.automaticTracking')}
                  description={t(
                    'coreFinance.accounts.automaticTrackingDescription'
                  )}
                  value={automaticTrackingEnabled}
                  onValueChange={setAutomaticTrackingEnabled}
                />
              ) : null}
            </>
          ) : null}
          {errorField === 'form' && error ? (
            <Text accessibilityRole="alert" style={[styles.formErrorText, { color: theme.colors.status.danger }]}>
              {error}
            </Text>
          ) : null}
        </View>
      </KeyboardAwareScrollView>

      {/* Pinned Safe-Area Bottom Action Container */}
      <View
        style={[
          styles.bottomBar,
          {
            backgroundColor: theme.colors.surface,
            borderTopColor:
              theme.colors.borders?.subtle ?? colorTokens.raw['E8EFEC']
          }
        ]}
      >
        <ActionButton
          size="large"
          label={
            isEditing
              ? t('coreFinance.accounts.save')
              : isDebitCard || isCreditCard
                ? t('coreFinance.accounts.addCard')
                : t('coreFinance.accounts.create')
          }
          loading={saving}
          onPress={() => void handleSave()}
        />
      </View>

      {/* Currency Picker Bottom Sheet */}
      <CurrencyPickerSheet
        visible={currencySheetVisible}
        selectedCurrency={currency}
        onSelect={(code) => setCurrency(code)}
        onClose={() => setCurrencySheetVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  billingDays: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  reminderGroup: { gap: spacing.sm, marginTop: spacing.xs },
  reminderHeading: { gap: spacing.xs },
  reminderHelp: { fontSize: 14, lineHeight: 21 },
  reminderOptions: { gap: spacing.sm },
  physicalLtr: {
    ...layoutDirectionStyle('ltr'),
    display: 'flex',
    writingDirection: 'ltr'
  },
  screen: {
    flex: 1
  },
  scrollContent: {
    padding: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
    gap: spacing.md
  },
  topBar: {
    gap: spacing.sm
  },
  progressBarTrack: {
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: spacing.xs
  },
  progressBarActive: {
    height: '100%',
    width: '100%',
    borderRadius: 2
  },
  navRow: {
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2
  },
  backButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18
  },
  stepLabel: {
    flexShrink: 1,
    lineHeight: 21,
    fontSize: 14,
    fontWeight: '600'
  },
  headingSection: {
    gap: spacing.xs,
    paddingHorizontal: 4
  },
  directTitle: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.sm
  },
  mainTitle: {
    fontSize: 22,
    lineHeight: 32,
    fontWeight: '700'
  },
  subTitle: {
    fontSize: 15,
    lineHeight: 23
  },
  formContainer: {
    gap: spacing.lg
  },
  sectionGroup: {
    gap: spacing.sm
  },
  formErrorText: {
    lineHeight: 21,
    fontSize: 14,
    textAlign: 'center'
  },
  bottomBar: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: Platform.OS === 'ios' ? 32 : 16,
    shadowColor: colorTokens.raw['000'],
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 4
  }
});

function parseOptionalInteger(
  text: string,
  minimum: number,
  maximum: number
): number | null | undefined {
  const normalized = normalizeLocalizedNumber(text).trim();
  if (!normalized) return null;
  if (!/^\d+$/.test(normalized)) return undefined;
  const value = Number(normalized);
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum
    ? value
    : undefined;
}
