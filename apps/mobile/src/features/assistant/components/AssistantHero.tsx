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
import { type ThemeColors, spacing } from '@/design-system/tokens';
import { SparkleIcon } from './AssistantIcons';

/** T42: the first word of the saved or Google name; never an email. */
export function greetingFirstName(name: string): string | null {
  const first = name.trim().split(/\s+/)[0] ?? '';
  if (!first || first.includes('@') || first.length > 24) return null;
  return first;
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

export function AssistantHero() {
  const { colors } = useTheme();
  const name = useGreetingName();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <View testID="assistant-hero" style={styles.heroContainer}>
      <View style={styles.avatarCircle}>
        <AssistantBotAvatar size={104} testID="assistant-hero-avatar" />
        <View style={[styles.sparkleDot, styles.sparkleTop]}>
          <SparkleIcon size={16} color={colors.content.link} />
        </View>
        <View style={[styles.sparkleDot, styles.sparkleRight]}>
          <SparkleIcon size={12} color={colors.content.link} />
        </View>
      </View>

      {/* Typography matching reference */}
      <View style={styles.textSection}>
        <StyledText variant="headline" style={styles.heroTitle}>
          {name
            ? translateDynamic('assistant.hero.headingNamed', { name })
            : translate('assistant.hero.heading')}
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
      gap: spacing.lg,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.lg
    },
    avatarCircle: {
      alignItems: 'center',
      height: 124,
      justifyContent: 'center',
      position: 'relative',
      width: 136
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
