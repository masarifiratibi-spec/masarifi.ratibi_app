import React, { useEffect, useState } from 'react';
import {
  BackHandler,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions
} from 'react-native';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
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

const statusBadge = {
  green: 'success',
  yellow: 'warning',
  red: 'danger'
} as const;

export type SalaryForecastStage = 'summary' | 'details' | 'simulation';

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
  const { fontScale } = useWindowDimensions();
  const layoutDirection = layoutDirectionStyle(direction);
  const textStyle = [
    leadingTextStyle(direction),
    // Android mirrors explicit start alignment in RTL, as on the salary hero.
    Platform.OS === 'android' ? styles.nativeLeadingText : undefined
  ];
  const forecastMinor = forecast?.forecastMinor ?? null;
  const reason = forecast?.unavailableReason;
  const status = hidden || stale ? null : forecast?.status;
  const tone = status ? statusBadge[status] : 'neutral';
  const badge = theme.colors.iconBadges[tone];
  const statusLabel = status
    ? translateDynamic(`planning.forecast.status.${status}`)
    : null;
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

  function updateFromTrack(position: number) {
    if (trackWidth === 0) return;
    const fraction = Math.min(1, Math.max(0, position / trackWidth));
    const logicalFraction = direction === 'rtl' ? 1 - fraction : fraction;
    const snapped = Math.round((logicalFraction * maximum) / unit) * unit;
    setRequestedReduction(
      logicalFraction === 1 ? maximum : Math.min(maximum, snapped)
    );
  }

  function row(label: string, value: string) {
    return (
      <View
        key={label}
        style={[
          styles.row,
          fontScale >= 1.25 && styles.stackedRow,
          { borderBottomColor: theme.colors.borders.subtle }
        ]}
      >
        <StyledText
          style={[textStyle, { color: theme.colors.content.secondary }]}
        >
          {label}
        </StyledText>
        <StyledText
          variant="subtitle"
          style={[textStyle, styles.moneyDirection]}
        >
          {value}
        </StyledText>
      </View>
    );
  }

  function hero(label: string, value: number, note: string | null) {
    const foreground = { color: theme.colors.content.onFinancialHero };
    return (
      <View
        style={[
          styles.hero,
          { backgroundColor: theme.colors.surfaces.financialHero }
        ]}
      >
        <StyledText variant="caption" style={[textStyle, foreground]}>
          {label}
        </StyledText>
        <StyledText
          variant="amount"
          style={[textStyle, styles.moneyDirection, foreground]}
        >
          {amount(value)}
        </StyledText>
        {note ? (
          <StyledText style={[textStyle, foreground]}>{note}</StyledText>
        ) : null}
      </View>
    );
  }

  if (stage !== 'summary' && forecast && forecastMinor !== null) {
    const simulated =
      stage === 'simulation'
        ? simulateCycleForecast(forecast, reduction)
        : null;

    if (simulated !== null) {
      const percent = (100 * reduction) / maximum;
      return (
        <View style={[styles.page, layoutDirection]}>
          <StyledText variant="caption" style={textStyle}>
            {translate('planning.forecast.simulationEyebrow')}
          </StyledText>
          <StyledText
            variant="headline"
            accessibilityRole="header"
            style={textStyle}
          >
            {translate('planning.forecast.simulationTitle')}
          </StyledText>
          <StyledText style={textStyle}>
            {translate('planning.forecast.simulationHelp')}
          </StyledText>
          <StyledText variant="subtitle" style={textStyle}>
            {translate('planning.forecast.reduction')}
          </StyledText>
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
            accessibilityActions={[
              { name: 'increment' },
              { name: 'decrement' }
            ]}
            onAccessibilityAction={({ nativeEvent }) => {
              if (nativeEvent.actionName === 'increment') {
                setRequestedReduction(Math.min(maximum, reduction + unit));
              } else if (nativeEvent.actionName === 'decrement') {
                setRequestedReduction(Math.max(0, reduction - unit));
              }
            }}
            onLayout={({ nativeEvent }) =>
              setTrackWidth(nativeEvent.layout.width)
            }
            onStartShouldSetResponder={() => true}
            onResponderGrant={({ nativeEvent }) =>
              updateFromTrack(nativeEvent.locationX)
            }
            onResponderMove={({ nativeEvent }) =>
              updateFromTrack(nativeEvent.locationX)
            }
            style={styles.sliderTarget}
          >
            <View
              pointerEvents="none"
              style={[
                styles.track,
                { backgroundColor: theme.colors.borders.strong }
              ]}
            >
              <View
                style={[
                  styles.trackFill,
                  {
                    width: `${percent}%`,
                    backgroundColor: theme.colors.interactions.primary
                  }
                ]}
              >
                <View
                  style={[
                    styles.thumb,
                    { backgroundColor: theme.colors.interactions.primary }
                  ]}
                />
              </View>
            </View>
          </View>
          <SurfaceCard style={styles.paper}>
            {row(translate('planning.forecast.reduction'), amount(reduction))}
            {row(
              translate('planning.forecast.reducedPace'),
              amount(maximum - reduction)
            )}
            {row(
              translate('planning.forecast.baseEstimate'),
              amount(forecastMinor)
            )}
          </SurfaceCard>
          {hero(
            translate('planning.forecast.simulatedBalance'),
            simulated,
            translate('planning.forecast.simulationNote')
          )}
          <ActionButton
            variant="secondary"
            label={translate('planning.forecast.backToEstimate')}
            onPress={() => setStage('details')}
          />
        </View>
      );
    }

    const todayRemaining =
      forecast.todaySpendingMinor !== null && forecast.paceMinor !== null
        ? Math.max(0, forecast.paceMinor - forecast.todaySpendingMinor)
        : null;
    const futureSpend =
      todayRemaining !== null && forecast.availableMinor !== null
        ? forecast.availableMinor - forecastMinor - todayRemaining
        : null;

    return (
      <View style={[styles.page, layoutDirection]}>
        <StyledText variant="caption" style={textStyle}>
          {translate('planning.forecast.title')}
        </StyledText>
        <StyledText
          variant="headline"
          accessibilityRole="header"
          style={textStyle}
        >
          {translate('planning.forecast.calculationTitle')}
        </StyledText>
        {hero(
          translate('planning.forecast.balanceAtEnd'),
          forecastMinor,
          timestamp
            ? translateDynamic('planning.forecast.lastEstimate', {
                date: timestamp
              })
            : statusLabel
        )}
        <SurfaceCard style={styles.paper}>
          {forecast.availableMinor !== null &&
            row(
              translate('planning.forecast.currentAvailable'),
              amount(forecast.availableMinor)
            )}
          {forecast.paceMinor !== null &&
            row(
              translate('planning.forecast.completedPace'),
              amount(forecast.paceMinor)
            )}
          {todayRemaining !== null &&
            row(
              translate('planning.forecast.todayRemaining'),
              amount(todayRemaining)
            )}
          {futureSpend !== null &&
            forecast.remainingDays !== null &&
            forecast.remainingDays > 1 &&
            row(
              forecast.remainingDays === 2
                ? translate('planning.forecast.laterSpendingOne')
                : translateDynamic('planning.forecast.laterSpending', {
                    count: forecast.remainingDays - 1
                  }),
              amount(futureSpend)
            )}
        </SurfaceCard>
        <StyledText variant="caption" style={textStyle}>
          {translate('planning.forecast.calculationNote')}
        </StyledText>
        {!stale && forecast.openingThresholdMinor !== null ? (
          <StyledText variant="caption" style={textStyle}>
            {translateDynamic('planning.forecast.threshold', {
              threshold: amount(forecast.openingThresholdMinor)
            })}
          </StyledText>
        ) : null}
        {simulationAvailable ? (
          <ActionButton
            label={translate('planning.forecast.tryReduction')}
            onPress={() => {
              setRequestedReduction(Math.min(maximum, 30 * unit));
              setStage('simulation');
            }}
          />
        ) : null}
        <ActionButton
          variant="quiet"
          label={translate('planning.forecast.hideDetails')}
          onPress={() => setStage('summary')}
        />
      </View>
    );
  }

  return (
    <SurfaceCard
      style={[
        styles.card,
        layoutDirection,
        {
          backgroundColor: badge.background,
          borderStartColor: theme.colors.status[tone]
        }
      ]}
    >
      <View style={styles.summaryHeading}>
        <StyledText
          variant="subtitle"
          accessibilityRole="header"
          style={textStyle}
        >
          {translate('planning.forecast.title')}
        </StyledText>
        {statusLabel ? (
          <StyledText
            variant="caption"
            style={[textStyle, { color: badge.foreground }]}
          >
            {statusLabel}
          </StyledText>
        ) : null}
      </View>
      {timestamp ? (
        <StyledText variant="caption" style={textStyle}>
          {translateDynamic('planning.forecast.lastEstimate', {
            date: timestamp
          })}
        </StyledText>
      ) : null}
      {hidden && forecastMinor !== null ? (
        <StyledText style={textStyle}>
          {translate('planning.state.hidden')}
        </StyledText>
      ) : forecastMinor === null ? (
        <StyledText style={textStyle}>
          {translateDynamic(
            reason
              ? `planning.forecast.reason.${reason}`
              : 'planning.forecast.unavailable'
          )}
        </StyledText>
      ) : (
        <StyledText variant="amount" style={[textStyle, styles.moneyDirection]}>
          {amount(forecastMinor)}
        </StyledText>
      )}
      {detailsVisible && !stale && reason === 'opening-unavailable' ? (
        <StyledText variant="caption" style={textStyle}>
          {translate('planning.forecast.reason.opening-unavailable')}
        </StyledText>
      ) : null}
      {detailsVisible ? (
        <ActionButton
          label={translate('planning.forecast.details')}
          variant="quiet"
          style={styles.detailsLink}
          labelStyle={styles.underlined}
          onPress={() => setStage('details')}
        />
      ) : null}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.xs, borderStartWidth: spacing.xs },
  page: { gap: spacing.md },
  paper: { paddingVertical: 0 },
  hero: { borderRadius: radius.card, padding: spacing.xl, gap: spacing.xs },
  row: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: spacing.md
  },
  stackedRow: { alignItems: 'flex-start', flexDirection: 'column' },
  summaryHeading: {
    alignItems: 'baseline',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.xs
  },
  detailsLink: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  underlined: { textDecorationLine: 'underline' },
  sliderTarget: { minHeight: minTouchTarget, justifyContent: 'center' },
  track: {
    height: spacing.xs,
    borderRadius: radius.pill,
    marginHorizontal: spacing.sm
  },
  trackFill: { height: '100%', borderRadius: radius.pill },
  thumb: {
    position: 'absolute',
    end: -spacing.sm,
    top: -spacing.sm,
    width: spacing.lg,
    height: spacing.lg,
    borderRadius: radius.pill
  },
  nativeLeadingText: { textAlign: 'left' },
  moneyDirection: { writingDirection: 'ltr', fontVariant: ['tabular-nums'] }
});
