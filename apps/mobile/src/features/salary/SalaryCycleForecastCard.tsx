import React, { useEffect, useState } from 'react';
import {
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type TextStyle
} from 'react-native';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { dayCount, inlineAmount } from './salary-text';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { DesignIcon } from '@/design-system/icons';
import {
  layoutDirectionStyle,
  leadingTextStyle
} from '@/design-system/direction';
import { minTouchTarget, radius, spacing } from '@/design-system/tokens';
import {
  simulateCycleForecast,
  type CycleForecast
} from '@/domain/cycle-forecast';
import { getCurrencyMinorUnitScale } from '@/domain/currencies';
import {
  currentLocale,
  translate,
  translateDynamic
} from '@/localization/i18n';
import { useTheme } from '@/state/theme-context';
import {
  formatDateTime,
  formatMinorAmount
} from '@/utils/format-financial-value';

const statusTone = {
  green: 'success',
  yellow: 'warning',
  red: 'danger'
} as const;

const statusIcon = {
  green: 'check',
  yellow: 'warning',
  red: 'trendDown'
} as const;

/** Quick daily reductions, in major units, offered beside the slider. */
const QUICK_REDUCTIONS = [10, 20, 30, 50];

export type SalaryForecastStage = 'summary' | 'details' | 'simulation';

type Tone = 'success' | 'warning' | 'danger';

/** Where the signed forecast sits against zero and today's opening threshold. */
export function forecastGauge(forecastMinor: number, thresholdMinor: number) {
  const low = Math.min(forecastMinor, -thresholdMinor / 2) * 1.25;
  const high = Math.max(forecastMinor, 2 * thresholdMinor) * 1.15;
  const span = high - low || 1;
  return {
    shortfall: ((0 - low) / span) * 100,
    margin: (thresholdMinor / span) * 100,
    marker: Math.min(100, Math.max(0, ((forecastMinor - low) / span) * 100))
  };
}

