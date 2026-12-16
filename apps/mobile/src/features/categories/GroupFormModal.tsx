import React, { useRef, useState } from 'react';
import {
  Modal,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { layoutDirectionStyle } from '@/design-system/direction';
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

const PALETTE_COLORS = [
  { color: colorTokens.raw['E91E63'], label: 'coreFinance.categories.palette.pink' },
  { color: colorTokens.raw['5C6BC0'], label: 'coreFinance.categories.palette.indigo' },
  { color: colorTokens.raw['FFA726'], label: 'coreFinance.categories.palette.amber' },
  { color: colorTokens.raw['AB47BC'], label: 'coreFinance.categories.palette.purple' },
  { color: colorTokens.raw['EF5350'], label: 'coreFinance.categories.palette.red' },
  { color: colorTokens.raw['42A5F5'], label: 'coreFinance.categories.palette.blue' },
  { color: colorTokens.raw['FF7043'], label: 'coreFinance.categories.palette.orange' },
  { color: colorTokens.raw['103F37'], label: 'coreFinance.categories.palette.teal' },
] as const;

export function GroupFormModal({
  visible,
  onClose,
  onCreated,
  financialType: requiredFinancialType
}: {
  visible: boolean;
  onClose: () => void;
  onCreated?: (group: Category) => void | Promise<void>;
  financialType?: NonNullable<Category['financialType']>;
}) {
  const theme = useTheme();
  const client = useQueryClient();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = currentLocale();
  const isRtl = direction === 'rtl';

  const [name, setName] = useState('');
  const [iconKey, setIconKey] = useState('housing');
  const [selectedColor, setSelectedColor] = useState<string>(
    colorTokens.raw['103F37']
  );
  const [financialType, setFinancialType] = useState<
    NonNullable<Category['financialType']>
  >(requiredFinancialType ?? 'expense');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState<string>();
  const [pickerOpen, setPickerOpen] = useState(false);

  const emoji = resolveEmojiForKey(iconKey);
  const { requestClose, leaveAfterSave } = useDraftNavigationGuard({
    dirty: Boolean(
      name ||
      iconKey !== 'housing' ||
      selectedColor !== colorTokens.raw['103F37'] ||
      financialType !== (requiredFinancialType ?? 'expense')
    ),
    discard: () => undefined,
    close: onClose,
    copy: {
      title: translate('coreFinance.categories.discardChanges'),
      message: translate('coreFinance.categories.discardChangesBody'),
      keep: translate('coreFinance.categories.keepEditing'),
      discard: translate('coreFinance.categories.discard')
    }
  });
  const handleClose = () => {
    if (!savingRef.current) requestClose();
  };

  const handleSave = async () => {
    if (savingRef.current) return;
    if (!name.trim()) {
      setError(translate('coreFinance.validation.required'));
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setError(undefined);
    const ownerId = categoryMutationOwner();
    try {
      const result = await coreFinanceService.createCategory({
        labelAr: name.trim(),
        labelEn: name.trim(),
        financialType: requiredFinancialType ?? financialType,
        iconKey,
        colorKey: selectedColor,
        parentId: null,
        isFavorite: false
      });
      await publishCategoryMutation(client, result, ownerId);
      setName('');
      if (onCreated) await onCreated(result.value);
      leaveAfterSave(onClose);
    } catch {
      setError(translate('coreFinance.state.error'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="slide"
        onRequestClose={handleClose}
      >
        <Pressable
          testID="group-form-modal-backdrop"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.backdrop}
          onPress={handleClose}
        />
        <View
          testID="group-form-modal-content"
          accessibilityViewIsModal
          style={[
            styles.modalContent,
            { backgroundColor: theme.colors.surface }
          ]}
        >
          {/* Top Nav Bar */}
          <View
            style={[
              styles.navBar,
              styles.physicalLtr,
              { flexDirection: isRtl ? 'row-reverse' : 'row' }
            ]}
          >
            {/* Close action */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={translate('coreFinance.cancel')}
              onPress={handleClose}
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

            {/* Title */}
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
              {translate('coreFinance.categories.newGroup')}
            </Text>

            {/* Save checkmark */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={translate('coreFinance.categories.save')}
              disabled={saving}
              accessibilityState={{ busy: saving, disabled: saving }}
              onPress={() => void handleSave()}
              style={[
                styles.navBtn,
                styles.navSaveBtn,
                {
                  backgroundColor: colorTokens.teal[900],
                  opacity: saving ? 0.6 : 1
                }
              ]}
            >
              {saving ? (
                <ActivityIndicator color={colorTokens.raw['FFFFFF']} />
              ) : (
                <DesignIcon
                  name="check"
                  label={translate('coreFinance.categories.save')}
                  color={colorTokens.raw['FFFFFF']}
                  size="sm"
                  decorative
                />
              )}
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
          >
            {/* Hero Folder Icon */}
            <View style={styles.heroSection}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPickerOpen(true)}
                style={[
                  styles.heroBadge,
                  {
                    backgroundColor:
                      theme.colors.surfaces?.grouped ??
                      colorTokens.raw['EAF5F0'],
                    borderColor:
                      theme.colors.borders?.subtle ?? colorTokens.raw['E8EFEC']
                  }
                ]}
              >
                <Text maxFontSizeMultiplier={1.2} style={styles.heroEmoji}>{emoji}</Text>
                {/* Tiny smiley overlay badge */}
                <View style={styles.smileyBadge}>
                  <Text style={styles.smileyEmoji}>😊</Text>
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

            {/* Name Field */}
            <View style={styles.fieldSection}>
              <Text
                style={[
                  styles.fieldLabel,
                  {
                    color: theme.colors.textSecondary,
                    textAlign: isRtl ? 'right' : 'left',
                    writingDirection: direction
                  }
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
                  'coreFinance.categories.groupNamePlaceholder'
                )}
                placeholderTextColor={theme.colors.textSecondary}
                style={[
                  styles.textInput,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: error
                      ? theme.colors.status.danger
                      : (theme.colors.borders?.subtle ??
                        colorTokens.raw['E7E9E6']),
                    color: theme.colors.textPrimary,
                    textAlign: isRtl ? 'right' : 'left',
                    writingDirection: direction
                  }
                ]}
              />

              {error ? <Text accessibilityRole="alert" style={[styles.errorText, { color: theme.colors.status.danger, writingDirection: direction, textAlign: isRtl ? 'right' : 'left' }]}>{error}</Text> : null}

              <Text
                style={[
                  styles.helperText,
                  {
                    color: theme.colors.textSecondary,
                    textAlign: isRtl ? 'right' : 'left',
                    writingDirection: direction
                  }
                ]}
              >
                {translate('coreFinance.categories.groupHelper')}
              </Text>
            </View>

            <View style={styles.fieldSection}>
              <Text
                style={[
                  styles.fieldLabel,
                  {
                    color: theme.colors.textSecondary,
                    textAlign: isRtl ? 'right' : 'left',
                    writingDirection: direction
                  }
                ]}
              >
                {translate('coreFinance.filters.type')}
              </Text>
              <ChipSelector
                options={
                  requiredFinancialType
                    ? [translate(`coreFinance.type.${requiredFinancialType}`)]
                    : [
                        translate('coreFinance.type.expense'),
                        translate('coreFinance.type.income')
                      ]
                }
                selected={[
                  translate(`coreFinance.type.${financialType}` as never)
                ]}
                onToggle={(value) =>
                  setFinancialType(
                    value === translate('coreFinance.type.income')
                      ? 'income'
                      : 'expense'
                  )
                }
              />
            </View>

            {/* Color Palette */}
            <View style={styles.fieldSection}>
              <Text
                style={[
                  styles.fieldLabel,
                  {
                    color: theme.colors.textSecondary,
                    textAlign: isRtl ? 'right' : 'left',
                    writingDirection: direction
                  }
                ]}
              >
                {translate('coreFinance.categories.color')}
              </Text>

              <View
                style={[
                  styles.paletteRow,
                  { flexDirection: isRtl ? 'row-reverse' : 'row' }
                ]}
              >
                {PALETTE_COLORS.map(({ color: c, label }) => {
                  const isSelected = selectedColor === c;
                  return (
                    <Pressable
                      key={c}
                      accessibilityLabel={translate(label)}
                      accessibilityState={{ selected: isSelected }}
                      accessibilityRole="button"
                      onPress={() => setSelectedColor(c)}
                      style={[styles.colorDot, { backgroundColor: c }]}
                    >
                      {isSelected ? (
                        <Text allowFontScaling={false} style={styles.checkIcon}>✓</Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Emoji Picker Sheet */}
      <CategoryIconPickerSheet
        visible={pickerOpen}
        selectedKey={iconKey}
        onSelect={(key) => setIconKey(key)}
        onClose={() => setPickerOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  physicalLtr: {
    ...layoutDirectionStyle('ltr'),
    display: 'flex',
    writingDirection: 'ltr'
  },
  backdrop: {
    backgroundColor: 'rgba(6, 29, 25, 0.52)',
    flex: 1
  },
  modalContent: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '90%',
    paddingBottom: 32,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md
  },
  navBar: {
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    minHeight: 48
  },
  navBtn: {
    alignItems: 'center',
    borderRadius: 999,
    height: 48,
    justifyContent: 'center',
    width: 48
  },
  navSaveBtn: {
    elevation: 3,
    shadowColor: colorTokens.teal[900],
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.22,
    shadowRadius: 4
  },
  navTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700'
  },
  scrollBody: {
    gap: spacing.lg,
    paddingBottom: spacing.xl
  },
  heroSection: {
    alignItems: 'center',
    gap: spacing.xs,
    marginVertical: spacing.sm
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
    marginTop: spacing.xs,
    lineHeight: 22
  },
  fieldSection: {
    gap: spacing.xs
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: 0.2
  },
  textInput: {
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 15,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  helperText: {
    fontSize: 14,
    lineHeight: 22,
    marginTop: 4
  },
  errorText: {
    fontSize: 14,
    lineHeight: 22,
    fontWeight: '500',
    marginTop: 2
  },
  paletteRow: {
    alignSelf: 'center',
    maxWidth: 4 * 48 + 3 * spacing.sm,
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs
  },
  colorDot: {
    alignItems: 'center',
    borderRadius: 999,
    height: 48,
    justifyContent: 'center',
    width: 48
  },
  checkIcon: {
    backgroundColor: colorTokens.teal[900],
    borderColor: colorTokens.raw['FFFFFF'],
    borderWidth: 1,
    borderRadius: 13,
    lineHeight: 24,
    width: 26,
    textAlign: 'center',
    color: colorTokens.raw['FFFFFF'],
    fontSize: 16,
    fontWeight: '700'
  }
});
