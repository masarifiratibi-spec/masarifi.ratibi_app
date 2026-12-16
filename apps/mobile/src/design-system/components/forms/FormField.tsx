import React from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View
} from 'react-native';

import { useTheme } from '@/state/theme-context';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { fontFamilyForLocale } from '@/design-system/typography';
import { radius } from '@/design-system/tokens';

type FormFieldVariant = 'text' | 'phone' | 'otp' | 'search' | 'amount';

export interface FormFieldProps extends TextInputProps {
  inputRef?: React.Ref<TextInput>;
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  variant?: FormFieldVariant;
  helperText?: string;
  errorText?: string;
  labelPlacement?: 'above' | 'accessibility-only';
  /** Short unit shown inside the field, such as a currency code. Opt-in. */
  suffix?: string;
}

export function FormField({
  inputRef,
  onFocus,
  onBlur,
  label,
  variant = 'text',
  helperText,
  errorText,
  labelPlacement = 'above',
  keyboardType: requestedKeyboardType,
  style,
  suffix,
  ...props
}: FormFieldProps) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const [focused, setFocused] = React.useState(false);
  const fieldColors = {
    backgroundColor: props.editable === false ? theme.colors.surfaceMuted : theme.colors.surfaces.card,
    borderColor: errorText
      ? theme.colors.borders.error
      : focused ? theme.colors.primary : theme.colors.borders.default
  };
  const localizedLabel = translateDynamic(label);
  const localizedHelper = helperText ? translateDynamic(helperText) : undefined;
  const localizedError = errorText ? translateDynamic(errorText) : undefined;
  const keyboardType =
    requestedKeyboardType ??
    (variant === 'amount'
      ? 'decimal-pad'
      : variant === 'phone' || variant === 'otp'
        ? 'number-pad'
        : variant === 'search'
          ? 'web-search'
          : 'default');
  const physicalLtr =
    variant === 'amount' ||
    variant === 'phone' ||
    variant === 'otp' ||
    keyboardType === 'decimal-pad' ||
    keyboardType === 'number-pad' ||
    keyboardType === 'numeric' ||
    keyboardType === 'phone-pad';
  const directionalText = {
    textAlign: 'auto' as const,
    writingDirection: direction
  };

  const input = (
    <TextInput
      ref={inputRef}
      accessibilityLabel={localizedLabel}
      keyboardType={keyboardType}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      accessibilityHint={localizedError ?? localizedHelper}
      selectionColor={theme.colors.primary}
      placeholderTextColor={theme.colors.textSecondary}
      style={[
        styles.input,
        {
          ...fieldColors,
          fontFamily: fontFamilyForLocale(locale, 400),
          color: theme.colors.textPrimary,
          textAlign: direction === 'rtl' ? 'right' : 'left',
          writingDirection: physicalLtr ? 'ltr' : direction
        },
        suffix ? styles.inputInFrame : null,
        style
      ]}
      {...props}
    />
  );

  return (
    <View style={styles.stack}>
      {labelPlacement === 'above' ? (
        <Text
          style={[
            styles.label,
            directionalText,
            { color: theme.colors.textPrimary }
          ]}
        >
          {localizedLabel}
        </Text>
      ) : null}
      {suffix ? (
        <View
          style={[
            styles.frame,
            fieldColors
          ]}
        >
          {input}
          <Text style={[styles.suffix, { color: theme.colors.textSecondary }]}>
            {suffix}
          </Text>
        </View>
      ) : (
        input
      )}
      {localizedHelper ? (
        <Text style={[directionalText, { color: theme.colors.textSecondary }]}>
          {localizedHelper}
        </Text>
      ) : null}
      {localizedError ? (
        <Text
          accessibilityRole="alert"
          style={[
            directionalText,
            { color: theme.colors.status.danger },
            variant === 'phone' && styles.phoneError
          ]}
        >
          {localizedError}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  phoneError: {
    fontSize: 16,
    lineHeight: 25,
    fontWeight: '600'
  },
  stack: {
    gap: 8
  },
  label: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600'
  },
  frame: {
    alignItems: 'center',
    borderRadius: radius.control,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 12
  },
  inputInFrame: {
    borderWidth: 0,
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 2,
    backgroundColor: 'transparent'
  },
  suffix: { flexShrink: 0, fontWeight: '600', writingDirection: 'ltr' },
  input: {
    borderRadius: radius.control,
    borderWidth: 1,
    minHeight: 52,
    fontSize: 15,
    paddingVertical: 10,
    paddingHorizontal: 14
  }
});
