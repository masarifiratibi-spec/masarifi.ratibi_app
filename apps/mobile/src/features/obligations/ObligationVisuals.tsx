import React from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Rect,
  Stop
} from 'react-native-svg';

import { StyledText } from '@/components/StyledText';
import { DesignIcon, type DesignIconName } from '@/design-system/icons';
import { colorTokens, minTouchTarget, radius, spacing } from '@/design-system/tokens';
import { translate, translateDynamic, type MessageKey } from '@/localization/i18n';
import type { Obligation } from '@/domain/financial-planning';
import { dayCount } from '@/features/salary/salary-text';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

const referenceGlass = 'rgba(255,255,255,0.16)';
const referenceGlassBorder = 'rgba(255,255,255,0.22)';

export function ObligationHeroHeader({
  title,
  eyebrow,
  amount,
  description,
  meta,
  onBack,
  onAction,
  children,
  accessibilityLabel,
  testID,
  variant = 'default'
}: {
  title: string;
  eyebrow?: string;
  amount?: string;
  description?: string;
  meta?: string;
  onBack?: () => void;
  onAction?: () => void;
  children?: React.ReactNode;
  accessibilityLabel?: string;
  testID?: string;
  variant?: 'default' | 'overview' | 'compact';
}) {
  const direction = usePreferenceStore((state) => state.direction);
  const textDirection = { writingDirection: direction } as const;
  const overview = variant === 'overview';
  const compact = variant === 'compact';

  return (
    <View
      accessible={Boolean(accessibilityLabel)}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.header,
        overview && styles.headerOverview,
        compact && styles.headerCompact,
        { backgroundColor: colorTokens.obligationDetail.heroDark }
      ]}
      testID={testID}
    >
      <ObligationHeroBackdrop variant={overview ? 'overview' : 'default'} />
      <View style={[styles.headerTop, overview && styles.headerTopOverview]}>
        {onBack ? (
          <View style={styles.headerButtonStart}>
            <HeaderIconButton
              icon="back"
              label={translate('common.back')}
              onPress={onBack}
            />
          </View>
        ) : null}
        <StyledText
          variant="title"
          style={[
            styles.headerTitle,
            overview && styles.headerTitleOverview,
            compact && styles.headerTitleCompact,
            { color: colorTokens.surface.white },
            textDirection
          ]}
        >
          {title}
        </StyledText>
        {onAction ? (
          <View style={styles.headerButtonEnd}>
            <HeaderIconButton
              icon="add"
              label={translate('planning.obligations.new')}
              onPress={onAction}
            />
          </View>
        ) : null}
      </View>
      <View style={[styles.heroRow, overview && styles.heroRowOverview, compact && styles.heroRowCompact]}>
        <View
          style={[
            styles.heroCopy,
            overview && styles.heroCopyOverview,
            direction === 'rtl' ? styles.heroCopyRtl : styles.heroCopyLtr
          ]}
        >
          {eyebrow ? (
            <StyledText
              style={[
                styles.eyebrow,
                overview && styles.eyebrowOverview,
                { color: colorTokens.surface.white },
                textDirection
              ]}
            >
              {eyebrow}
            </StyledText>
          ) : null}
          {amount ? (
            <StyledText
              variant="amount"
              style={[
                styles.heroAmount,
                overview && styles.heroAmountOverview,
                { color: colorTokens.surface.white }
              ]}
            >
              {amount}
            </StyledText>
          ) : null}
          {description ? (
            <StyledText
              variant="subtitle"
              numberOfLines={2}
              style={[
                styles.description,
                overview && styles.descriptionOverview,
                { color: colorTokens.surface.white },
                textDirection
              ]}
            >
              {description}
            </StyledText>
          ) : null}
          {meta ? (
            <StyledText
              style={[
                styles.meta,
                overview && styles.metaOverview,
                { color: colorTokens.surface.white },
                textDirection
              ]}
            >
              {meta}
            </StyledText>
          ) : null}
        </View>
      </View>
      {children ? (
        <View
          style={[
            styles.headerChildren,
            overview && styles.headerChildrenOverview
          ]}
        >
          {children}
        </View>
      ) : null}
    </View>
  );
}

/** The journey's shared green gradient with its two soft circles. */
export function ObligationHeroBackdrop({
  variant = 'default'
}: {
  variant?: 'default' | 'overview';
}) {
  const theme = useTheme();
  const overview = variant === 'overview';
  const id = overview ? 'obligationHeaderOverview' : 'obligationHeader';
  return (
    <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id={id} x1="0" x2="1" y1="0" y2="1">
          <Stop offset="0" stopColor={theme.colors.horizon.referenceStart} />
          <Stop offset="0.58" stopColor={colorTokens.obligationDetail.heroDark} />
          <Stop
            offset="1"
            stopColor={
              overview
                ? theme.colors.horizon.referenceStart
                : colorTokens.obligationDetail.heroDark
            }
          />
        </LinearGradient>
      </Defs>
      <Rect fill={`url(#${id})`} height="100%" width="100%" x="0" y="0" />
      <Circle
        cx={overview ? '7%' : -18}
        cy={overview ? '-20%' : -62}
        fill="rgba(0,0,0,0.08)"
        r={overview ? 170 : 190}
      />
      <Circle
        cx={overview ? '22%' : 118}
        cy={overview ? '82%' : 260}
        fill="rgba(0,0,0,0.06)"
        r={92}
      />
    </Svg>
  );
}

