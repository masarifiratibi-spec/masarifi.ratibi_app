import type { RuleSnapshot } from '@masarifi/transaction-parser';

type Rule = RuleSnapshot['rules'][number];

// Rules that name a sender, country or another channel never match a Shortcut text.
function appliesToShortcuts(rule: Rule) {
  return (
    !rule.providers?.length &&
    !rule.countries?.length &&
    !rule.locales?.length &&
    (!rule.channels?.length || rule.channels.includes('ios_app_intent'))
  );
}

/**
 * Compact published rules for the native classifier, or undefined when they are too
 * large. The classifier merges them with its own rules and never drops a safety rule.
 */
export function bankSmsRules(snapshot: RuleSnapshot): string | undefined {
  const rules = JSON.stringify(
    snapshot.rules
      .filter(appliesToShortcuts)
      .map(({ ruleKey, family, enabled, priority, any, all, not, effects }) => ({
        ruleKey, family, enabled, priority, any, all, not, effects
      }))
  );
  return new TextEncoder().encode(rules).length <= 32_768 ? rules : undefined;
}