export function SalaryCycleForecastCard({
  forecast,
  hidden,
  stale,
  direction,
  timeZone,
  stage: controlledStage,
  onStageChange
}: {
  forecast?: CycleForecast;
  hidden: boolean;
  stale: boolean;
  direction: 'ltr' | 'rtl';
  timeZone: string;
  stage?: SalaryForecastStage;
  onStageChange?: (stage: SalaryForecastStage) => void;
}) {
  const [localStage, setLocalStage] = useState<SalaryForecastStage>('summary');
  const [requestedReduction, setRequestedReduction] = useState(0);
  const [trackWidth, setTrackWidth] = useState(0);
  const locale = currentLocale();
  const theme = useTheme();
  const { colors } = theme;
  const { fontScale } = useWindowDimensions();
  const layoutDirection = layoutDirectionStyle(direction);
  const textStyle: StyleProp<TextStyle> = [
    leadingTextStyle(direction),
    // Android mirrors explicit start alignment in RTL, as on the salary hero.
    Platform.OS === 'android' ? styles.nativeLeadingText : undefined
  ];
  const forecastMinor = forecast?.forecastMinor ?? null;
  const reason = forecast?.unavailableReason;
  const status = hidden || stale ? null : (forecast?.status ?? null);
  const detailsVisible = !hidden && forecastMinor !== null;
  const timestamp =
    forecast && stale
      ? formatDateTime(Date.parse(forecast.calculatedAt), locale, timeZone)
      : null;
  const currencyCode = forecast?.currencyCode ?? '';
  const amount = (minor: number) =>
    formatMinorAmount(minor, currencyCode, locale);
  const maximum = Math.max(0, forecast?.paceMinor ?? 0);
  const unit = 10 ** getCurrencyMinorUnitScale(currencyCode);
  const reduction = Math.min(requestedReduction, maximum);
  const simulationAvailable =
    detailsVisible &&
    !stale &&
    maximum > 0 &&
    forecast !== undefined &&
    simulateCycleForecast(forecast, 0) !== null;
  const requestedStage = controlledStage ?? localStage;
  const stage = !detailsVisible
    ? 'summary'
    : requestedStage === 'simulation' && !simulationAvailable
      ? 'details'
      : requestedStage;
  const setStage = onStageChange ?? setLocalStage;
  const todayRemaining =
    forecast?.todaySpendingMinor != null && forecast.paceMinor !== null
      ? Math.max(0, forecast.paceMinor - forecast.todaySpendingMinor)
      : null;

  useEffect(() => {
    if (stage !== requestedStage) {
      if (onStageChange) onStageChange(stage);
      else setLocalStage(stage);
    }
  }, [onStageChange, requestedStage, stage]);

  useEffect(() => {
    if (Platform.OS !== 'android' || stage === 'summary') return;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        setStage(stage === 'simulation' ? 'details' : 'summary');
        return true;
      }
    );
    return () => subscription.remove();
  }, [setStage, stage]);

  function startSimulation() {
    setRequestedReduction(Math.min(maximum, 30 * unit));
    setStage('simulation');
  }

  function updateFromTrack(position: number) {
    if (trackWidth === 0) return;
    const fraction = Math.min(1, Math.max(0, position / trackWidth));
    const logicalFraction = direction === 'rtl' ? 1 - fraction : fraction;
    const snapped = Math.round((logicalFraction * maximum) / unit) * unit;
    setRequestedReduction(
      logicalFraction === 1 ? maximum : Math.min(maximum, snapped)
    );
  }

  function tag(kind: 'estimate' | 'simulation') {
    const simulation = kind === 'simulation';
    const tint = simulation ? colors.accent : colors.primary;
    return (
      <View
        style={[
          styles.tag,
          simulation
            ? { borderWidth: 1, borderColor: tint }
            : { backgroundColor: colors.surfaces.inset }
        ]}
      >
        <StyledText
          variant="caption"
          style={[styles.tagText, { color: simulation ? tint : colors.content.secondary }]}
        >
          {translate(
            simulation
              ? 'planning.forecast.simulationTag'
              : 'planning.forecast.estimateTag'
          )}
        </StyledText>
      </View>
    );
  }

  function footerAction(label: string, onPress: () => void) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [styles.footerAction, pressed && { backgroundColor: colors.surfaces.inset }]}
      >
        <StyledText variant="subtitle" style={[styles.footerText, { color: colors.primary }]}>
          {label}
        </StyledText>
      </Pressable>
    );
  }

  function statusChip(value: 'green' | 'yellow' | 'red') {
    const tone = statusTone[value];
    const badge = colors.iconBadges[tone];
    return (
      <View
        style={[
          styles.chip,
          layoutDirection,
          { backgroundColor: badge.background }
        ]}
      >
        <DesignIcon
          name={statusIcon[value]}
          size="xs"
          color={colors.status[tone]}
          decorative
        />
        <StyledText
          variant="caption"
          accessibilityLabel={translateDynamic(
            `planning.forecast.status.${value}`
          )}
          style={[textStyle, styles.chipText, { color: colors.status[tone] }]}
        >
          {translateDynamic(`planning.forecast.status.${value}`)}
        </StyledText>
      </View>
    );
  }

  function neutralChip(label: string) {
    return (
      <View style={[styles.chip, { backgroundColor: colors.surfaces.inset }]}>
        <StyledText
          variant="caption"
          style={[styles.chipText, { color: colors.content.secondary }]}
        >
          {label}
        </StyledText>
      </View>
    );
  }

  function gauge(value: 'green' | 'yellow' | 'red', threshold: number) {
    if (forecastMinor === null) return null;
    const parts = forecastGauge(forecastMinor, threshold);
    const zone = (key: 'red' | 'yellow' | 'green') => {
      const tone: Tone = statusTone[key];
      return key === value
        ? colors.status[tone]
        : colors.iconBadges[tone].border;
    };
    const label = (key: 'red' | 'yellow' | 'green') => [
      textStyle,
      styles.zoneLabel,
      {
        color:
          key === value ? colors.content.primary : colors.content.secondary,
        fontWeight: key === value ? ('600' as const) : ('400' as const)
      }
    ];
    return (
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={translateDynamic('planning.forecast.gaugeLabel', {
          status: translateDynamic(`planning.forecast.status.${value}`),
          threshold: inlineAmount(amount(threshold))
        })}
        style={styles.gauge}
      >
        <View style={[styles.gaugeBar, layoutDirection]}>
          <View
            style={[
              styles.zone,
              { width: `${parts.shortfall}%`, backgroundColor: zone('red') }
            ]}
          />
          <View
            style={[
              styles.zone,
              { width: `${parts.margin}%`, backgroundColor: zone('yellow') }
            ]}
          />
          <View
            style={[styles.zone, styles.grow, { backgroundColor: zone('green') }]}
          />
          <View
            style={[
              styles.marker,
              {
                start: `${parts.marker}%`,
                backgroundColor: colors.content.primary,
                borderColor: colors.surfaces.card
              }
            ]}
          />
        </View>
        {fontScale >= 1.25 ? null : (
          <View
            style={[styles.gaugeLabels, layoutDirection]}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
          >
            <StyledText
              variant="caption"
              style={[label('red'), { width: `${parts.shortfall}%` }]}
            >
              {translate('planning.forecast.zone.red')}
            </StyledText>
            <StyledText
              variant="caption"
              style={[label('yellow'), { width: `${parts.margin}%` }]}
            >
              {translate('planning.forecast.zone.yellow')}
            </StyledText>
            <StyledText variant="caption" style={[label('green'), styles.grow]}>
              {translate('planning.forecast.zone.green')}
            </StyledText>
          </View>
        )}
        <StyledText
          variant="caption"
          style={[textStyle, { color: colors.content.secondary }]}
        >
          {translateDynamic('planning.forecast.thresholdTick', {
            threshold: inlineAmount(amount(threshold))
          })}
        </StyledText>
      </View>
    );
  }

  function sentence(): string | null {
    if (!forecast || forecastMinor === null || status === null) return null;
    const pace = forecast.paceMinor;
    const spent = forecast.todaySpendingMinor ?? 0;
    if (pace === null) return null;
    if (spent > 0 && todayRemaining !== null && todayRemaining > 0)
      return translateDynamic('planning.forecast.sentence.partial', {
        spent: inlineAmount(amount(spent)),
        rest: inlineAmount(amount(todayRemaining)),
        pace: inlineAmount(amount(pace))
      });
    if (spent > 0)
      return translateDynamic('planning.forecast.sentence.aboveToday', {
        spent: inlineAmount(amount(spent)),
        pace: inlineAmount(amount(pace))
      });
    return translateDynamic(`planning.forecast.sentence.${status}`, {
      pace: inlineAmount(amount(pace)),
      shortfall: inlineAmount(amount(Math.abs(forecastMinor)))
    });
  }

  function row(label: string, value: string, note?: string, strong = false) {
    return (
      <View
        key={label}
        style={[
          styles.row,
          layoutDirection,
          fontScale >= 1.25 && styles.stackedRow,
          { borderBottomColor: colors.borders.subtle },
          strong && { backgroundColor: colors.surfaces.inset }
        ]}
      >
        <View style={styles.rowText}>
          <StyledText
            style={[
              textStyle,
              { color: strong ? colors.content.primary : colors.content.secondary }
            ]}
          >
            {label}
          </StyledText>
          {note ? (
            <StyledText
              variant="caption"
              style={[textStyle, { color: colors.content.muted }]}
            >
              {note}
            </StyledText>
          ) : null}
        </View>
        <StyledText variant="subtitle" numberOfLines={1} style={[textStyle, styles.moneyDirection, styles.rowValue]}>
          {value}
        </StyledText>
      </View>
    );
  }

  function backAction(label: string, target: SalaryForecastStage) {
    return (
      <ActionButton
        variant="quiet"
        label={label}
        onPress={() => setStage(target)}
      />
    );
  }

  /* ─── Simulation ─────────────────────────────────────────────────────── */

  if (stage === 'simulation' && forecast && forecastMinor !== null) {
    const simulated = simulateCycleForecast(forecast, reduction);
    if (simulated !== null) {
      const percent = maximum > 0 ? (100 * reduction) / maximum : 0;
      const difference = simulated - forecastMinor;
      const simulationSurface = colors.iconBadges.accent;
      return (
        <View style={[styles.page, layoutDirection]}>
          <View style={styles.headGroup}>
            {tag('simulation')}
            <StyledText variant="headline" accessibilityRole="header" style={textStyle}>
              {translate('planning.forecast.simulationTitle')}
            </StyledText>
            <StyledText style={[textStyle, { color: colors.content.secondary }]}>
              {translate('planning.forecast.simulationHelp')}
            </StyledText>
          </View>
          <View
            style={[
              styles.simulationCard,
              {
                backgroundColor: simulationSurface.background,
                borderColor: simulationSurface.border
              }
            ]}
          >
            <View style={[styles.spread, layoutDirection]}>
              <StyledText variant="subtitle" style={textStyle}>
                {translate('planning.forecast.reduction')}
              </StyledText>
              <StyledText variant="title" style={styles.moneyDirection}>
                {amount(reduction)}
              </StyledText>
            </View>
            <View
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel={translate('planning.forecast.reduction')}
              accessibilityValue={{
                min: 0,
                max: maximum,
                now: reduction,
                text: amount(reduction)
              }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={({ nativeEvent }) => {
                if (nativeEvent.actionName === 'increment') {
                  setRequestedReduction(Math.min(maximum, reduction + unit));
                } else if (nativeEvent.actionName === 'decrement') {
                  setRequestedReduction(Math.max(0, reduction - unit));
                }
              }}
              onLayout={({ nativeEvent }) => setTrackWidth(nativeEvent.layout.width)}
              onStartShouldSetResponder={() => true}
              onResponderGrant={({ nativeEvent }) => updateFromTrack(nativeEvent.locationX)}
              onResponderMove={({ nativeEvent }) => updateFromTrack(nativeEvent.locationX)}
              style={styles.sliderTarget}
            >
              <View
                pointerEvents="none"
                style={[styles.track, { backgroundColor: colors.borders.default }]}
              >
                <View
                  style={[
                    styles.trackFill,
                    { width: `${percent}%`, backgroundColor: colors.accent }
                  ]}
                >
                  <View style={[styles.thumb, { backgroundColor: colors.accent }]} />
                </View>
              </View>
            </View>
            <View
              style={[styles.quick, layoutDirection]}
              accessibilityLabel={translate('planning.forecast.quickReductions')}
            >
              {QUICK_REDUCTIONS.map((major) => major * unit)
                .filter((minor) => minor <= maximum)
                .map((minor) => {
                  const selected = minor === reduction;
                  return (
                    <Pressable
                      key={minor}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={amount(minor)}
                      onPress={() => setRequestedReduction(minor)}
                      style={[
                        styles.quickItem,
                        {
                          borderColor: selected ? colors.accent : colors.borders.default,
                          backgroundColor: colors.surfaces.card
                        }
                      ]}
                    >
                      <StyledText
                        variant="caption"
                        style={[
                          styles.moneyDirection,
                          styles.quickText,
                          { color: selected ? colors.accent : colors.content.primary }
                        ]}
                      >
                        {(minor / unit).toString()}
                      </StyledText>
                    </Pressable>
                  );
                })}
            </View>
            <StyledText style={[textStyle, { color: colors.content.secondary }]}>
              {translateDynamic('planning.forecast.reducedPaceSentence', {
                pace: inlineAmount(amount(maximum - reduction))
              })}
            </StyledText>
          </View>
          <View style={[styles.compare, layoutDirection]}>
            <View
              style={[
                styles.compareItem,
                {
                  backgroundColor: colors.surfaces.card,
                  borderColor: colors.borders.default,
                  borderStyle: 'dashed'
                }
              ]}
            >
              <StyledText variant="caption" style={[textStyle, { color: colors.content.secondary }]}>
                {translate('planning.forecast.baseEstimate')}
              </StyledText>
              <StyledText variant="subtitle" style={[textStyle, styles.moneyDirection]}>
                {amount(forecastMinor)}
              </StyledText>
            </View>
            <View
              style={[
                styles.compareItem,
                { backgroundColor: colors.surfaces.card, borderColor: colors.accent }
              ]}
            >
              <StyledText variant="caption" style={[textStyle, { color: colors.content.secondary }]}>
                {translate('planning.forecast.simulatedBalance')}
              </StyledText>
              <StyledText variant="subtitle" style={[textStyle, styles.moneyDirection]}>
                {amount(simulated)}
              </StyledText>
              <StyledText variant="caption" style={[textStyle, { color: colors.accent }]}>
                {translateDynamic('planning.forecast.simulationDiff', {
                  amount: inlineAmount(`${difference >= 0 ? '+' : ''}${amount(difference)}`)
                })}
              </StyledText>
            </View>
          </View>
          <View style={[styles.note, { backgroundColor: colors.surfaces.inset }]}>
            <StyledText variant="caption" style={[textStyle, { color: colors.content.secondary }]}>
              {translate('planning.forecast.simulationNote')}
            </StyledText>
          </View>
          <ActionButton
            variant="secondary"
            label={translate('planning.forecast.backToEstimate')}
            onPress={() => setStage('summary')}
          />
        </View>
      );
    }
  }

  /* ─── Calculation ────────────────────────────────────────────────────── */

  if (stage !== 'summary' && forecast && forecastMinor !== null) {
    const laterDays = (forecast.remainingDays ?? 1) - 1;
    const laterSpend =
      todayRemaining !== null && forecast.availableMinor !== null
        ? forecast.availableMinor - forecastMinor - todayRemaining
        : null;
    const available = forecast.availableMinor;
    const leftTone: Tone | null = status ? statusTone[status] : null;
    return (
      <View style={[styles.page, layoutDirection]}>
        <StyledText variant="headline" accessibilityRole="header" style={textStyle}>
          {translate('planning.forecast.calculationTitle')}
        </StyledText>
        <SurfaceCard
          style={[
            styles.card,
            {
              borderColor: leftTone ? colors.status[leftTone] : colors.borders.default
            }
          ]}
        >
          <View style={[styles.spread, layoutDirection]}>
            <StyledText style={[textStyle, { color: colors.content.secondary }]}>
              {translate('planning.forecast.title')}
            </StyledText>
            {tag('estimate')}
          </View>
          <View style={[styles.spread, layoutDirection]}>
            <StyledText
              variant="amount"
              style={[
                textStyle,
                styles.moneyDirection,
                status === 'red' && { color: colors.status.danger }
              ]}
            >
              {amount(forecastMinor)}
            </StyledText>
            {status ? statusChip(status) : timestamp ? neutralChip(translate('planning.forecast.lastEstimateTag')) : null}
          </View>
          {timestamp ? (
            <StyledText variant="caption" style={textStyle}>
              {translateDynamic('planning.forecast.lastEstimate', { date: timestamp })}
            </StyledText>
          ) : null}
          {status && forecast.openingThresholdMinor !== null ? gauge(status, forecast.openingThresholdMinor) : null}
        </SurfaceCard>

        <SurfaceCard style={styles.paper}>
          {available !== null &&
            row(
              translate('planning.forecast.currentAvailable'),
              amount(available),
              translate('planning.forecast.currentAvailableNote')
            )}
          {todayRemaining !== null &&
            forecast.paceMinor !== null &&
            row(
              `− ${translate('planning.forecast.todayRemaining')}`,
              amount(todayRemaining),
              translateDynamic('planning.forecast.todayRemainingNote', {
                pace: inlineAmount(amount(forecast.paceMinor)),
                spent: inlineAmount(amount(forecast.todaySpendingMinor ?? 0))
              })
            )}
          {laterSpend !== null &&
            laterDays > 0 &&
            forecast.paceMinor !== null &&
            row(
              `− ${
                laterDays === 1
                  ? translate('planning.forecast.laterSpendingOne')
                  : translateDynamic('planning.forecast.laterSpending', { days: dayCount(laterDays) })
              }`,
              amount(laterSpend),
              translateDynamic('planning.forecast.laterSpendingNote', {
                count: laterDays,
                pace: inlineAmount(amount(forecast.paceMinor))
              })
            )}
          {row(`= ${translate('planning.forecast.result')}`, amount(forecastMinor), undefined, true)}
        </SurfaceCard>

        <SurfaceCard style={styles.paper}>
          {forecast.paceMinor !== null &&
            row(
              translate('planning.forecast.completedPace'),
              amount(forecast.paceMinor),
              translateDynamic('planning.forecast.completedPaceNote', { days: dayCount(forecast.completedDays) })
            )}
          {forecast.openingThresholdMinor !== null &&
            row(
              translate('planning.forecast.openingThreshold'),
              amount(forecast.openingThresholdMinor),
              translate('planning.forecast.openingThresholdNote')
            )}
        </SurfaceCard>

        <View style={[styles.note, { backgroundColor: colors.surfaces.inset }]}>
          <StyledText variant="caption" style={[textStyle, { color: colors.content.secondary }]}>
            {translate('planning.forecast.calculationNote')}
          </StyledText>
        </View>
        {simulationAvailable ? (
          <ActionButton
            label={translate('planning.forecast.tryReduction')}
            onPress={startSimulation}
          />
        ) : null}
        {backAction(translate('planning.forecast.hideDetails'), 'summary')}
      </View>
    );
  }

  /* ─── Summary on the salary screen ───────────────────────────────────── */

  const tone: Tone | null = status ? statusTone[status] : null;
  const explanation = sentence();
  const warmup =
    forecastMinor === null && reason === 'insufficient-history' && forecast;

  return (
    <SurfaceCard
      accessibilityLabel={translate('planning.forecast.cardLabel')}
      style={[styles.card, layoutDirection, { borderColor: colors.borders.subtle }]}
    >
      {tone && !stale ? (
        <View
          pointerEvents="none"
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={[styles.stripe, { backgroundColor: colors.status[tone] }]}
        />
      ) : null}
      <View style={[styles.spread, layoutDirection]}>
        <StyledText
          variant="subtitle"
          accessibilityRole="header"
          style={[textStyle, styles.shrink]}
        >
          {translate('planning.forecast.title')}
        </StyledText>
        {forecastMinor !== null ? tag('estimate') : null}
      </View>
      {hidden && forecastMinor !== null ? (
        <StyledText style={[textStyle, { color: colors.content.secondary }]}>
          {translate('planning.forecast.hiddenNote')}
        </StyledText>
      ) : forecastMinor === null ? (
        <>
          <StyledText style={[textStyle, { color: colors.content.secondary }]}>
            {translateDynamic(
              reason
                ? `planning.forecast.reason.${reason}`
                : 'planning.forecast.unavailable'
            )}
          </StyledText>
          {warmup ? (
            <View
              style={[styles.warmup, layoutDirection]}
              accessible
              accessibilityLabel={translateDynamic('planning.forecast.warmupProgress', {
                count: Math.min(3, forecast.completedDays)
              })}
            >
              {[0, 1, 2].map((index) => {
                const done = index < forecast.completedDays;
                return (
                  <View
                    key={index}
                    style={[
                      styles.warmupDay,
                      {
                        borderColor: done ? colors.primary : colors.borders.default,
                        borderStyle: done ? 'solid' : 'dashed',
                        backgroundColor: done ? colors.surfaces.brandSubtle : 'transparent'
                      }
                    ]}
                  >
                    <StyledText
                      variant="caption"
                      style={{ color: done ? colors.primary : colors.content.secondary }}
                    >
                      {translateDynamic('planning.forecast.warmupDay', { day: index + 1 })}
                    </StyledText>
                  </View>
                );
              })}
            </View>
          ) : null}
          {warmup ? (
            <StyledText variant="caption" style={[textStyle, { color: colors.content.secondary }]}>
              {translate('planning.forecast.warmupNote')}
            </StyledText>
          ) : null}
        </>
      ) : (
        <>
          <View style={[styles.spread, layoutDirection]}>
            <StyledText
              variant="amount"
              style={[
                textStyle,
                styles.moneyDirection,
                status === 'red' && { color: colors.status.danger },
                stale && { color: colors.content.secondary }
              ]}
            >
              {amount(forecastMinor)}
            </StyledText>
            {status
              ? statusChip(status)
              : stale
                ? neutralChip(translate('planning.forecast.lastEstimateTag'))
                : null}
          </View>
          {timestamp ? (
            <StyledText variant="caption" style={[textStyle, { color: colors.content.secondary }]}>
              {translateDynamic('planning.forecast.lastEstimate', { date: timestamp })}
            </StyledText>
          ) : null}
          {explanation ? (
            <StyledText style={[textStyle, { color: colors.content.secondary }]}>
              {explanation}
            </StyledText>
          ) : null}
          {!stale && reason === 'opening-unavailable' ? (
            <StyledText variant="caption" style={textStyle}>
              {translate('planning.forecast.reason.opening-unavailable')}
            </StyledText>
          ) : null}
          <View style={[styles.footer, layoutDirection, { borderTopColor: colors.borders.subtle }]}>
            {footerAction(translate('planning.forecast.details'), () => setStage('details'))}
            {simulationAvailable ? (
              <>
                <View style={[styles.footerDivider, { backgroundColor: colors.borders.subtle }]} />
                {footerAction(translate('planning.forecast.tryReduction'), startSimulation)}
              </>
            ) : null}
          </View>
        </>
      )}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.card,
    overflow: 'hidden'
  },
  stripe: { position: 'absolute', top: 0, start: 0, end: 0, height: 4 },
  footer: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    marginHorizontal: -16,
    marginBottom: -16
  },
  footerAction: {
    flex: 1,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm
  },
  footerDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: spacing.md },
  footerText: { fontWeight: '600', textAlign: 'center' },
  page: { gap: spacing.lg },
  headGroup: { gap: spacing.sm },
  paper: { paddingVertical: 0, paddingHorizontal: 0, overflow: 'hidden' },
  spread: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.sm
  },
  shrink: { flexShrink: 1 },
  tag: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: 26,
    paddingHorizontal: spacing.sm + 2
  },
  tagText: { fontWeight: '600' },
  hollowDot: {
    width: 9,
    height: 9,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderStyle: 'dashed'
  },
  chip: {
    alignItems: 'center',
    borderRadius: radius.pill,
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: 28,
    paddingHorizontal: spacing.sm + 2
  },
  chipText: { fontWeight: '600' },
  gauge: { gap: spacing.xs, paddingTop: spacing.xs },
  gaugeBar: { flexDirection: 'row', gap: 3, height: 12 },
  zone: { height: '100%', borderRadius: 4 },
  grow: { flex: 1 },
  marker: {
    position: 'absolute',
    top: -6,
    width: 6,
    height: 24,
    marginStart: -3,
    borderRadius: 6,
    borderWidth: 2
  },
  gaugeLabels: { flexDirection: 'row', gap: 3 },
  zoneLabel: { fontSize: 11.5, lineHeight: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: { flexGrow: 1, flexBasis: 140 },
  note: { borderRadius: radius.status, padding: spacing.md },
  warmup: { flexDirection: 'row', gap: spacing.sm },
  warmupDay: {
    flex: 1,
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1.5,
    paddingVertical: spacing.sm
  },
  row: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md
  },
  rowText: { flex: 1, flexShrink: 1, gap: 2 },
  rowValue: { flexShrink: 0 },
  stackedRow: { alignItems: 'flex-start', flexDirection: 'column' },
  flowGroup: { gap: spacing.sm },
  flow: { flexDirection: 'row', gap: 2, height: 18 },
  flowPart: { height: '100%', borderRadius: 4 },
  simulationCard: {
    borderRadius: radius.card,
    borderWidth: 1.5,
    gap: spacing.md,
    padding: spacing.lg
  },
  sliderTarget: { minHeight: minTouchTarget, justifyContent: 'center' },
  track: {
    height: spacing.xs + 2,
    borderRadius: radius.pill,
    marginHorizontal: spacing.sm
  },
  trackFill: { height: '100%', borderRadius: radius.pill },
  thumb: {
    position: 'absolute',
    end: -spacing.sm,
    top: -6,
    width: 18,
    height: 18,
    borderRadius: radius.pill
  },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  quickItem: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1.5,
    justifyContent: 'center',
    minHeight: minTouchTarget,
    minWidth: 56,
    paddingHorizontal: spacing.md
  },
  quickText: { fontSize: 14, fontWeight: '600' },
  compare: { flexDirection: 'row', gap: spacing.sm },
  compareItem: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1.5,
    gap: 2,
    padding: spacing.md
  },
  nativeLeadingText: { textAlign: 'left' },
  moneyDirection: { writingDirection: 'ltr', fontVariant: ['tabular-nums'] }
});