export type ObligationTypeVisual = { icon: DesignIconName; paletteIndex: number };

export function obligationVisual(
  type: Obligation['type']
): ObligationTypeVisual {
  if (type === 'car_installment') return { icon: 'car', paletteIndex: 2 };
  if (type === 'rent') return { icon: 'housing', paletteIndex: 1 };
  if (type === 'subscription') return { icon: 'subscription', paletteIndex: 0 };
  if (type === 'debt') return { icon: 'receipt', paletteIndex: 3 };
  if (type === 'personal_loan') return { icon: 'card', paletteIndex: 2 };
  if (type === 'credit_card_installment')
    return { icon: 'wallet', paletteIndex: 2 };
  if (type === 'buy_now_pay_later')
    return { icon: 'shopping', paletteIndex: 1 };
  if (type === 'utility') return { icon: 'bill', paletteIndex: 1 };
  if (type === 'domestic_worker_salary')
    return { icon: 'profile', paletteIndex: 0 };
  if (type === 'driver_salary') return { icon: 'car', paletteIndex: 0 };
  return { icon: 'obligation', paletteIndex: 4 };
}

/** "Installments every month", "One payment", "Recurring · Year". */
export function paymentScheduleLabel(item: Obligation) {
  if (item.scheduleKind === 'irregular')
    return translate('planning.obligation.form.kind.irregular');
  if (item.scheduleKind === 'fixed_term' && item.installmentCount === 1)
    return translate('planning.obligation.form.kind.once');
  const period = translate(
    `planning.obligation.form.frequency.${item.frequency ?? 'monthly'}` as MessageKey
  );
  return item.scheduleKind === 'fixed_term'
    ? translateDynamic('planning.obligation.detail.installments', { period })
    : `${translate('planning.obligation.form.kind.recurring')} · ${period}`;
}

/** "Today", "Tomorrow", "In 3 days", "2 days overdue" with Arabic plurals. */
export function dueRelative(days: number): string {
  if (days === 0) return translate('planning.obligation.due.today');
  if (days === 1) return translate('planning.obligation.due.tomorrow');
  return translateDynamic(
    days < 0 ? 'planning.obligation.due.overdue' : 'planning.obligation.due.in',
    { days: dayCount(Math.abs(days)) }
  );
}

export function ObligationMetricStrip({
  metrics,
  accessibilityLabel,
  testID,
  variant = 'default'
}: {
  metrics: { label: string; value: string; icon?: DesignIconName }[];
  accessibilityLabel?: string;
  testID?: string;
  variant?: 'default' | 'overview';
}) {
  const overview = variant === 'overview';
  const { width, fontScale } = useWindowDimensions();
  const stackMetrics = fontScale >= 1.5 || (width > 0 && width < (overview ? 380 : 350) * fontScale);
  return (
    <View
      accessible={Boolean(accessibilityLabel)}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.metricStrip,
        overview && styles.metricStripOverview,
        {
          backgroundColor: 'rgba(0,0,0,0.20)',
          flexDirection: stackMetrics ? 'column' : 'row',
          borderColor: referenceGlassBorder
        }
      ]}
      testID={testID}
    >
      {metrics.map((metric, index) => (
        <React.Fragment key={metric.label}>
          {index && !stackMetrics ? (
            <View
              style={[
                styles.metricDivider,
                overview && styles.metricDividerOverview,
                { backgroundColor: referenceGlassBorder }
              ]}
            />
          ) : null}
          <View style={stackMetrics ? styles.stackedMetric : [styles.metric, overview && styles.metricOverview]}>
            {metric.icon ? (
              <DesignIcon
                name={metric.icon}
                decorative
                color={colorTokens.surface.white}
                size={overview ? 'control' : 'sm'}
              />
            ) : null}
            <StyledText
              variant="subtitle"
              style={[
                styles.metricValue,
                overview && styles.metricValueOverview,
                stackMetrics && styles.stackedValue,
                { color: colorTokens.surface.white }
              ]}
            >
              {metric.value}
            </StyledText>
            <StyledText
              style={[
                styles.metricLabel,
                overview && styles.metricLabelOverview,
                stackMetrics && styles.stackedLabel,
                { color: colorTokens.surface.white }
              ]}
            >
              {metric.label}
            </StyledText>
          </View>
        </React.Fragment>
      ))}
    </View>
  );
}

