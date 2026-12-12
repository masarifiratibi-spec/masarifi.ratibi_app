import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  iosTextLayoutStyle,
  layoutDirectionStyle
} from '@/design-system/direction';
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
          expanded !== undefined && [
            styles.dropdownTrigger,
            layoutDirectionStyle(direction)
          ],
          {
            backgroundColor: theme.colors.surfaces.card,
            borderColor: theme.colors.borders.subtle
          }
        ]}
      >
        <Text
          style={[
            expanded !== undefined && styles.dropdownValue,
            {
              color: value
                ? theme.colors.textPrimary
                : theme.colors.textSecondary,
              // The RTL layout swaps explicit left/right, so the value is
              // pinned to physical LTR and aligned by hand.
              direction: 'ltr',
              textAlign: direction === 'rtl' ? 'right' : 'left',
              writingDirection: direction,
              ...iosTextLayoutStyle(direction)
            }
          ]}
        >
          {display}
        </Text>
        {expanded !== undefined ? (
          <DesignIcon name="chevronDown" decorative size="sm" />
        ) : null}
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
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: minTouchTarget,
    paddingHorizontal: 12
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm
  },
  dropdownValue: { flex: 1 }
});
