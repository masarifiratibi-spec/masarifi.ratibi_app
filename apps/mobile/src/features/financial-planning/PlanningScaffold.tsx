import React from 'react';
import { Dimensions, Keyboard, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { minTouchTarget, spacing } from '@/design-system/tokens';
import type { CalculationReason } from '@/domain/financial-planning';
import { translate, type MessageKey } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useKeyboardAwareScroll } from '@/design-system/useKeyboardAwareScroll';
import { useTheme } from '@/state/theme-context';

export function planningReason(reason: CalculationReason): string {
  return translate(`planning.reason.${reason}` as MessageKey);
}

export function PlanningScreen({
  titleKey,
  title,
  children,
  action,
  backgroundColor,
  onBack,
  centeredTitle = false,
  hideHeader = false,
  footer
}: {
  titleKey: MessageKey;
  title?: string;
  children: React.ReactNode;
  action?: { labelKey: MessageKey; onPress: () => void };
  backgroundColor?: string;
  onBack?: () => void;
  centeredTitle?: boolean;
  hideHeader?: boolean;
  /** Actions pinned under the scrolling content. Opt-in: screens without it are unchanged. */
  footer?: React.ReactNode;
}) {
  const rtl = usePreferenceStore((state) => state.direction === 'rtl');
  // A pinned footer rises with the keyboard, so the focused field needs to
  // clear the footer too, not only the keyboard.
  const keyboard = useKeyboardAwareScroll(footer ? 128 : undefined);
  const theme = useTheme();
  const footerLift = useFooterKeyboardLift(Boolean(footer));
  const scroll = (
    <ScrollView
      ref={keyboard.scrollRef}
      {...keyboard.scrollProps}
      style={backgroundColor ? { backgroundColor } : undefined}
      contentContainerStyle={[
        styles.stack,
        keyboard.keyboardInset && !footer
          ? { paddingBottom: spacing.xxl + keyboard.keyboardInset }
          : null
      ]}
    >
      {hideHeader ? null : onBack ? (
        <View style={styles.appBar}>
          <AppBar
            variant="page"
            direction={rtl ? 'rtl' : 'ltr'}
            title={title ?? translate(titleKey)}
            onBack={onBack}
          />
        </View>
      ) : (
        <View style={styles.header}>
          <StyledText
            variant="title"
            style={[
              styles.headerTitle,
              centeredTitle ? styles.centeredTitle : rtl ? styles.rtlTitle : styles.ltrTitle
            ]}
          >
            {title ?? translate(titleKey)}
          </StyledText>
        </View>
      )}
      {children}
      {action ? (
        <ActionButton label={translate(action.labelKey)} onPress={action.onPress} />
      ) : null}
    </ScrollView>
  );
  if (!footer) return scroll;
  return (
    <View
      testID="planning-screen-frame"
      style={[
        styles.framed,
        backgroundColor ? { backgroundColor } : null,
        // Android draws edge to edge, so the window does not shrink for the
        // keyboard: lift the pinned footer above it.
        footerLift ? { paddingBottom: footerLift } : null
      ]}
    >
      {scroll}
      <View
        testID="planning-screen-footer"
        style={[
          styles.footer,
          {
            backgroundColor: theme.colors.surfaces.card,
            borderTopColor: theme.colors.borders.subtle,
            paddingBottom: spacing.md
          }
        ]}
      >
        {footer}
      </View>
    </View>
  );
}

export function PlanningState({
  state,
  onRetry
}: {
  state: 'loading' | 'empty' | 'error' | 'partial' | 'offline';
  onRetry?: () => void;
}) {
  const key =
    state === 'loading'
      ? 'planning.state.loading'
      : state === 'empty'
        ? 'planning.state.empty'
        : state === 'partial'
          ? 'planning.state.partial'
          : state === 'offline'
            ? 'planning.state.offline'
            : 'planning.state.error';
  return (
    <StateView
      state={state === 'partial' ? 'review' : state}
      title={translate(key)}
      actionLabel={onRetry ? translate('planning.action.retry') : undefined}
      onAction={onRetry}
    />
  );
}

export function PlanningMetric({
  labelKey,
  value
}: {
  labelKey: MessageKey;
  value: string;
}) {
  return (
    <SurfaceCard>
      <View style={styles.metric}>
        <StyledText variant="caption">{translate(labelKey)}</StyledText>
        <StyledText variant="subtitle">{value}</StyledText>
      </View>
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  framed: { flex: 1 },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md
  },
  stack: {
    gap: spacing.md,
    padding: spacing.lg,
    paddingBottom: spacing.xxl
  },
  header: {
    justifyContent: 'center',
    minHeight: minTouchTarget,
    position: 'relative'
  },
  // Pinned to physical LTR: the RTL layout would swap an explicit 'right'.
  headerTitle: { direction: 'ltr', width: '100%' },
  appBar: { marginHorizontal: -spacing.lg, marginTop: -spacing.lg },
  centeredTitle: { paddingHorizontal: 52, textAlign: 'center' },
  rtlTitle: { textAlign: 'right' },
  ltrTitle: { textAlign: 'left' },
  metric: {
    gap: spacing.xs
  }
});

/**
 * Android draws edge to edge, so the window does not shrink for the keyboard
 * and a pinned footer would stay under it. Lift the footer from the bottom of
 * the root view (which already clears the system bar) to the keyboard's top.
 * The keyboard top is used rather than its height, because whether the height
 * includes the navigation bar differs between devices.
 */
function useFooterKeyboardLift(enabled: boolean) {
  const bottomInset = React.useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const [lift, setLift] = React.useState(0);
  React.useEffect(() => {
    if (!enabled) return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (event) => {
      const rootBottom = Dimensions.get('screen').height - bottomInset;
      setLift(Math.max(0, Math.round(rootBottom - event.endCoordinates.screenY)));
    });
    const hide = Keyboard.addListener(hideEvent, () => setLift(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [bottomInset, enabled]);
  return lift;
}
