import { Platform } from 'react-native';
import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';

import { iosTextLayoutStyle, layoutDirectionStyle, leadingTextStyle } from '@/design-system/direction';
import { ActionButton } from '@/design-system/components/ActionButton';
import { useFooterKeyboardLift } from '@/design-system/useFooterKeyboardLift';
import { ChipSelector } from '@/design-system/components/forms/ChipControls';
import { DesignIcon } from '@/design-system/icons';
import { colorTokens, spacing } from '@/design-system/tokens';
import type { Category } from '@/domain/core-finance';
import {
  categoryMutationOwner,
  publishCategoryMutation
} from './publish-category-mutation';
import { useDraftNavigationGuard } from '@/features/shell/useDraftNavigationGuard';
import { currentLocale, translate } from '@/localization/i18n';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import {
  CategoryIconPickerSheet,
  resolveEmojiForKey
} from './CategoryIconPickerSheet';
import { KeyboardAwareScrollView } from '@/design-system/components/KeyboardAwareScrollView';

export function CategoryForm({
  category,
  onClose,
  onSuccess,
  modal = false
}: {
  category?: Category;
  onClose?: () => void;
  onSuccess?: (category: Category) => void;
  modal?: boolean;
}) {
  const theme = useTheme();
  const client = useQueryClient();
  const locale = currentLocale();
  const direction = usePreferenceStore((state) => state.direction);
  const isRtl = direction === 'rtl';

  const [name, setName] = useState(
    category ? (locale === 'ar' ? category.labelAr : category.labelEn) : ''
  );
  const [iconKey, setIconKey] = useState(category?.iconKey ?? 'food');
  const [financialType, setFinancialType] = useState<
    NonNullable<Category['financialType']>
  >(category?.financialType ?? 'expense');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const dirty =
    name !==
      (category
        ? locale === 'ar'
          ? category.labelAr
          : category.labelEn
        : '') ||
    iconKey !== (category?.iconKey ?? 'food') ||
    financialType !== (category?.financialType ?? 'expense');

  useEffect(() => {
    if (!category) return;
    setName(locale === 'ar' ? category.labelAr : category.labelEn);
    setIconKey(category.iconKey ?? 'food');
    setFinancialType(category.financialType ?? 'expense');
    setError(undefined);
  }, [category, locale]);

  const doClose = () => {
    if (onClose) onClose();
    else router.back();
  };
  const { requestClose, leaveAfterSave } = useDraftNavigationGuard({
    dirty,
    discard: () => undefined,
    close: doClose,
    copy: {
      title: translate('coreFinance.categories.discardChanges'),
      message: translate('coreFinance.categories.discardChangesBody'),
      keep: translate('coreFinance.categories.keepEditing'),
      discard: translate('coreFinance.categories.discard')
    }
  });
  const handleCancel = () => {
    if (!savingRef.current) requestClose();
  };

  const handleSave = async () => {
    if (savingRef.current) return;
    if (!name.trim()) {
      setError(translate('coreFinance.validation.required'));
      return;
    }

    const trimmedName = name.trim();
    const input = {
      labelAr:
        locale === 'ar'
          ? trimmedName
          : category?.labelAr && category.labelAr !== category.labelEn
            ? category.labelAr
            : trimmedName,
      labelEn:
        locale === 'en'
          ? trimmedName
          : category?.labelEn && category.labelEn !== category.labelAr
            ? category.labelEn
            : trimmedName,
      financialType,
      parentId: category?.parentId ?? null,
      iconKey,
      colorKey: category?.colorKey ?? null,
      isFavorite: category?.isFavorite ?? false
    };

    savingRef.current = true;
    setSaving(true);
    setError(undefined);
    const ownerId = categoryMutationOwner();
    try {
      const result = category
        ? await coreFinanceService.updateCategory(category.id, input)
        : await coreFinanceService.createCategory(input);
      await publishCategoryMutation(client, result, ownerId);
      leaveAfterSave(() => {
        if (onSuccess) onSuccess(result.value);
        else if (onClose) onClose();
        else router.dismissTo('/categories');
      });
    } catch {
      setError(translate('coreFinance.state.error'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const emoji = resolveEmojiForKey(iconKey);
  const keyboardLift = useFooterKeyboardLift(!pickerOpen);
  const isEditing = Boolean(category);
  const headerTitle = isEditing
    ? translate('coreFinance.categories.editCategoryTitle')
    : translate('coreFinance.categories.addCategoryTitle');

  const content = (
    <>
      <KeyboardAwareScrollView
        pinnedFooter
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ──────────── Top Navigation Bar ──────────── */}
        <View
          style={[
            styles.navBar,
            styles.physicalLtr,
            { flexDirection: isRtl ? 'row-reverse' : 'row' }
          ]}
        >
          {/* Close action (✕) */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translate('coreFinance.cancel')}
            onPress={handleCancel}
            disabled={saving}
            style={styles.navBtn}
            hitSlop={8}
          >
            <DesignIcon
              name="close"
              label={translate('coreFinance.cancel')}
              color={theme.colors.textSecondary}
              size="sm"
              decorative
            />
          </Pressable>

          {/* Centered Title */}
          <Text
            style={[
              styles.navTitle,
              {
                color: theme.colors.textPrimary,
                textAlign: 'center',
                writingDirection: direction
              }
            ]}
          >
            {headerTitle}
          </Text>

          <View style={styles.navBtn} />
        </View>

        {/* ──────────── Hero Emoji Section ──────────── */}
        <View style={styles.heroSection}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translate('coreFinance.categories.chooseIcon')}
            onPress={() => setPickerOpen(true)}
            style={[
              styles.heroBadge,
              {
                backgroundColor:
                  theme.colors.surfaces?.grouped ?? colorTokens.raw['F1F5F3'],
                borderColor:
                  theme.colors.borders?.subtle ?? colorTokens.raw['E8EFEC']
              }
            ]}
          >
            <Text maxFontSizeMultiplier={1.4} style={styles.heroEmoji}>{emoji}</Text>
            {/* Small smiley overlay badge */}
            <View style={styles.smileyBadge}>
              <Text maxFontSizeMultiplier={1.2} style={styles.smileyEmoji}>😊</Text>
            </View>
          </Pressable>

          <Text
            style={[
              styles.heroHint,
              {
                color: theme.colors.textSecondary,
                textAlign: 'center',
                writingDirection: direction
              }
            ]}
          >
            {locale === 'ar'
              ? 'اضغط لاختيار رمز تعبيري'
              : 'Tap to choose an emoji'}
          </Text>
        </View>

        {/* ──────────── Single Simple Name Field ──────────── */}
        <View style={styles.fieldSection}>
          <Text
            style={[
              styles.fieldLabel,
              {
                color: theme.colors.textSecondary,
                textAlign: isRtl ? 'right' : 'left',
                writingDirection: direction
              },
              Platform.OS === 'android' ? leadingTextStyle(direction) : iosTextLayoutStyle(direction, styles.fieldLabel)
            ]}
          >
            {translate('coreFinance.categories.groupName')}
          </Text>
          <TextInput
            editable={!saving}
            maxLength={100}
            value={name}
            onChangeText={setName}
            placeholder={translate(
              'coreFinance.categories.categoryNamePlaceholder'
            )}
            placeholderTextColor={theme.colors.textSecondary}
            style={[
              styles.textInput,
              {
                backgroundColor: theme.colors.surface,
                borderColor: error
                  ? theme.colors.status.danger
                  : (theme.colors.borders?.subtle ?? colorTokens.raw['E7E9E6']),
                color: theme.colors.textPrimary,
                textAlign: isRtl ? 'right' : 'left',
                writingDirection: direction
              }
            ]}
          />

          {error ? (
            <Text
              accessibilityRole="alert"
              style={[styles.errorText, leadingTextStyle(direction), { color: theme.colors.status.danger }]}
            >
              {error}
            </Text>
          ) : null}
        </View>

        <View style={styles.fieldSection}>
          <Text
            style={[
              styles.fieldLabel,
              {
                color: theme.colors.textSecondary,
                textAlign: isRtl ? 'right' : 'left',
                writingDirection: direction
              },
              Platform.OS === 'android' ? leadingTextStyle(direction) : iosTextLayoutStyle(direction, styles.fieldLabel)
            ]}
          >
            {translate('coreFinance.filters.type')}
          </Text>
          <ChipSelector
            options={[
              translate('coreFinance.type.expense'),
              translate('coreFinance.type.income')
            ]}
            selected={[translate(`coreFinance.type.${financialType}` as never)]}
            onToggle={(value) =>
              setFinancialType(
                value === translate('coreFinance.type.income')
                  ? 'income'
                  : 'expense'
              )
            }
          />
        </View>
      </KeyboardAwareScrollView>

      <View style={[styles.footer, {
        backgroundColor: theme.colors.surfaces.card,
        borderTopColor: theme.colors.borders.subtle,
        marginBottom: keyboardLift
      }]}>
        <ActionButton
          size="large"
          label={translate('coreFinance.categories.save')}
          loading={saving}
          onPress={() => void handleSave()}
        />
      </View>
      {/* Emoji Picker Sheet */}
      <CategoryIconPickerSheet
        visible={pickerOpen}
        selectedKey={iconKey}
        onSelect={(key) => setIconKey(key)}
        onClose={() => setPickerOpen(false)}
      />
    </>
  );
  return modal ? (
    <Modal
      visible
      transparent={false}
      animationType="slide"
      onRequestClose={handleCancel}
    >
      <View
        testID="category-form-modal-content"
        accessibilityViewIsModal
        style={{
          flex: 1,
          backgroundColor: theme.colors.background ?? colorTokens.raw['F6F8F7'],
          paddingTop: 20
        }}
      >
        {content}
      </View>
    </Modal>
  ) : (
    content
  );
}

const styles = StyleSheet.create({
  physicalLtr: {
    ...layoutDirectionStyle('ltr'),
    display: 'flex',
    writingDirection: 'ltr'
  },
  container: {
    gap: spacing.lg,
    paddingBottom: spacing.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md
  },

  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md
  },
  // Top Nav Bar
  navBar: {
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
    minHeight: 48
  },
  navBtn: {
    alignItems: 'center',
    borderRadius: 999,
    height: 48,
    justifyContent: 'center',
    width: 48
  },
  navTitle: {
    flex: 1,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.2
  },

  // Hero Section
  heroSection: {
    alignItems: 'center',
    gap: spacing.xs,
    marginVertical: spacing.md
  },
  heroBadge: {
    alignItems: 'center',
    borderRadius: 24,
    borderWidth: 1,
    height: 96,
    justifyContent: 'center',
    position: 'relative',
    width: 96
  },
  heroEmoji: {
    fontSize: 46
  },
  smileyBadge: {
    alignItems: 'center',
    backgroundColor: colorTokens.raw['FFFFFF'],
    borderRadius: 12,
    bottom: -4,
    height: 24,
    justifyContent: 'center',
    position: 'absolute',
    right: -4,
    width: 24,
    elevation: 2,
    shadowColor: colorTokens.raw['000'],
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2
  },
  smileyEmoji: {
    fontSize: 13
  },
  heroHint: {
    fontSize: 14,
    fontWeight: '500',
    marginTop: spacing.sm
  },

  // Simple Name Field
  fieldSection: {
    gap: spacing.sm,
    marginTop: spacing.sm
  },
  fieldLabel: {
    fontSize: 15,
    lineHeight: 23,
    fontWeight: '600'
  },
  textInput: {
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 16,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  errorText: {
    fontSize: 14,
    lineHeight: 21,
    fontWeight: '500',
    marginTop: 2
  }
});
