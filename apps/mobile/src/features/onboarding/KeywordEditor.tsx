import React, { memo, useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { ChipSelector } from '@/design-system/components/forms/ChipControls';
import { FormField } from '@/design-system/components/forms/FormField';
import { useTheme } from '@/state/theme-context';
import { usePreferenceStore } from '@/state/preferences';
import { DesignIcon } from '@/design-system/icons';
import { GroupedList } from '@/design-system/components/navigation/GroupedList';
import type { KeywordRule } from '@/domain/app-shell';
import { currentLocale, translate } from '@/localization/i18n';
import {
  type KeywordRuleSummary,
  addKeywordRule,
  deleteKeywordRule,
  deriveKeywordRuleSummaries,
  setKeywordRuleEnabled,
  restoreDefaultKeywordRules
} from './keyword-rules';

interface KeywordEditorProps {
  rules: KeywordRule[];
  onChange: (rules: KeywordRule[]) => void;
  recentUseByRuleId?: Record<
    string,
    { count: number; lastUsedAt: number | null }
  >;
}

export function KeywordEditor({
  rules,
  onChange,
  recentUseByRuleId
}: KeywordEditorProps) {
  const [language, setLanguage] = useState<KeywordRule['language']>('ar');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const locale = currentLocale();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width < 350 * fontScale;
  const direction = usePreferenceStore(state => state.direction);
  const searchIndex = useMemo(
    () =>
      deriveKeywordRuleSummaries(rules, recentUseByRuleId)
        .filter((rule) => rule.language === language)
        .map((rule) => ({ rule, text: rule.value.toLocaleLowerCase(locale) })),
    [language, locale, recentUseByRuleId, rules]
  );
  const visibleRules = useMemo(() => {
    const term = query.toLocaleLowerCase(locale);
    return term
      ? searchIndex.filter(({ text }) => text.includes(term))
      : searchIndex;
  }, [locale, query, searchIndex]);

  function commitAdd() {
    const result = addKeywordRule(rules, {
      group: 'financial',
      language,
      value: draft
    });
    setError(
      result.error === 'duplicate'
        ? translate('appShell.tracking.keywords.duplicate')
        : result.error === 'empty'
          ? translate('appShell.tracking.keywords.empty')
          : null
    );
    if (!result.error) {
      setDraft('');
      onChange(result.rules);
    }
  }

  const commitToggle = useCallback(
    (id: string, enabled: boolean) => {
      setError(null);
      onChange(setKeywordRuleEnabled(rules, id, enabled));
    },
    [onChange, rules]
  );
  const commitDelete = useCallback(
    (id: string) => onChange(deleteKeywordRule(rules, id)),
    [onChange, rules]
  );

  return (
    <View style={styles.stack}>
      <View style={width >= 380 * fontScale ? [styles.addRow, {direction}] : styles.stack}>
        <View style={width >= 380 * fontScale ? styles.copy : undefined}>
          <FormField
            label={translate('appShell.tracking.keywords.search')}
            onChangeText={setQuery}
            variant="search"
            placeholder={translate('tracking.guide.search')}
            value={query}
          />
        </View>
        <View>
          <ChipSelector
            options={[translate('common.arabic'), translate('common.english')]}
            selected={[
              translate(language === 'ar' ? 'common.arabic' : 'common.english')
            ]}
            onToggle={(label) =>
              setLanguage(label === translate('common.arabic') ? 'ar' : 'en')
            }
          />
        </View>
      </View>
      <View style={stacked ? styles.stack : [styles.addRow, {direction}]}>
        <View style={stacked ? undefined : styles.copy}>
      <FormField
        label={translate('appShell.tracking.keywords.draft')}
        onChangeText={setDraft}
        value={draft}
      />
        </View>
      <ActionButton
        variant="secondary"
        label={translate('appShell.tracking.keywords.add')}
        onPress={commitAdd}
      />
      </View>
      {error ? (
        <StyledText accessibilityRole="alert">{error}</StyledText>
      ) : null}
      {visibleRules.map(({ rule }) => (
        <KeywordRow
          key={rule.id}
          rule={rule}
          onToggle={commitToggle}
          onDelete={commitDelete}
        />
      ))}
      <ActionButton
        label={translate('appShell.tracking.keywords.restore')}
        onPress={() => onChange(restoreDefaultKeywordRules(rules))}
        variant="secondary"
      />
    </View>
  );
}

const KeywordRow = memo(function KeywordRow({
  rule,
  onToggle,
  onDelete
}: {
  rule: KeywordRuleSummary;
  onToggle: (id: string, enabled: boolean) => void;
  onDelete: (id: string) => void;
}) {
  const { colors } = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locked = rule.origin === 'default' && rule.group === 'failed_transaction';
  const status = translate(rule.enabled ? 'tracking.senders.enabled' : 'tracking.senders.disabled');
  const action = translate(rule.enabled ? 'tracking.action.disable' : 'tracking.action.enable');
  const usage = translate('appShell.tracking.keywords.useCount').replace(
    '{{value}}', String(rule.recentUseCount)
  );
  const lockedLabel = translate('tracking.keywords.fixed');
  return (
    <GroupedList label={rule.value}>
      <View style={[styles.row, { direction }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${rule.value}، ${status}، ${usage}، ${locked ? lockedLabel : action}`}
          accessibilityState={{ disabled: locked }}
          disabled={locked}
          onPress={() => onToggle(rule.id, !rule.enabled)}
          style={styles.toggle}
        >
          <View style={styles.copy}>
            <StyledText variant="subtitle">{rule.value}</StyledText>
            <StyledText variant="caption" style={{color: colors.textSecondary, fontSize: 13, lineHeight: 20}}>
              {`${status} · ${usage}`}
            </StyledText>
          </View>
          <StyledText variant="caption" style={{
            color: locked ? colors.textSecondary : colors.primary,
            fontWeight: locked ? '400' : '700',
            fontSize: 14,
            lineHeight: 21,
            paddingHorizontal: 10,
            paddingVertical: 8,
            maxWidth: '45%',
            borderRadius: 10,
            backgroundColor: locked ? 'transparent' : colors.surfaces.page
          }}>
            {locked ? lockedLabel : action}
          </StyledText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={translate('appShell.tracking.keywords.delete').replace('{{value}}', rule.value)}
          onPress={() => onDelete(rule.id)}
          style={[styles.remove, { borderStartColor: colors.border }]}
        >
          <DesignIcon decorative name="trash" color={colors.textSecondary} size="md" />
        </Pressable>
      </View>
    </GroupedList>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  toggle: { flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingStart: 12, paddingVertical: 8 },
  copy: { flex: 1, gap: 2 },
  remove: { marginStart: 8, borderStartWidth: 1, width: 52, height: 48, alignItems: 'center', justifyContent: 'center' },
  addRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  stack: { gap: 10 }
});
