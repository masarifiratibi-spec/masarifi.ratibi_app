import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { layoutDirectionStyle } from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import { radius, spacing } from '@/design-system/tokens';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

export function CardEducationCard() {
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const { colors } = useTheme();
  const isRtl = direction === 'rtl';

  const t = (key: string) => translateDynamic(key, {}, locale);

  return (
    <View
      style={[
        styles.card,
        styles.physicalLtr,
        {
          backgroundColor: colors.surfaceMuted,
          borderColor: colors.borders.default,
          flexDirection: isRtl ? 'row-reverse' : 'row'
        }
      ]}
    >
      <View style={[styles.iconContainer, { backgroundColor: colors.iconBadges.primary.background }]}>
        <DesignIcon
          name="notifications"
          label={t('common.tip')}
          color={colors.iconBadges.primary.foreground}
          size="sm"
          decorative
        />
      </View>

      <View
        style={[
          styles.textContainer,
          { alignItems: isRtl ? 'flex-end' : 'flex-start' }
        ]}
      >
        <Text
          style={[
            styles.title,
            {
              color: colors.content.primary,
              textAlign: isRtl ? 'right' : 'left',
              writingDirection: direction
            }
          ]}
        >
          {t('coreFinance.accounts.setup.educationTitle')}
        </Text>
        <Text
          style={[
            styles.body,
            {
              color: colors.content.secondary,
              textAlign: isRtl ? 'right' : 'left',
              writingDirection: direction
            }
          ]}
        >
          {t('coreFinance.accounts.setup.educationBody')}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  physicalLtr: {
    ...layoutDirectionStyle('ltr'),
    display: 'flex',
    writingDirection: 'ltr'
  },
  card: {
    borderRadius: radius.card,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.md,
    alignItems: 'flex-start'
  },
  iconContainer: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1
  },
  textContainer: {
    flex: 1,
    gap: spacing.xs
  },
  title: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '700'
  },
  body: {
    fontSize: 15,
    lineHeight: 24
  }
});
