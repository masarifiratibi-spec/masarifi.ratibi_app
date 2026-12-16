import React from 'react';
import {
  Pressable,
  ActivityIndicator,
  StyleSheet,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle
} from 'react-native';

import { useTheme } from '@/state/theme-context';
import { StyledText } from '@/components/StyledText';
import { colorTokens, minTouchTarget, radius } from '@/design-system/tokens';
import { translateDynamic } from '@/localization/i18n';

export type ActionButtonVariant =
  'primary' | 'secondary' | 'tertiary' | 'quiet' | 'destructive' | 'premium';

export interface ActionButtonProps extends Omit<
  PressableProps,
  'children' | 'style'
> {
  label: string;
  variant?: ActionButtonVariant;
  size?: 'regular' | 'large';
  loading?: boolean;
  emphasized?: boolean;
  style?: StyleProp<ViewStyle>;
  labelStyle?: StyleProp<TextStyle>;
  icon?: React.ReactNode;
}

export function ActionButton({
  label,
  variant = 'primary',
  size = 'regular',
  loading = false,
  emphasized = false,
  disabled,
  style,
  labelStyle,
  icon,
  ...props
}: ActionButtonProps) {
  const theme = useTheme();
  const isDisabled = disabled || loading;
  const colors = variantColors(theme.colors, variant);
  const fill = emphasized && !isDisabled && variant === 'primary' && theme.mode === 'dark'
    ? colorTokens.dark.primaryEmphasis
    : undefined;
  const localizedLabel = translateDynamic(label);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={localizedLabel}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.button,
        {
          minHeight: size === 'large' ? 56 : minTouchTarget,
          minWidth: minTouchTarget,
          backgroundColor: fill ?? colors.background,
          borderColor: fill ?? colors.border
        },
        pressed && !isDisabled && { backgroundColor: colors.pressed },
        isDisabled && styles.disabled,
        style
      ]}
      {...props}
    >
      {loading ? (
        <ActivityIndicator accessible={false} color={colors.text} />
      ) : (
        icon
      )}
      <StyledText
        accessible={false}
        variant="subtitle"
        style={[styles.label, size === 'large' && styles.largeLabel, { color: colors.text }, labelStyle]}
      >
        {localizedLabel}
      </StyledText>
    </Pressable>
  );
}

function variantColors(
  colors: ReturnType<typeof useTheme>['colors'],
  variant: ActionButtonVariant
) {
  if (variant === 'destructive') {
    return {
      background: colors.status.danger,
      border: colors.status.danger,
      pressed: colors.status.danger,
      text: colors.textInverse
    };
  }
  if (variant === 'premium') {
    return {
      background: colors.accent,
      border: colors.accent,
      pressed: colors.accent,
      text: colors.textInverse
    };
  }
  if (variant === 'quiet') {
    return {
      background: 'transparent',
      border: 'transparent',
      pressed: colors.surfaceMuted,
      text: colors.primary
    };
  }
  if (variant === 'secondary' || variant === 'tertiary') {
    return {
      background: colors.surfaceMuted,
      border: colors.border,
      pressed: colors.surface,
      text: colors.primary
    };
  }
  return {
    background: colors.primary,
    border: colors.primary,
    pressed: colors.primaryPressed,
    text: colors.textInverse
  };
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    borderRadius: radius.control,
    borderWidth: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10
  },
  label: {
    fontSize: 15,
    fontWeight: '600'
  },
  largeLabel: { flexShrink: 1, textAlign: 'center', lineHeight: 22 },
  disabled: {
    opacity: 0.56
  }
});
