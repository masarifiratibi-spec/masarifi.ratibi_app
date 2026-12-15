import React, { memo, useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { ChipSelector } from '@/design-system/components/forms/ChipControls';
import { FormField } from '@/design-system/components/forms/FormField';
import {
  GroupedList,
  NavigationRow
} from '@/design-system/components/navigation/GroupedList';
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
      <ChipSelector
        options={[translate('common.arabic'), translate('common.english')]}
        selected={[
          translate(language === 'ar' ? 'common.arabic' : 'common.english')
        ]}
        onToggle={(label) =>
          setLanguage(label === translate('common.arabic') ? 'ar' : 'en')
        }
      />
      <FormField
        label={translate('appShell.tracking.keywords.search')}
        onChangeText={setQuery}
        variant="search"
        value={query}
      />
      <FormField
        label={translate('appShell.tracking.keywords.draft')}
        onChangeText={setDraft}
        value={draft}
      />
      <ActionButton
        size="large"
        label={translate('appShell.tracking.keywords.add')}
        onPress={commitAdd}
      />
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
  return (
    <GroupedList label={rule.value}>
      <NavigationRow
        label={rule.value}
        description={translate('appShell.tracking.keywords.useCount').replace(
          '{{value}}',
          String(rule.recentUseCount)
        )}
        disabled={rule.origin === 'default' && rule.group === 'failed_transaction'}
        status={translate(rule.enabled ? 'tracking.action.disable' : 'tracking.action.enable')}
        onPress={() => onToggle(rule.id, !rule.enabled)}
      />
      <ActionButton
        label={translate('appShell.tracking.keywords.delete').replace(
          '{{value}}',
          rule.value
        )}
        onPress={() => onDelete(rule.id)}
        variant="quiet"
      />
    </GroupedList>
  );
});

const styles = StyleSheet.create({
  stack: {
    gap: 12
  }
});
