import React, { type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaView } from 'react-native-safe-area-context';

import { AppIcon } from '@/design-system/icons';
import { ActionButton } from '@/design-system/components/ActionButton';
import { translate } from '@/localization/i18n';
import { minTouchTarget, spacing } from '@/design-system/tokens';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

export function RouteModalContainer({
  title,
  closeLabel,
  onDismiss,
  fullScreen = false,
  compact = false,
  backLabel,
  recovery,
  children
}: {
  title: string;
  closeLabel: string;
  onDismiss: () => void;
  fullScreen?: boolean;
  compact?: boolean;
  backLabel?: string;
  recovery?: { label: string; onPress: () => void };
  children: ReactNode;
}) {
  const theme = useTheme();
  const insets = React.useContext(SafeAreaInsetsContext);
  // Android full-screen routes are already inside the foundation safe area.
  const insideSafeArea = fullScreen && Platform.OS === 'android';
  const direction = usePreferenceStore((state) => state.direction);

  return (
    <SafeAreaView
      edges={insideSafeArea ? [] : undefined}
      accessibilityLabel={title}
      style={[styles.safeArea, { backgroundColor: theme.colors.surfaces.page }]}
    >
      <KeyboardAvoidingView
        behavior="padding"
        keyboardVerticalOffset={fullScreen ? (insets?.top ?? 0) : 0}
        style={[styles.flex, compact && styles.centered]}
      >
        <View
          testID="route-modal-container"
          style={[
            styles.container,
            compact && styles.compact,
            fullScreen && styles.fullScreen,
            insideSafeArea && styles.tightEdges,
            {
              backgroundColor: compact ? theme.colors.surfaces.card : theme.colors.surfaces.overlay,
              borderColor: theme.colors.borders.subtle
            }
          ]}
        >
          <View
            testID="route-modal-header"
            style={[
              styles.header,
              compact && [styles.compactHeader, { borderBottomColor: theme.colors.borders.default }],
              {
                direction: 'ltr',
                flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
              }
            ]}
          >
            <Pressable
              accessibilityLabel={closeLabel}
              accessibilityRole="button"
              onPress={onDismiss}
              style={[styles.close, compact && { borderRadius: minTouchTarget / 2, backgroundColor: theme.colors.surfaceMuted }]}
            >
              <Text style={[styles.closeText, { color: theme.colors.content.link }]}>×</Text>
            </Pressable>
            <Text
              style={[styles.title, { color: theme.colors.content.primary }]}
            >
              {title}
            </Text>
            <View style={styles.close} />
          </View>
          {compact ? (
            <ScrollView style={styles.body} contentContainerStyle={styles.compactBody}>
              {children}
              <View style={{ gap: spacing.md }}>
                {recovery ? (
                  <ActionButton emphasized size="large" {...recovery} />
                ) : null}
                <ActionButton
                  emphasized={!recovery}
                  variant={recovery ? 'secondary' : 'primary'}
                  style={recovery ? { borderColor: theme.colors.primary } : undefined}
                  icon={<AppIcon name="back" direction={direction} decorative color={recovery ? theme.colors.primary : theme.colors.textInverse} />}
                  label={backLabel ?? translate('common.back')}
                  size="large"
                  onPress={onDismiss}
                />
              </View>
            </ScrollView>
          ) : children}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1
  },
  flex: {
    flex: 1
  },
  centered: { justifyContent: 'center' },
  compact: {
    flex: 0,
    flexShrink: 1,
    maxWidth: 480,
    alignSelf: 'center',
    width: '90%',
    paddingHorizontal: spacing.xl,
    marginHorizontal: 0
  },
  body: { flexGrow: 0, flexShrink: 1 },
  compactHeader: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: spacing.md,
    marginBottom: spacing.xl
  },
  compactBody: { gap: spacing.xl, paddingBottom: spacing.sm },
  container: {
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    margin: spacing.lg,
    padding: spacing.lg
  },
  fullScreen: {
    borderRadius: 0,
    borderWidth: 0,
    margin: 0
  },
  tightEdges: { paddingVertical: spacing.sm },
  header: {
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 26,
    textAlign: 'center'
  },
  close: {
    alignItems: 'center',
    height: minTouchTarget,
    justifyContent: 'center',
    width: minTouchTarget
  },
  closeText: {
    fontSize: 24,
    lineHeight: 28
  }
});
