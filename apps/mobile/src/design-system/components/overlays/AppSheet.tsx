import React, { useMemo, useRef, type ReactNode } from 'react';
import {
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
  View
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { useTheme } from '@/state/theme-context';
import { StyledText } from '@/components/StyledText';
import { translate } from '@/localization/i18n';
import { radius, spacing } from '@/design-system/tokens';
import { usePreferenceStore } from '@/state/preferences';
import { colorTokens } from '@/design-system/tokens';

export function AppSheet({
  inline = false,
  title,
  titleStyle,
  bottomPadding,
  visible,
  onDismiss,
  animationType = 'slide',
  appearance = 'default',
  testIDPrefix,
  children
}: {
  inline?: boolean;
  title: string;
  titleStyle?: StyleProp<TextStyle>;
  bottomPadding?: number;
  visible: boolean;
  onDismiss: () => void;
  animationType?: 'none' | 'slide' | 'fade';
  appearance?: 'default' | 'menu' | 'picker';
  testIDPrefix?: string;
  children: ReactNode;
}) {
  const theme = useTheme();
  const insets = React.useContext(SafeAreaInsetsContext);
  const direction = usePreferenceStore((state) => state.direction);
  const reducedMotion = usePreferenceStore((state) => state.reducedMotion);
  const translateY = useRef(new Animated.Value(0)).current;
  const menu = appearance === 'menu';
  const picker = appearance === 'picker';
  const androidPicker = picker && Platform.OS === 'android';
  const [keyboardOpen, setKeyboardOpen] = React.useState(false);
  React.useEffect(() => {
    if (!androidPicker || !visible) return;
    setKeyboardOpen(Keyboard.isVisible());
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [androidPicker, visible]);
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) => gesture.dy > 6,
        onPanResponderMove: (_event, gesture) =>
          translateY.setValue(Math.max(0, gesture.dy)),
        onPanResponderRelease: (_event, gesture) => {
          if (shouldDismissMenuSheet(gesture.dy, gesture.vy)) {
            translateY.setValue(0);
            onDismiss();
            return;
          }
          if (reducedMotion) {
            translateY.setValue(0);
          } else {
            Animated.spring(translateY, {
              toValue: 0,
              useNativeDriver: true
            }).start();
          }
        }
      }),
    [onDismiss, reducedMotion, translateY]
  );

  const panel = (
    <KeyboardAvoidingView
      accessibilityLabel={title}
      accessibilityViewIsModal
      // Some Android keyboards report a nonzero frame even after dismissal.
      enabled={!androidPicker || keyboardOpen}
      behavior="padding"
      style={styles.wrap}
    >
      <Pressable
        testID={testIDPrefix ? `${testIDPrefix}-backdrop` : 'app-sheet-backdrop'}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onPress={onDismiss}
        style={[
          StyleSheet.absoluteFillObject,
          menu || picker
            ? { backgroundColor: theme.colors.horizon.scrim }
            : { backgroundColor: theme.colors.content.primary, opacity: 0.32 }
        ]}
      />
      <Animated.View
        testID={testIDPrefix ? `${testIDPrefix}-sheet` : menu ? 'app-sheet-menu' : undefined}
        accessibilityViewIsModal={picker || undefined}
        style={[
          styles.sheet,
          menu && styles.menuSheet,
          picker && styles.pickerSheet,
          {
            backgroundColor: menu ? theme.colors.horizon.sheet : theme.colors.surface,
            borderColor: menu ? theme.colors.horizon.sheetBorder : theme.colors.border,
            direction,
            paddingBottom: bottomPadding ?? Math.max(spacing.xl, (insets?.bottom ?? 0) + spacing.md)
          },
          menu && { transform: [{ translateY }] }
        ]}
      >
        {menu ? (
          <View testID="app-sheet-handle" style={styles.handleArea} {...panResponder.panHandlers}>
            <View style={[styles.handle, { backgroundColor: theme.colors.borders.default }]} />
          </View>
        ) : null}
        {!menu ? (
          <View style={styles.sheetHandleArea}>
            <View style={[styles.handle, { backgroundColor: theme.colors.borders?.subtle ?? colorTokens.raw["E0E6E2"] }]} />
          </View>
        ) : null}
        <View style={[styles.header, menu && styles.menuHeader]}>
          <StyledText
            accessible={false}
            variant="title"
            style={[
              styles.title,
              menu && styles.menuTitle,
              {
                color: menu ? theme.colors.horizon.ink : theme.colors.textPrimary,
                // Pinned to physical LTR: the RTL layout swaps an explicit 'right'.
                direction: 'ltr',
                textAlign: direction === 'rtl' ? 'right' : 'left',
                writingDirection: direction
              },
              titleStyle
            ]}
          >
            {title}
          </StyledText>
          {!menu ? (
            <Pressable
              accessibilityLabel={translate('appShell.navigation.close')}
              accessibilityRole="button"
              onPress={onDismiss}
              style={[
                styles.closeButton,
                direction === 'rtl' ? styles.closeButtonRtl : styles.closeButtonLtr,
                { backgroundColor: theme.colors.surfaces?.page ?? colorTokens.raw["F4F6F5"] }
              ]}
            >
              <Text style={[styles.closeIconText, { color: theme.colors.textPrimary }]}>✕</Text>
            </Pressable>
          ) : null}
        </View>
        {children}
      </Animated.View>
    </KeyboardAvoidingView>
  );
  if (inline) return visible ? panel : null;

  return (
    <Modal
      animationType={reducedMotion ? 'none' : animationType}
      hardwareAccelerated={Platform.OS === 'android'}
      onRequestClose={onDismiss}
      transparent
      visible={visible}
      testID="app-sheet-modal"
    >
      {panel}
    </Modal>
  );
}

export function shouldDismissMenuSheet(distance: number, velocity: number): boolean {
  return distance > 72 || velocity > 0.8;
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    justifyContent: 'flex-end'
  },
  sheet: {
    borderTopLeftRadius: radius.overlay,
    borderTopRightRadius: radius.overlay,
    borderWidth: 1,
    maxHeight: '85%',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xl
  },
  pickerSheet: {
    height: '85%'
  },
  menuSheet: {
    borderTopLeftRadius: radius.bottomSheet,
    borderTopRightRadius: radius.bottomSheet,
    paddingHorizontal: spacing.lg,
    paddingTop: 0
  },
  sheetHandleArea: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xs
  },
  handleArea: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 28
  },
  handle: { borderRadius: radius.pill, height: 4, width: 36 },
  header: {
    alignItems: 'stretch',
    justifyContent: 'center',
    minHeight: 48,
    position: 'relative',
    marginBottom: spacing.sm
  },
  title: {
    fontWeight: '700',
    fontSize: 17,
    paddingHorizontal: 48
  },
  menuHeader: { alignItems: 'stretch', justifyContent: 'flex-start', minHeight: 52 },
  menuTitle: { alignSelf: 'stretch', flex: 1, fontSize: 20, lineHeight: 28, paddingHorizontal: 0 },
  closeButton: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
    top: 0,
    width: 48,
    height: 48,
    borderRadius: 24
  },
  closeButtonLtr: {
    right: 0
  },
  closeButtonRtl: {
    left: 0
  },
  closeIconText: {
    fontSize: 14,
    fontWeight: '700'
  }
});
