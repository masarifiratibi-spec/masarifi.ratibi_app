import React from 'react';
import { useTheme } from '@/state/theme-context';
import { View, StyleSheet } from 'react-native';
import { AssistantBotAvatar } from './AssistantBotAvatar';
import { StyledText } from '@/components/StyledText';
import { translate, translateDynamic } from '@/localization/i18n';
import { useSettingsProfile } from '@/features/settings/settings-queries';
import { resolvePublicDisplayName } from '@/services/live/clerk-name';
import { getLiveClerkDisplayName } from '@/services/live/clerk-provider';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { type ThemeColors, spacing } from '@/design-system/tokens';
import { SparkleIcon } from './AssistantIcons';

/** T42: the first word of the saved or Google name; never an email. */
export function greetingFirstName(name: string): string | null {
  const first = name.trim().split(/\s+/)[0] ?? '';
  if (!first || first.includes('@') || first.length > 24) return null;
  return first;
}

/** T42: morning from 04:00 to 11:59 in the user's time zone, evening otherwise. */
export function greetingPeriod(
  now: number,
  timeZone: string
): 'morning' | 'evening' {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone
    }).format(new Date(now))
  );
  return hour >= 4 && hour < 12 ? 'morning' : 'evening';
}

function useGreetingName(): string | null {
  const session = useAppShellStore((state) => state.session);
  const ownerId = session?.status === 'authenticated' ? session.userId : null;
  const profile = useSettingsProfile(Boolean(ownerId));
  if (!ownerId) return null;
  return greetingFirstName(
    resolvePublicDisplayName(
      profile.data?.name,
      getLiveClerkDisplayName(ownerId),
      ''
    )
  );
}

export function AssistantHero({ now }: { now?: number } = {}) {
  const { colors } = useTheme();
  usePreferenceStore((state) => state.locale);
  const name = useGreetingName();
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const period = greetingPeriod(now ?? Date.now(), timeZone);
  const greeting = name
    ? translateDynamic(`assistant.hero.${period}Named`, { name })
    : translate(
        period === 'morning'
          ? 'assistant.hero.morning'
          : 'assistant.hero.evening'
      );
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <View testID="assistant-hero" style={styles.heroContainer}>
      <View style={styles.avatarCircle}>
        <AssistantBotAvatar size={84} testID="assistant-hero-avatar" />
        <View style={[styles.sparkleDot, styles.sparkleTop]}>
          <SparkleIcon size={16} color={colors.content.link} />
        </View>
        <View style={[styles.sparkleDot, styles.sparkleRight]}>
          <SparkleIcon size={12} color={colors.content.link} />
        </View>
      </View>

      {/* Typography matching reference */}
      <View style={styles.textSection}>
        <StyledText
          variant="body"
          testID="assistant-hero-greeting"
          style={styles.heroGreeting}
        >
          {greeting}
        </StyledText>
        <StyledText variant="headline" style={styles.heroTitle}>
          {translate('assistant.hero.heading')}
        </StyledText>
        <StyledText variant="body" style={styles.heroSubtitle}>
          {translate('assistant.hero.subtitle')}
        </StyledText>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    heroContainer: {
      alignItems: 'center',
      backgroundColor: 'transparent',
      gap: spacing.sm,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm
    },
    avatarCircle: {
      alignItems: 'center',
      height: 94,
      justifyContent: 'center',
      position: 'relative',
      width: 116
    },
    sparkleDot: {
      opacity: 0.35,
      position: 'absolute'
    },
    sparkleTop: {
      left: 0,
      top: 18
    },
    sparkleRight: {
      bottom: 14,
      right: 2
    },
    textSection: {
      alignItems: 'center',
      gap: spacing.xs,
      maxWidth: 360
    },
    heroGreeting: {
      color: colors.content.secondary,
      fontSize: 16,
      textAlign: 'center'
    },
    heroTitle: {
      color: colors.content.link,
      fontSize: 26,
      lineHeight: 38,
      textAlign: 'center'
    },
    heroSubtitle: {
      color: colors.content.secondary,
      fontSize: 14,
      lineHeight: 22,
      textAlign: 'center'
    }
  });