export function ObligationSegmentedControl<T extends string>({
  value,
  options,
  onChange,
  testID
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  testID?: string;
}) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.segments, { backgroundColor: theme.colors.surfaceMuted }]}
      testID={testID}
    >
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            onPress={() => onChange(option.value)}
            style={[
              styles.segment,
              selected && { backgroundColor: theme.colors.primary }
            ]}
          >
            <StyledText
              style={[
                styles.segmentText,
                {
                  color: selected
                    ? theme.colors.textInverse
                    : theme.colors.textSecondary
                }
              ]}
            >
              {option.label}
            </StyledText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function HeaderIconButton({
  icon,
  label,
  onPress
}: {
  icon: DesignIconName;
  label: string;
  onPress: () => void;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.headerButton,
        { backgroundColor: referenceGlass, borderColor: referenceGlassBorder }
      ]}
    >
      <DesignIcon
        name={icon}
        decorative
        color={colorTokens.surface.white}
        direction={direction}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    gap: spacing.md,
    marginHorizontal: -spacing.lg,
    marginTop: -spacing.lg,
    minHeight: 246,
    overflow: 'hidden',
    paddingBottom: spacing.lg + spacing.xs,
    paddingHorizontal: spacing.lg + spacing.xs,
    paddingTop: spacing.lg + spacing.xs
  },
  headerOverview: {
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    gap: spacing.sm,
    minHeight: 252,
    paddingBottom: spacing.lg,
    paddingHorizontal: spacing.lg + spacing.xs,
    paddingTop: spacing.md
  },
  headerTop: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: minTouchTarget
  },
  headerTopOverview: { minHeight: minTouchTarget },
  headerCompact: { gap: spacing.sm, minHeight: 0, paddingBottom: spacing.lg },
  headerTitleCompact: { fontSize: 20, lineHeight: 28 },
  heroRowCompact: { minHeight: 0 },
  headerTitle: { flex: 1, flexShrink: 1, fontSize: 24, lineHeight: 32 },
  headerTitleOverview: { fontSize: 22, lineHeight: 30 },
  headerButtonStart: { flexShrink: 0 },
  headerButtonEnd: { flexShrink: 0 },
  headerButton: {
    alignItems: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    height: minTouchTarget,
    justifyContent: 'center',
    width: minTouchTarget
  },
  heroRow: { alignItems: 'center', flexDirection: 'row' },
  heroRowOverview: { minHeight: 84 },
  heroCopy: { flex: 1, gap: spacing.xs / 2 },
  heroCopyOverview: { gap: spacing.xs, maxWidth: '100%' },
  heroCopyLtr: { alignItems: 'flex-start' },
  heroCopyRtl: { alignItems: 'flex-start' },
  eyebrow: { fontSize: 14, lineHeight: 20, opacity: 0.74 },
  eyebrowOverview: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 21,
    opacity: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: referenceGlass,
    borderRadius: radius.pill,
    overflow: 'hidden'
  },
  heroAmount: { fontSize: 32, lineHeight: 40 },
  heroAmountOverview: { fontSize: 30, lineHeight: 40, fontVariant: ['tabular-nums'] },
  description: { fontSize: 15, lineHeight: 20, opacity: 0.9 },
  descriptionOverview: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 22,
    opacity: 0.96
  },
  meta: { fontSize: 12, lineHeight: 18, opacity: 0.86 },
  metaOverview: { fontSize: 12, lineHeight: 18, opacity: 0.86 },
  headerChildren: { gap: spacing.sm },
  headerChildrenOverview: { marginTop: spacing.sm },
  metricStrip: {
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: 78,
    overflow: 'hidden'
  },
  metricStripOverview: {
    borderRadius: 16,
    marginHorizontal: 0,
    minHeight: 72
  },
  metric: {
    alignItems: 'center',
    flex: 1,
    gap: 3,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs
  },
  metricOverview: { gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.md },
  stackedMetric: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md
  },
  stackedLabel: { marginStart: 'auto', flexShrink: 1 },
  stackedValue: { flexShrink: 1, fontVariant: ['tabular-nums'] },
  metricDivider: { width: 1 },
  metricDividerOverview: { marginVertical: 10 },
  metricValue: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
  metricValueOverview: { fontSize: 14, lineHeight: 19 },
  metricLabel: { fontSize: 12, opacity: 0.78, textAlign: 'center' },
  metricLabelOverview: { fontSize: 13, lineHeight: 19, opacity: 0.94 },
  segments: {
    borderRadius: 24,
    flexDirection: 'row',
    gap: 4,
    padding: 5
  },
  segment: {
    alignItems: 'center',
    borderRadius: 20,
    flex: 1,
    justifyContent: 'center',
    minHeight: 50,
    paddingHorizontal: spacing.sm
  },
  segmentText: { fontWeight: '700', textAlign: 'center' }
});
