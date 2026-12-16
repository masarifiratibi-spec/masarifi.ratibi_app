import React, { useState } from 'react';
import {
  PixelRatio,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions
} from 'react-native';

import { ActionButton } from '@/design-system/components/ActionButton';
import { leadingTextStyle } from '@/design-system/direction';
import { StyledText } from '@/components/StyledText';
import { DesignIcon } from '@/design-system/icons';
import type { KeywordRule } from '@/domain/app-shell';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import {
  lightThemeColors,
  darkThemeColors,
  type ThemeColors,
  radius,
  spacing
} from '@/design-system/tokens';
import {
  addKeywordRule,
  deleteKeywordRule,
  editKeywordRule,
  setKeywordRuleEnabled
} from '@/features/onboarding/keyword-rules';

export interface TrackingKeywordChipsProps {
  rules: KeywordRule[];
  onChange: (rules: KeywordRule[]) => void;
  onRestore: () => void;
  disabled?: boolean;
  collapsible?: boolean;
}

export const TrackingKeywordChips = React.memo(function TrackingKeywordChips({
  rules,
  onChange,
  onRestore,
  collapsible = false,
  disabled = false
}: TrackingKeywordChipsProps) {
  const { colors, mode: themeMode } = useTheme();
  const styles = themedStyles[themeMode];
  // Memoization must still respond to native font and layout changes.
  const { width } = useWindowDimensions();
  const direction = usePreferenceStore((state) => state.direction);
  const isRtl = direction === 'rtl';
  const stackHeader = width < 390 * PixelRatio.getFontScale();

  const [languageFilter, setLanguageFilter] = useState<'all' | 'ar' | 'en'>(
    'all'
  );
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [draftKeyword, setDraftKeyword] = useState('');
  const [draftLang, setDraftLang] = useState<'ar' | 'en'>(isRtl ? 'ar' : 'en');
  const [addError, setAddError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editKeyword, setEditKeyword] = useState('');

  const activeCount = rules.filter((r) => r.enabled).length;

  const term = search.trim().toLowerCase();
  const visibleRules = rules.filter((rule) =>
    (languageFilter === 'all' || rule.language === languageFilter) &&
    (!term || rule.value.toLowerCase().includes(term))
  );

  const canFold = collapsible && rules.length > 6 && !term && languageFilter === 'all';
  const showRules = !canFold || expanded || Boolean(editingId);
  const addDisabled = disabled || !draftKeyword.trim();
  const handleAddSubmit = () => {
    if (addDisabled) return;
    const result = addKeywordRule(rules, {
      group: 'financial',
      language: draftLang,
      value: draftKeyword.trim()
    });

    if (result.error === 'duplicate') {
      setAddError(translate('appShell.tracking.keywords.duplicate'));
      return;
    }
    if (result.error === 'empty') {
      setAddError(translate('appShell.tracking.keywords.empty'));
      return;
    }

    setAddError(null);
    setDraftKeyword('');
    setSearch('');
    setLanguageFilter('all');
    setIsAdding(false);
    setExpanded(true);
    onChange(result.rules);
  };

  const handleRemove = (rule: KeywordRule) => {
    if (disabled) return;
    onChange(deleteKeywordRule(rules, rule.id));
  };

  const submitKeywordEdit = (rule: KeywordRule) => {
    if (disabled) return;
    const keywordChange = editKeywordRule(rules, rule.id, editKeyword);
    if (keywordChange.error) {
      setAddError(
        translate(`appShell.tracking.keywords.${keywordChange.error}`)
      );
      return;
    }
    setAddError(null);
    setEditingId(null);
    onChange(keywordChange.rules);
  };

  const handleRestore = () => {
    if (disabled) return;
    onRestore();
  };

  return (
    <View style={[styles.container, { direction }]}>
      {/* Header: START = Title (Count) [Right in RTL, Left in LTR], END = Actions [Left in RTL, Right in LTR] */}
      <View
        testID="tracking-keyword-header"
        style={[
          styles.headerRow,
          stackHeader ? { alignItems: 'stretch', flexDirection: 'column' } : null
        ]}
      >
        {/* START: Title */}
        <StyledText
          variant="subtitle"
          style={[styles.titleText, { textAlign: isRtl ? 'right' : 'left' }]}
        >
          {translate('tracking.keywords.sectionTitle')} ({activeCount})
        </StyledText>

        {/* END: Actions */}
        <View style={styles.actionsGroup}>
          {/* Add keyword toggle button */}
          <Pressable
            testID="tracking-add-keyword-toggle"
            onPress={() => {
              setIsAdding(!isAdding);
              setAddError(null);
            }}
            disabled={disabled}
            style={({ pressed }) => [
              styles.addKeywordButton,
              pressed && styles.buttonPressed
            ]}
            accessibilityLabel={translate('appShell.tracking.keywords.add')}
            accessibilityRole="button"
          >
            <DesignIcon
              name="add"
              size="sm"
              color={colors.content.link}
              direction={direction}
              decorative
            />
            <StyledText style={styles.addKeywordText}>
              {translate('appShell.tracking.keywords.add')}
            </StyledText>
          </Pressable>

          {/* Restore defaults button */}
          <Pressable
            testID="tracking-restore-keywords-button"
            onPress={handleRestore}
            disabled={disabled}
            style={({ pressed }) => [
              styles.iconActionButton,
              pressed && styles.buttonPressed
            ]}
            accessibilityLabel={translate('appShell.tracking.keywords.restore')}
            accessibilityRole="button"
          >
            <DesignIcon
              name="sync"
              size="sm"
              color={colors.content.link}
              direction={direction}
              decorative
            />
          </Pressable>
        </View>
      </View>

      {/* Short explanation */}
      <StyledText
        variant="caption"
        style={[
          styles.explanationText,
          leadingTextStyle(direction)
        ]}
      >
        {translate('tracking.keywords.explanation')}
      </StyledText>

      {/* Language filter pills: START = All, MIDDLE = Arabic, END = English */}
      <View style={styles.filterRow}>
        <Pressable
          onPress={() => setLanguageFilter('all')}
          accessibilityState={{ selected: languageFilter === 'all' }}
          style={[
            styles.filterPill,
            languageFilter === 'all' && styles.filterPillActive
          ]}
          accessibilityRole="button"
        >
          <StyledText
            style={[
              styles.filterPillText,
              languageFilter === 'all' && styles.filterPillTextActive
            ]}
          >
            {translate('tracking.keywords.filterAll')}
          </StyledText>
        </Pressable>

        <Pressable
          onPress={() => setLanguageFilter('ar')}
          accessibilityState={{ selected: languageFilter === 'ar' }}
          style={[
            styles.filterPill,
            languageFilter === 'ar' && styles.filterPillActive
          ]}
          accessibilityRole="button"
        >
          <StyledText
            style={[
              styles.filterPillText,
              languageFilter === 'ar' && styles.filterPillTextActive
            ]}
          >
            {translate('common.arabic')}
          </StyledText>
        </Pressable>

        <Pressable
          onPress={() => setLanguageFilter('en')}
          accessibilityState={{ selected: languageFilter === 'en' }}
          style={[
            styles.filterPill,
            languageFilter === 'en' && styles.filterPillActive
          ]}
          accessibilityRole="button"
        >
          <StyledText
            style={[
              styles.filterPillText,
              languageFilter === 'en' && styles.filterPillTextActive
            ]}
          >
            {translate('common.english')}
          </StyledText>
        </Pressable>
      </View>

      <View style={styles.searchRow}>
        <TextInput
          testID="tracking-keyword-search"
          accessibilityLabel={translate('tracking.keywords.search')}
          placeholder={translate('tracking.keywords.search')}
          placeholderTextColor={colors.content.secondary}
          style={[styles.textInput, styles.search, leadingTextStyle(direction)]}
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
          autoComplete="off"
          spellCheck={false}
          importantForAutofill="no"
          autoCapitalize="none"
          returnKeyType="search"
        />
        {search.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translate('common.clearSearch')}
            style={styles.clearSearch}
            onPress={() => setSearch('')}
          >
            <DesignIcon name="close" decorative color={colors.content.primary} />
          </Pressable>
        ) : null}
      </View>
      {visibleRules.length === 0 && (term || languageFilter !== 'all') ? (
        <StyledText variant="caption" accessibilityLiveRegion="polite" style={leadingTextStyle(direction)}>
          {translate('tracking.keywords.noMatch')}
        </StyledText>
      ) : null}

      {/* Inline Add Form if expanded */}
      {isAdding && (
        <View style={styles.addCard}>
          <View style={styles.addInputRow}>
            {/* Input field */}
            <TextInput
              testID="tracking-new-keyword-input"
              value={draftKeyword}
              onChangeText={setDraftKeyword}
              accessibilityLabel={translate('appShell.tracking.keywords.draft')}
              autoCorrect={false}
              autoComplete="off"
              spellCheck={false}
              importantForAutofill="no"
              autoCapitalize="none"
              placeholder={translate('appShell.tracking.keywords.draft')}
              placeholderTextColor={colors.content.secondary}
              style={[
                styles.textInput,
                {
                  textAlign: isRtl ? 'right' : 'left',
                  writingDirection: draftLang === 'ar' ? 'rtl' : 'ltr'
                }
              ]}
              returnKeyType="done"
              onSubmitEditing={handleAddSubmit}
              autoFocus
            />

            {/* Language toggle for new keyword */}
            <Pressable
              onPress={() => setDraftLang(draftLang === 'ar' ? 'en' : 'ar')}
              style={styles.langBadge}
              accessibilityRole="button"
            >
              <StyledText style={styles.langBadgeText}>
                {draftLang === 'ar' ? 'AR' : 'EN'}
              </StyledText>
            </Pressable>

            {/* Submit add button */}
            <Pressable
              testID="tracking-submit-add-keyword"
              onPress={handleAddSubmit}
              accessibilityLabel={translate('appShell.tracking.keywords.add')}
              accessibilityState={{ disabled: addDisabled }}
              disabled={addDisabled}
              style={[
                styles.submitAddButton,
                addDisabled && styles.submitAddButtonDisabled
              ]}
              accessibilityRole="button"
            >
              <DesignIcon
                name="check"
                size="sm"
                color={colors.content.inverse}
                direction={direction}
                decorative
              />
            </Pressable>
          </View>
          {addError ? (
            <StyledText
              accessibilityRole="alert"
              style={[
                styles.addErrorText,
                {
                  textAlign: isRtl ? 'right' : 'left',
                  writingDirection: direction
                }
              ]}
            >
              {addError}
            </StyledText>
          ) : null}
        </View>
      )}

      {canFold ? (
        <ActionButton
          testID="tracking-keywords-expand"
          label={translate('tracking.keywords.manage')}
          icon={<View style={showRules ? styles.up : undefined}>
            <DesignIcon name="chevronDown" size="sm" decorative color={colors.primary} />
          </View>}
          accessibilityState={{ expanded: showRules }}
          variant="secondary"
          disabled={Boolean(editingId)}
          onPress={() => setExpanded((value) => !value)}
        />
      ) : null}
      {/* Searching and adding always reveal matching rules. */}
      <View style={styles.chipsContainer}>
        {showRules && visibleRules.map((rule) => {
          const isArabicKeyword =
            rule.language === 'ar' || /[\u0600-\u06FF]/.test(rule.value);
          return (
            <View
              key={rule.id}
              testID={`tracking-keyword-chip-${rule.id}`}
              style={[styles.chip, stackHeader && rule.origin === 'custom' && styles.stackedChip]}
            >
              {editingId === rule.id ? (
                <TextInput
                  testID={`tracking-keyword-edit-input-${rule.id}`}
                  value={editKeyword}
                  onChangeText={setEditKeyword}
                  autoCorrect={false}
                  autoComplete="off"
                  spellCheck={false}
                  importantForAutofill="no"
                  autoCapitalize="none"
                  onSubmitEditing={() => submitKeywordEdit(rule)}
                  autoFocus
                  style={[styles.editInput, leadingTextStyle(isArabicKeyword ? 'rtl' : 'ltr')]}
                  accessibilityLabel={translate('trust.edit')}
                />
              ) : (
                <StyledText
                  style={[
                    styles.chipText,
                    stackHeader && rule.origin === 'custom' && styles.stackedLabel,
                    {
                      writingDirection: isArabicKeyword ? 'rtl' : 'ltr',
                      textAlign: isArabicKeyword ? 'right' : 'left'
                    }
                  ]}
                >
                  {rule.value}
                </StyledText>
              )}

              {rule.origin === 'custom' ? (
                <Pressable
                  testID={
                    editingId === rule.id
                      ? `tracking-keyword-save-${rule.id}`
                      : `tracking-keyword-edit-${rule.id}`
                  }
                  onPress={() => {
                    if (editingId === rule.id) submitKeywordEdit(rule);
                    else {
                      setEditingId(rule.id);
                      setEditKeyword(rule.value);
                      setAddError(null);
                    }
                  }}
                  disabled={disabled}
                  hitSlop={3}
                  style={styles.chipRemoveButton}
                  accessibilityLabel={translate(
                    editingId === rule.id
                      ? 'tracking.action.save'
                      : 'trust.edit'
                  )}
                  accessibilityRole="button"
                >
                  <DesignIcon
                    name={editingId === rule.id ? 'check' : 'edit'}
                    size="xs"
                    color={colors.content.secondary}
                    direction={direction}
                    decorative
                  />
                </Pressable>
              ) : null}

              {/* END: Remove button × */}
              {
                <Pressable
                  testID={
                    editingId === rule.id
                      ? `tracking-keyword-cancel-${rule.id}`
                      : `tracking-keyword-remove-${rule.id}`
                  }
                  onPress={() => {
                    if (editingId === rule.id) {
                      setEditingId(null);
                      setAddError(null);
                    } else handleRemove(rule);
                  }}
                  disabled={disabled}
                  hitSlop={3}
                  style={styles.chipRemoveButton}
                  accessibilityLabel={
                    editingId === rule.id
                      ? translate('designSystem.action.cancel')
                      : translate('appShell.tracking.keywords.delete').replace(
                          '{{value}}',
                          rule.value
                        )
                  }
                  accessibilityRole="button"
                >
                  <StyledText
                    accessible={false}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    allowFontScaling={false}
                    style={styles.chipActionSymbol}
                  >
                    ×
                  </StyledText>
                </Pressable>
              }
              <Pressable
                testID={`tracking-keyword-toggle-${rule.id}`}
                onPress={() =>
                  onChange(setKeywordRuleEnabled(rules, rule.id, !rule.enabled))
                }
                disabled={
                  disabled ||
                  (rule.origin === 'default' &&
                    rule.group === 'failed_transaction')
                }
                accessibilityRole="switch"
                accessibilityState={{
                  checked: rule.enabled,
                  disabled:
                    disabled ||
                    (rule.origin === 'default' &&
                      rule.group === 'failed_transaction')
                }}
                accessibilityLabel={`${translate(rule.enabled ? 'tracking.action.disable' : 'tracking.action.enable')} ${rule.value}`}
                hitSlop={3}
                style={styles.chipRemoveButton}
              >
                <StyledText
                  accessible={false}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  allowFontScaling={false}
                  style={styles.chipActionSymbol}
                >
                  {rule.enabled ? '✓' : '+'}
                </StyledText>
              </Pressable>
            </View>
          );
        })}
      </View>
      {!isAdding && addError ? (
        <StyledText style={styles.addErrorText} accessibilityRole="alert">
          {addError}
        </StyledText>
      ) : null}
    </View>
  );
});

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    up: { transform: [{ rotate: '180deg' }] },
    container: {
      gap: spacing.md,
      width: '100%'
    },
    headerRow: {
      gap: spacing.sm,
      flexWrap: 'wrap',
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between'
    },
    titleText: {
      flexShrink: 1,
      color: colors.content.primary,
      fontSize: 16,
      fontWeight: '700'
    },
    actionsGroup: {
      alignItems: 'center',
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm
    },
    iconActionButton: {
      alignItems: 'center',
      backgroundColor: colors.surfaces.brandSubtle,
      borderColor: colors.borders.default,
      borderRadius: radius.pill,
      borderWidth: 1,
      minHeight: 48,
      justifyContent: 'center',
      width: 48
    },
    addKeywordButton: {
      alignItems: 'center',
      backgroundColor: colors.surfaces.brandSubtle,
      borderColor: colors.borders.default,
      borderRadius: radius.pill,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 4,
      minHeight: 48,
      justifyContent: 'center',
      paddingHorizontal: 10
    },
    addKeywordText: {
      color: colors.content.link,
      fontSize: 14,
      fontWeight: '700'
    },
    buttonPressed: {
      opacity: 0.7
    },
    explanationText: {
      color: colors.content.secondary,
      fontSize: 15,
      lineHeight: 22
    },
    searchRow: { flexDirection: 'row', alignItems: 'center' },
    search: { minHeight: 48, fontSize: 16 },
    clearSearch: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    filterRow: {
      flexWrap: 'wrap',
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.sm,
      marginVertical: 2
    },
    filterPill: {
      minHeight: 48,
      justifyContent: 'center',
      backgroundColor: colors.surfaces.page,
      borderColor: colors.borders.default,
      borderRadius: radius.pill,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: 4
    },
    filterPillActive: {
      backgroundColor: colors.content.link,
      borderColor: colors.content.link
    },
    filterPillText: {
      color: colors.content.secondary,
      fontSize: 14,
      fontWeight: '600'
    },
    filterPillTextActive: {
      color: colors.content.inverse,
      fontWeight: '700'
    },
    addCard: {
      backgroundColor: colors.surfaces.brandSubtle,
      borderColor: colors.borders.default,
      borderRadius: radius.md,
      borderWidth: 1,
      gap: spacing.xs,
      padding: spacing.sm
    },
    addInputRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs
    },
    textInput: {
      backgroundColor: colors.surfaces.card,
      borderColor: colors.borders.default,
      borderRadius: radius.sm,
      borderWidth: 1,
      color: colors.content.primary,
      flex: 1,
      fontSize: 16,
      minHeight: 48,
      paddingHorizontal: spacing.sm
    },
    langBadge: {
      alignItems: 'center',
      backgroundColor: colors.borders.default,
      borderRadius: radius.sm,
      minHeight: 48,
      justifyContent: 'center',
      paddingHorizontal: 8
    },
    langBadgeText: {
      color: colors.content.link,
      fontSize: 14,
      fontWeight: '700'
    },
    submitAddButton: {
      alignItems: 'center',
      backgroundColor: colors.content.link,
      borderRadius: radius.sm,
      minHeight: 48,
      justifyContent: 'center',
      width: 48
    },
    submitAddButtonDisabled: {
      opacity: 0.4
    },
    addErrorText: {
      color: colors.iconBadges.danger.foreground,
      fontSize: 14
    },
    chipsContainer: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      paddingTop: spacing.xs
    },
    stackedChip: { width: '100%', borderRadius: radius.sm },
    stackedLabel: { flexBasis: '100%' },
    chip: {
      maxWidth: '100%',
      flexWrap: 'wrap',
      alignItems: 'center',
      backgroundColor: colors.surfaces.page,
      borderColor: colors.borders.default,
      borderRadius: 24,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 6,
      minHeight: 48,
      paddingHorizontal: 12,
      paddingVertical: 7
    },
    chipText: {
      color: colors.content.primary,
      flexShrink: 1,
      fontSize: 15,
      lineHeight: 23,
      fontWeight: '600'
    },
    editInput: {
      color: colors.content.primary,
      fontSize: 16,
      minHeight: 44,
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 96,
      padding: 0
    },
    chipRemoveButton: {
      alignItems: 'center',
      backgroundColor: colors.borders.default,
      borderRadius: radius.pill,
      height: 42,
      justifyContent: 'center',
      width: 42
    },
    chipActionSymbol: {
      color: colors.content.secondary,
      fontSize: 18,
      lineHeight: 22,
      includeFontPadding: false,
      textAlign: 'center',
      writingDirection: 'ltr'
    }
  });

const themedStyles = {
  light: createStyles(lightThemeColors),
  dark: createStyles(darkThemeColors)
};
