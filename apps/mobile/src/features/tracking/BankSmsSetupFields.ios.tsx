import { useState } from 'react';
import {
  ActionSheetIOS,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View
} from 'react-native';

import { StyledText } from '@/components/StyledText';
import { FormField } from '@/design-system/components/forms/FormField';
import { PickerField } from '@/design-system/components/forms/PickerField';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { DesignIcon } from '@/design-system/icons';
import { useTheme } from '@/state/theme-context';
import { minTouchTarget, spacing } from '@/design-system/tokens';
import { translate, translateDynamic } from '@/localization/i18n';
import type {
  BankSmsAccountChoice,
  BankSmsAccountLink,
  BankSmsConfiguration
} from '@/services/platform/bank-sms-bridge.ios';
import type { readBankSmsSetup } from '@/services/platform/bank-sms-setup.ios';
import { usePreferenceStore } from '@/state/preferences';

type Setup = Awaited<ReturnType<typeof readBankSmsSetup>>;
export function hasMatchingDigits(
  account: BankSmsAccountChoice,
  value?: BankSmsConfiguration
) {
  const link = value?.links?.[account.id] ?? account;
  return account.lastFour?.length === 4 || link.accountEnding?.length === 4;
}

export function selectedPurchaseAccount(
  setup: Setup,
  value: BankSmsConfiguration | undefined,
  currency: string
) {
  const defaults = value?.purchaseAccounts ?? setup.preferences?.purchaseAccounts;
  const selected = defaults?.[currency] ?? setup.preferences?.defaultAccountId;
  return (setup.accounts ?? []).find(
    (choice) =>
      choice.id === selected && choice.automaticRouting && choice.currency === currency
  );
}

// With two accounts in one currency a purchase has no destination until one is chosen.
export function missingPurchaseAccount(
  setup: Setup,
  value: BankSmsConfiguration | undefined
) {
  const currencies = (setup.accounts ?? [])
    .filter((choice) => choice.automaticRouting)
    .map((choice) => choice.currency);
  return currencies.some(
    (currency, index) =>
      currencies.indexOf(currency) !== index &&
      !selectedPurchaseAccount(setup, value, currency)
  );
}

