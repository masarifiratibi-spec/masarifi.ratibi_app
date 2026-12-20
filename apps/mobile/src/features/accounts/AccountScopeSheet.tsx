import { beginScreenNavigation } from '@/services/platform/screen-performance';
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import { iosTextLayoutStyle } from '@/design-system/direction';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { DesignIcon } from '@/design-system/icons';
import { radius, spacing } from '@/design-system/tokens';
import { AccountScopePicker } from '@/features/transactions/AccountPicker';
import { translate } from '@/localization/i18n';
import { useCoreFinanceViewState } from '@/state/core-finance-view-state';
import { useTheme } from '@/state/theme-context';
import { usePreferenceStore } from '@/state/preferences';

/**
 * Shared account scope selector: "All Accounts" or one specific account.
 * Home and Transactions both open this sheet, and both read the selection
 * from `useCoreFinanceViewState` so they can never disagree.
 */
export function AccountScopeSheet({
  inline,
  visible,
  onDismiss
}: {
  inline?: boolean;
  visible: boolean;
  onDismiss: () => void;
}) {
  const selectedAccountId = useCoreFinanceViewState(
    (state) => state.selectedAccountId
  );
  const selectAccount = useCoreFinanceViewState((state) => state.selectAccount);
  const direction = usePreferenceStore((state) => state.direction);
  const { colors } = useTheme();
  const isRtl = direction === 'rtl';

  const close = () => {
    onDismiss();
  };

  const choose = (accountId: string | null) => {
    selectAccount(accountId);
    close();
  };

  const handleManageAccounts = () => {
    close();
    beginScreenNavigation('/accounts');
    router.push('/accounts');
  };

  // The inline host is already inside the root safe area. Android modals
  // also exclude the navigation bar unless navigationBarTranslucent is set.
  const bottomSafe = inline || Platform.OS === 'android';

  return (
    <AppSheet
      inline={inline}
      appearance="menu"
      bottomPadding={bottomSafe ? spacing.xs : undefined}
      animationType={Platform.OS === 'android' ? 'none' : 'slide'}
      title={translate('coreFinance.home.accountScope.title')}
      visible={visible}
      onDismiss={close}
    >
      <View
        testID="account-scope-sheet"
        style={[styles.container, { direction }]}
      >
        {/* 1. All Accounts Card */}
        <AllAccountsOption
          selected={selectedAccountId === null}
          onPress={() => choose(null)}
          direction={direction}
          isRtl={isRtl}
        />

        {/* 2. Search & Account List */}
        <View testID="account-scope-list-region" style={styles.pickerContainer}>
          <AccountScopePicker
            selectedId={selectedAccountId ?? undefined}
            onSelect={(account) => choose(account.id)}
          />
        </View>

        {/* 3. Manage Accounts Action Card */}
        <Pressable
          testID="account-scope-manage-accounts"
          accessibilityLabel={translate('coreFinance.home.manageAccounts')}
          accessibilityRole="button"
          onPress={handleManageAccounts}
          style={({ pressed }) => [
            styles.manageCard,
            pressed && styles.cardPressed
          ]}
        >
          {/* START: Settings icon badge & label */}
          <View style={[styles.manageIdentity, { flexDirection: 'row' }]}>
            <View style={[styles.iconBadge, { backgroundColor: colors.iconBadges.primary.background }]}>
              <DesignIcon
                name="settings"
                size="sm"
                color={colors.iconBadges.primary.foreground}
                direction={direction}
                decorative
              />
            </View>
            <Text
              style={[
                styles.manageLabel,
                { color: colors.content.primary },
                {
                  textAlign: isRtl ? 'right' : 'left',
                  writingDirection: direction
                },
                iosTextLayoutStyle(direction, styles.manageLabel)
              ]}
            >
              {translate('coreFinance.home.manageAccounts')}
            </Text>
          </View>

          {/* END: Chevron pointing in reading direction (left in RTL, right in LTR) */}
          <DesignIcon
            name="chevronEnd"
            size="sm"
            color={colors.content.secondary}
            direction={direction}
            decorative
          />
        </Pressable>

        {/* 4. Cancel Button */}
        <Pressable
          testID="account-scope-cancel-button"
          accessibilityRole="button"
          accessibilityLabel={translate('coreFinance.cancel')}
          onPress={close}
          style={({ pressed }) => [
            styles.cancelButton,
            pressed && styles.cardPressed
          ]}
        >
          <Text style={[styles.cancelText, { color: colors.primary }]}>
            {translate('coreFinance.cancel')}
          </Text>
        </Pressable>
      </View>
    </AppSheet>
  );
}

function AllAccountsOption({
  selected,
  onPress,
  direction,
  isRtl
}: {
  selected: boolean;
  onPress: () => void;
  direction: 'rtl' | 'ltr';
  isRtl: boolean;
}) {
  const { colors } = useTheme();
  const label = translate('coreFinance.home.allAccounts');

  return (
    <Pressable
      testID="account-scope-all"
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.allAccountsCard,
        {
          backgroundColor: selected ? colors.iconBadges.primary.background : colors.surfaces.card,
          borderColor: selected ? colors.primary : colors.borders.default,
          borderWidth: selected ? 1.5 : 1
        },
        pressed && styles.cardPressed
      ]}
    >
      {/* START: Icon & Title */}
      <View style={[styles.allAccountsIdentity, { flexDirection: 'row' }]}>
        <View style={[styles.iconBadge, { backgroundColor: colors.iconBadges.primary.background }]}>
          <DesignIcon
            name="accounts"
            size="sm"
            color={colors.iconBadges.primary.foreground}
            direction={direction}
            decorative
          />
        </View>
        <Text
          style={[
            styles.allAccountsTitle,
            { color: colors.content.primary },
            {
              textAlign: isRtl ? 'right' : 'left',
              writingDirection: direction
            },
            iosTextLayoutStyle(direction, styles.allAccountsTitle)
          ]}
        >
          {label}
        </Text>
      </View>

      {/* END: Selected Checkmark indicator */}
      {selected ? (
        <View style={[styles.checkCircle, { backgroundColor: colors.primary }]}>
          <DesignIcon
            name="check"
            size="xs"
            color={colors.textInverse}
            direction={direction}
            decorative
          />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    // Let only the list give up space when the sheet hits its height limit.
    flexShrink: 1,
    minHeight: 0,
    gap: spacing.sm,
    paddingTop: spacing.xs
  },
  allAccountsCard: {
    alignItems: 'center',
    borderRadius: radius.card,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  allAccountsIdentity: {
    alignItems: 'center',
    flex: 1,
    gap: spacing.md
  },
  allAccountsTitle: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '700'
  },
  iconBadge: {
    alignItems: 'center',
    borderRadius: radius.md,
    height: 42,
    justifyContent: 'center',
    width: 42
  },
  checkCircle: {
    alignItems: 'center',
    borderRadius: radius.pill,
    height: 24,
    justifyContent: 'center',
    width: 24
  },
  pickerContainer: {
    flexShrink: 1,
    minHeight: 0,
    maxHeight: 440
  },
  manageCard: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderRadius: radius.card,
    borderWidth: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: spacing.sm
  },
  manageIdentity: {
    alignItems: 'center',
    flex: 1,
    gap: spacing.md
  },
  manageLabel: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '700'
  },
  cancelButton: {
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    backgroundColor: 'transparent',
    justifyContent: 'center',
    minHeight: 48
  },
  cancelText: {
    fontSize: 16,
    fontWeight: '700'
  },
  cardPressed: {
    opacity: 0.8
  }
});
