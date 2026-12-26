import React, { type ReactNode } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { DesignIcon } from '@/design-system/icons';
import { StyledText } from '@/components/StyledText';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

/** A centered dialog above a dimmed screen. The screen behind keeps its layout. */
export function FloatingDialog({
  testIDPrefix,
  icon,
  title,
  busy = false,
  closeButton = true,
  onDismiss,
  children
}: {
  testIDPrefix: string;
  icon: ReactNode;
  title: string;
  busy?: boolean;
  closeButton?: boolean;
  onDismiss: () => void;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const reducedMotion = usePreferenceStore((state) => state.reducedMotion);
  const insets = React.useContext(SafeAreaInsetsContext);
  const dismiss = () => {
    if (!busy) onDismiss();
  };
  return (
    <Modal
      testID={`${testIDPrefix}-modal`}
      visible
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={dismiss}
    >
      <View
        style={[
          styles.overlay,
          {
            paddingTop: (insets?.top ?? 0) + 24,
            paddingBottom: (insets?.bottom ?? 0) + 24
          }
        ]}
      >
        <Pressable
          testID={`${testIDPrefix}-backdrop`}
          onPress={dismiss}
          disabled={busy}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            StyleSheet.absoluteFillObject,
            { backgroundColor: colors.horizon.scrim }
          ]}
        />
        <View
          testID={`${testIDPrefix}-dialog`}
          accessibilityViewIsModal
          style={[
            styles.dialog,
            { backgroundColor: colors.surfaces.card, direction }
          ]}
        >
          {closeButton ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={translate('appShell.navigation.close')}
              disabled={busy}
              onPress={dismiss}
              style={[
                styles.close,
                direction === 'rtl' ? { left: 8 } : { right: 8 }
              ]}
            >
              <DesignIcon
                name="close"
                decorative
                color={colors.content.secondary}
                size="sm"
              />
            </Pressable>
          ) : null}
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            bounces={false}
          >
            <View
              style={[
                styles.icon,
                { backgroundColor: colors.surfaces.brandSubtle }
              ]}
            >
              {icon}
            </View>
            <StyledText
              variant="title"
              accessibilityRole="header"
              style={[styles.title, { color: colors.content.primary }]}
            >
              {title}
            </StyledText>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24
  },
  dialog: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '100%',
    borderRadius: 28,
    padding: 24,
    paddingTop: 32
  },
  close: {
    position: 'absolute',
    top: 8,
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1
  },
  scroll: { flexGrow: 0 },
  content: { alignItems: 'center', gap: 20 },
  icon: {
    width: 68,
    height: 68,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center'
  },
  title: { textAlign: 'center', fontSize: 20, lineHeight: 30 }
});
