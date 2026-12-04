import React, { type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { Toggle } from '@/design-system/components/forms/SelectionControls';
import { minTouchTarget } from '@/design-system/tokens';
import { fontFamilyForLocale } from '@/design-system/typography';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

/*
 * Rows for the notification settings screens. They keep a row layout on large
 * font sizes (the shared NavigationRow switches to a column there), carry an
 * optional status pill next to the label and show a save failure under the
 * row that failed instead of at the bottom of the screen.
 */

export type PillTone = 'success' | 'warning' | 'danger' | 'neutral';

function useRowDirection() {
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const isRtl = direction === 'rtl';
  return {
    isRtl,
    locale,
    row: { flexDirection: isRtl ? 'row-reverse' : 'row' } as ViewStyle,
    // The app's RTL layout swaps explicit left/right, so text is pinned to
    // physical LTR and aligned by hand.
    text: {
      direction: 'ltr' as const,
      textAlign: isRtl ? ('right' as const) : ('left' as const),
      writingDirection: direction
    }
  };
}

export function SoftPill({
  label,
  tone,
  size = 'regular'
}: {
  label: string;
  tone: PillTone;
  size?: 'regular' | 'small';
}) {
  const theme = useTheme();
  const { locale } = useRowDirection();
  const colors = theme.colors.iconBadges[tone];
  return (
    <View
      style={[
        styles.pill,
        size === 'small' ? styles.pillSmall : null,
        { backgroundColor: colors.background }
      ]}
    >
      <StyledText
        variant="caption"
        accessible={false}
        style={[
          size === 'small' ? styles.pillTextSmall : styles.pillText,
          { color: colors.foreground, fontFamily: fontFamilyForLocale(locale, 600) }
        ]}
      >
        {label}
      </StyledText>
    </View>
  );
}

export function SectionHeading({
  title,
  helper
}: {
  title: string;
  helper?: string | null;
}) {
  const theme = useTheme();
  const { locale, text } = useRowDirection();
  return (
    <View style={styles.sectionHead}>
      <StyledText
        accessibilityRole="header"
        style={[
          styles.sectionTitle,
          text,
          {
            color: theme.colors.content.primary,
            fontFamily: fontFamilyForLocale(locale, 700)
          }
        ]}
      >
        {title}
      </StyledText>
      {helper ? (
        <StyledText
          variant="caption"
          style={[styles.helper, text, { color: theme.colors.content.secondary }]}
        >
          {helper}
        </StyledText>
      ) : null}
    </View>
  );
}

export function PreferenceGroup({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View
      style={[
        styles.group,
        {
          backgroundColor: theme.colors.surfaces.card,
          borderColor: theme.colors.borders.default
        }
      ]}
    >
      {rows.map((row, index) => (
        <View
          key={index}
          style={
            index > 0
              ? [styles.divided, { borderTopColor: theme.colors.borders.default }]
              : null
          }
        >
          {row}
        </View>
      ))}
    </View>
  );
}

function RowText({
  label,
  description,
  badge
}: {
  label: string;
  description?: string | null;
  badge?: string | null;
}) {
  const theme = useTheme();
  const { locale, row, text } = useRowDirection();
  return (
    <View style={styles.rowText}>
      <View style={[styles.labelLine, styles.physicalLtr, row]}>
        <StyledText
          accessible={false}
          style={[
            styles.label,
            text,
            {
              color: theme.colors.content.primary,
              fontFamily: fontFamilyForLocale(locale, 600)
            }
          ]}
        >
          {label}
        </StyledText>
        {badge ? <SoftPill label={badge} tone="warning" size="small" /> : null}
      </View>
      {description ? (
        <StyledText
          accessible={false}
          variant="caption"
          style={[styles.description, text, { color: theme.colors.content.secondary }]}
        >
          {description}
        </StyledText>
      ) : null}
    </View>
  );
}

export function PreferenceSwitchRow({
  label,
  description,
  badge,
  value,
  disabled = false,
  failed = false,
  onValueChange,
  onRetry
}: {
  label: string;
  description?: string | null;
  badge?: string | null;
  value: boolean;
  disabled?: boolean;
  failed?: boolean;
  onValueChange: (value: boolean) => void;
  onRetry?: () => void;
}) {
  const { row } = useRowDirection();
  return (
    <View>
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={[label, badge, description].filter(Boolean).join(', ')}
        accessibilityState={{ checked: value, disabled }}
        disabled={disabled}
        onPress={() => onValueChange(!value)}
        style={({ pressed }) => [
          styles.row,
          styles.physicalLtr,
          row,
          disabled && styles.disabled,
          pressed && { opacity: 0.85 }
        ]}
      >
        <RowText label={label} description={description} badge={badge} />
        <View pointerEvents="none" accessible={false} style={styles.physicalLtr}>
          <Toggle value={value} disabled={disabled} />
        </View>
      </Pressable>
      {failed ? <RowSaveError onRetry={onRetry} /> : null}
    </View>
  );
}

export function PreferenceLinkRow({
  label,
  description,
  onPress
}: {
  label: string;
  description?: string | null;
  onPress: () => void;
}) {
  const theme = useTheme();
  const { isRtl, row } = useRowDirection();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[label, description].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        styles.physicalLtr,
        row,
        pressed && { opacity: 0.7 }
      ]}
    >
      <RowText label={label} description={description} />
      <StyledText
        accessible={false}
        style={[styles.chevron, { color: theme.colors.content.muted }]}
      >
        {isRtl ? '‹' : '›'}
      </StyledText>
    </Pressable>
  );
}

