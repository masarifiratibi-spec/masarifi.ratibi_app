import React from 'react';
import { PixelRatio, Pressable, View, StyleSheet } from 'react-native';
import { DesignIcon } from '@/design-system/icons';
import { AssistantBotAvatar } from './AssistantBotAvatar';
import { layoutDirectionStyle } from '@/design-system/direction';
import { StyledText } from '@/components/StyledText';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { radius, spacing } from '@/design-system/tokens';
import { useTheme } from '@/state/theme-context';
import type { ThemeColors } from '@/design-system/tokens';
import type { AssistantAvailability } from '../AssistantFunctionalStatus';
import { AssistantConsentButton } from '../AssistantQuestionDisclosure';

export function AssistantHeaderBanner({ availability, onBack }: {
  availability?: AssistantAvailability | null;
  onBack?: () => void;
} = {}) {
  const { colors } = useTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const direction = usePreferenceStore((state) => state.direction);
  const largeText = PixelRatio.getFontScale() >= 1.5;

  return (
    <View
      testID="assistant-header-banner"
      style={[
        styles.banner,
        {
          alignItems: largeText ? 'stretch' : 'center',
          flexDirection: largeText
            ? 'column'
            : direction === 'rtl'
              ? 'row-reverse'
              : 'row'
        }
      ]}
    >
      <View style={{ alignItems: 'center', flexDirection: direction === 'rtl' ? 'row-reverse' : 'row' }}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translate('appShell.navigation.back')}
            onPress={onBack}
            style={({ pressed }) => [styles.back, pressed && { backgroundColor: colors.surfaces.inset }]}
          >
            <DesignIcon name="back" direction={direction} decorative color={colors.content.link} />
          </Pressable>
        ) : null}
        <AssistantBotAvatar
          size={onBack ? 36 : 44}
          showStatusDot={availability === undefined ? true : availability?.capabilities?.provider === 'available'}
          testID="assistant-banner-avatar"
        />
      </View>

      {/* Title & Subtitle */}
      <View
        style={[
          !largeText && styles.textGroup,
          {
            gap: 2,
            alignItems: direction === 'rtl' ? 'flex-end' : 'flex-start'
          }
        ]}
      >
        <StyledText variant="subtitle" style={styles.title}>
          {translate('assistant.chat.banner.title')}
        </StyledText>
        <StyledText
          variant="caption"
          style={[styles.subtitle, { textAlign: direction === 'rtl' ? 'right' : 'left' }]}
          numberOfLines={largeText ? undefined : 2}
        >
          {translate('assistant.chat.banner.subtitle')}
        </StyledText>
      </View>
      <AssistantConsentButton />
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  banner: {
    alignItems: 'center',
    backgroundColor: colors.surfaces.card,
    borderBottomColor: colors.borders.subtle,
    borderBottomWidth: StyleSheet.hairlineWidth,
    ...layoutDirectionStyle('ltr'),
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  textGroup: { flex: 1 },
  back: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill
  },
  title: {
    color: colors.content.primary,
    fontSize: 16,
    fontWeight: '700'
  },
  subtitle: {
    color: colors.content.secondary,
    fontSize: 13,
    lineHeight: 20
  }
});