export function BankSmsSetupFields({
  setup,
  value,
  onChange,
  onExpand,
  onManageAccounts,
  disabled
}: {
  setup: Setup;
  value?: BankSmsConfiguration;
  onChange: (configuration: BankSmsConfiguration) => void;
  onExpand: () => void;
  onManageAccounts: () => void;
  disabled: boolean;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  const reducedMotion = usePreferenceStore((state) => state.reducedMotion);
  const { colors } = useTheme();
  const [choosing, setChoosing] = useState(false);
  const [editing, setEditing] = useState<string>();
  const accounts = setup.accounts ?? [];
  const linked = accounts.filter((account) => account.automaticRouting);
  const account = linked.find((choice) => choice.id === editing);
  const single = linked.length === 1;
  const displayed = account ?? (single ? linked[0] : undefined);
  const toggleAccount = () => {
    if (!single) {
      setChoosing(true);
      return;
    }
    setEditing(account ? undefined : linked[0].id);
    if (!account) onExpand();
  };
  const draft: BankSmsConfiguration = value ?? {
    links: Object.fromEntries(
      accounts.map(({ id, accountEnding, issuer, cashAccountId }) => [
        id,
        { accountEnding, issuer, cashAccountId }
      ])
    )
  };
  const updateLink = (
    current: BankSmsAccountChoice,
    patch: BankSmsAccountLink
  ) => {
    onChange({
      ...draft,
      links: {
        ...draft.links,
        [current.id]: { ...draft.links?.[current.id], ...patch }
      }
    });
  };
  const pick = (labels: string[], select: (index: number) => void) => {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options: [...labels, translate('designSystem.action.cancel')],
        cancelButtonIndex: labels.length
      },
      (index) => {
        if (index < labels.length) select(index);
      }
    );
  };
  const link = account && draft.links?.[account.id];
  const ending = displayed && (draft.links?.[displayed.id] ?? displayed).accountEnding;
  const incomplete = linked.filter(({ id }) => {
    const length = draft.links?.[id]?.accountEnding?.length;
    return length && length !== 4;
  });
  const cashAccounts = accounts.filter(
    (choice) => choice.type === 'cash' && choice.currency === account?.currency
  );
  return (
    <SurfaceCard style={styles.card}>
      {[...new Set(linked.map((choice) => choice.currency))].map((currency) => {
        const peers = linked.filter((choice) => choice.currency === currency);
        if (peers.length < 2) return null;
        const defaults = draft.purchaseAccounts ?? setup.preferences?.purchaseAccounts;
        const selected = selectedPurchaseAccount(setup, value, currency);
        return (
          <View key={currency} style={styles.summary}>
            <PickerField
              label={translate('tracking.bankSms.purchaseAccount') + ' · ' + currency}
              value={selected?.name}
              placeholder={translate('tracking.bankSms.chooseAccount')}
              disabled={disabled}
              onPress={() => pick(
                peers.map((choice) => choice.name),
                (index) => onChange({
                  ...draft,
                  purchaseAccounts: { ...defaults, [currency]: peers[index].id }
                })
              )}
            />
            {!selected && (
              <StyledText variant="caption" style={{ color: colors.status.danger }}>
                {translateDynamic('tracking.bankSms.purchaseAccountRequired', { currency })}
              </StyledText>
            )}
          </View>
        );
      })}
      {linked.length ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[
            translate('tracking.bankSms.linkAccount'),
            displayed?.name ?? translate('tracking.bankSms.chooseAccount'),
            displayed?.currency
          ].filter(Boolean).join(', ')}
          accessibilityState={{
            disabled,
            expanded: single ? Boolean(account) : choosing
          }}
          disabled={disabled}
          onPress={toggleAccount}
          style={styles.accountRow}
        >
          <View style={styles.summary}>
            <StyledText
              variant="subtitle"
              style={{ color: colors.content.link }}
            >
              {displayed?.name ?? translate('tracking.bankSms.chooseAccount')}
            </StyledText>
            {displayed && (
              <StyledText variant="caption" style={{ color: colors.textSecondary }}>
                {[
                  displayed.currency,
                  ending?.length === 4 && translate('tracking.bankSms.accountSuffix') + ' ••' + ending,
                  displayed.lastFour && translate('tracking.bankSms.cardSuffix') + ' ••' + displayed.lastFour
                ].filter(Boolean).join('  ·  ')}
              </StyledText>
            )}
          </View>
          <View style={single && account ? styles.expanded : undefined}>
            <DesignIcon
              name={single ? 'chevronDown' : 'chevronEnd'}
              direction={direction}
              size="sm"
              decorative
              color={colors.content.link}
            />
          </View>
        </Pressable>
      ) : (
        <>
          <StyledText variant="subtitle">
            {accounts.length > 0 && accounts.every((account) => account.type === 'cash')
              ? 'tracking.bankSms.cashOnly'
              : 'tracking.bankSms.noTrackingAccounts'}
          </StyledText>
          <StyledText style={{ color: colors.textSecondary }}>
            tracking.bankSms.returnAfterSave
          </StyledText>
        </>
      )}
      {linked.length > 0 && (
        <StyledText variant="caption" style={{ color: colors.textSecondary }}>
          {translate(
            !displayed
              ? 'tracking.bankSms.chooseMatchingAccount'
              : hasMatchingDigits(displayed, value)
                ? 'tracking.bankSms.accountOptional'
                : 'tracking.bankSms.addMatchingDigits'
          )}
        </StyledText>
      )}
      {choosing && (
        <AppSheet
          visible
          appearance="menu"
          animationType={reducedMotion ? 'none' : 'slide'}
          title={translate('tracking.bankSms.pickDestination')}
          onDismiss={() => setChoosing(false)}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={styles.sheetList}
          >
            {linked.map((choice) => (
              <Pressable
                key={choice.id}
                accessibilityRole="button"
                accessibilityLabel={[choice.name, choice.currency].join(', ')}
                accessibilityState={{ selected: choice.id === editing }}
                style={[
                  styles.choice,
                  { borderBottomColor: colors.borders.default }
                ]}
                onPress={() => {
                  setEditing(choice.id);
                  setChoosing(false);
                  onExpand();
                }}
              >
                <View style={styles.summary}>
                  <StyledText
                    variant="subtitle"
                    style={{ color: colors.content.link }}
                  >
                    {choice.name}
                  </StyledText>
                  <StyledText
                    variant="caption"
                    style={{ color: colors.textSecondary }}
                  >
                    {[
                      choice.currency,
                      !hasMatchingDigits(choice, value) && translate('tracking.bankSms.missingDigits'),
                      choice.lastFour && `•••• ${choice.lastFour}`
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </StyledText>
                </View>
                {choice.id === editing && (
                  <DesignIcon
                    name="check"
                    size="sm"
                    color={colors.content.link}
                    decorative
                  />
                )}
              </Pressable>
            ))}
          </ScrollView>
          <ActionButton
            label="designSystem.action.cancel"
            variant="secondary"
            onPress={() => setChoosing(false)}
          />
        </AppSheet>
      )}
      {account && (
        <View
          style={[styles.fields, { borderTopColor: colors.borders.default }]}
        >
          <FormField
            label={translate('tracking.bankSms.accountDigits')}
            value={link?.accountEnding ?? ''}
            errorText={
              incomplete.some((choice) => choice.id === account.id)
                ? 'tracking.bankSms.fourDigitsRequired'
                : undefined
            }
            keyboardType="number-pad"
            maxLength={4}
            editable={!disabled}
            onChangeText={(text) => {
              const accountEnding = text.replace(/[^0-9٠-٩۰-۹]/g, '');
              updateLink(account, { accountEnding });
              if (accountEnding.length === 4) Keyboard.dismiss();
            }}
          />
          {!account.lastFour && (
            <ActionButton
              variant="quiet"
              label="tracking.bankSms.editCardDigits"
              disabled={disabled}
              onPress={onManageAccounts}
            />
          )}
          <FormField
            label={translate('tracking.bankSms.issuer')}
            value={link?.issuer ?? ''}
            editable={!disabled}
            autoCorrect={false}
            maxLength={64}
            placeholder={account.institution ?? undefined}
            onChangeText={(issuer) => updateLink(account, { issuer })}
          />
          {cashAccounts.length > 0 && (
            <PickerField
              label={translate('tracking.bankSms.cashAccount')}
              value={
                cashAccounts.find((choice) => choice.id === link?.cashAccountId)
                  ?.name
              }
              placeholder={translate('tracking.bankSms.noCashAccount')}
              disabled={disabled}
              onPress={() =>
                pick(
                  [
                    translate('tracking.bankSms.noCashAccount'),
                    ...cashAccounts.map((choice) => choice.name)
                  ],
                  (index) =>
                    updateLink(account, {
                      cashAccountId: cashAccounts[index - 1]?.id
                    })
                )
              }
            />
          )}
        </View>
      )}
      {incomplete
        .filter((choice) => choice.id !== account?.id)
        .map((choice) => (
          <Pressable
            key={choice.id}
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => {
              setEditing(choice.id);
              onExpand();
            }}
            style={styles.accountRow}
          >
            <StyledText
              style={[styles.summary, { color: colors.status.danger }]}
            >
              {choice.name} · {translate('tracking.bankSms.fourDigitsRequired')}
            </StyledText>
            <DesignIcon
              name="chevronEnd"
              direction={direction}
              size="sm"
              color={colors.status.danger}
              decorative
            />
          </Pressable>
        ))}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: minTouchTarget
  },
  summary: { flex: 1, gap: spacing.xs },
  expanded: { transform: [{ rotate: '180deg' }] },
  fields: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.md,
    gap: spacing.sm
  },
  sheetList: { flexGrow: 0, marginBottom: spacing.md },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
    padding: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth
  }
});