function RowSaveError({ onRetry }: { onRetry?: () => void }) {
  const theme = useTheme();
  const { locale, row, text } = useRowDirection();
  return (
    <View style={[styles.errorLine, styles.physicalLtr, row]}>
      <StyledText
        accessibilityRole="alert"
        variant="caption"
        style={[styles.errorText, text, { color: theme.colors.status.danger }]}
      >
        {translateDynamic('notifications.preferences.rowSaveError')}
      </StyledText>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={translateDynamic('notifications.preferences.switchRetry')}
          onPress={onRetry}
          hitSlop={12}
          style={({ pressed }) => [pressed && { opacity: 0.7 }]}
        >
          <StyledText
            accessible={false}
            variant="caption"
            style={[
              styles.errorText,
              {
                color: theme.colors.content.link,
                fontFamily: fontFamilyForLocale(locale, 600)
              }
            ]}
          >
            {translateDynamic('notifications.preferences.switchRetry')}
          </StyledText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  physicalLtr: { direction: 'ltr' },
  pill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    alignSelf: 'center'
  },
  pillSmall: { paddingHorizontal: 8, paddingVertical: 1 },
  pillText: { fontSize: 12, lineHeight: 18 },
  pillTextSmall: { fontSize: 11, lineHeight: 17 },
  sectionHead: { marginTop: 6, marginHorizontal: 4, marginBottom: -4, gap: 2 },
  sectionTitle: { fontSize: 16, lineHeight: 24 },
  helper: { fontSize: 12.5, lineHeight: 20 },
  group: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 4
  },
  divided: { borderTopWidth: StyleSheet.hairlineWidth * 2 },
  row: {
    alignItems: 'center',
    gap: 12,
    minHeight: Math.max(52, minTouchTarget),
    paddingVertical: 6
  },
  disabled: { opacity: 0.45 },
  rowText: { flex: 1, gap: 2 },
  labelLine: { alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  label: { fontSize: 15, lineHeight: 22, flexShrink: 1 },
  description: { fontSize: 12.5, lineHeight: 19 },
  chevron: { fontSize: 18, lineHeight: 22 },
  errorLine: { alignItems: 'center', gap: 12, paddingBottom: 10, flexWrap: 'wrap' },
  errorText: { fontSize: 12.5, lineHeight: 19, flexShrink: 1 }
});
