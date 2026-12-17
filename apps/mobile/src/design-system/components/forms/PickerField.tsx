import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { iosTextLayoutStyle } from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import { minTouchTarget, radius, spacing } from '@/design-system/tokens';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

export function PickerField({
  label,
  value,
  placeholder,
  disabled = false,
  expanded,
  onPress
}: {
  label: string;
  value?: string;
  placeholder?: string;
  disabled?: boolean;
  expanded?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const display = value ?? placeholder ?? '';

  return (
    <View style={styles.stack}>
      <Text
        style={[
          styles.label,
          { color: theme.colors.textPrimary },
          iosTextLayoutStyle(direction)
        ]}
      >
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} ${display}`.trim()}
        accessibilityState={{ disabled, expanded }}
        disabled={disabled}
        onPress={onPress}
        style={[
          styles.trigger,
          {
            direction,
            backgroundColor: theme.colors.surfaces.card,
            borderColor: theme.colors.borders.strong
          }
        ]}
      >
        <Text
          style={{
            flex: 1,
            color: value
              ? theme.colors.textPrimary
              : theme.colors.textSecondary,
            // The RTL layout swaps explicit left/right, so the value is
            // pinned to physical LTR and aligned by hand.
            direction: 'ltr',
            textAlign: direction === 'rtl' ? 'right' : 'left',
            writingDirection: direction,
            ...iosTextLayoutStyle(direction)
          }}
        >
          {display}
        </Text>
        <DesignIcon name="chevronDown" decorative size="sm" color={theme.colors.textSecondary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 6
  },
  label: {
    fontWeight: '600'
  },
  trigger: {
    borderRadius: radius.control,
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    minHeight: minTouchTarget,
    paddingHorizontal: 12
  }
});
