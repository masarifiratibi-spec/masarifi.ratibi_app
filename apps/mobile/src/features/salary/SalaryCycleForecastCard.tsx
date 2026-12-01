import React, { useState } from 'react';
import { Platform, View, StyleSheet } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import {
  layoutDirectionStyle,
  leadingTextStyle
} from '@/design-system/direction';
import { radius, spacing } from '@/design-system/tokens';
import { useTheme } from '@/state/theme-context';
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
import {
  formatDateTime,
  formatMinorAmount
} from '@/utils/format-financial-value';

const statusBadge = {
  green: 'success',
  yellow: 'warning',
  red: 'danger'
} as const;

export function SalaryCycleForecastCard({
  forecast,
  hidden,
  stale,
  direction,
  timeZone
}: {
  forecast?: CycleForecast;
  hidden: boolean;
  stale: boolean;
  direction: 'ltr' | 'rtl';
  timeZone: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const locale = currentLocale();
  const theme = useTheme();
  const layoutDirection = layoutDirectionStyle(direction);
  const textStyle = [
    leadingTextStyle(direction),
    // Android mirrors explicit start alignment in RTL, as on the salary hero.
    Platform.OS === 'android' ? styles.nativeLeadingText : undefined
  ];
  const timestamp =
    forecast && stale
      ? formatDateTime(Date.parse(forecast.calculatedAt), locale, timeZone)
      : null;
  const currencyCode = forecast?.currencyCode ?? '';
  const amount = (minor: number) =>
    formatMinorAmount(minor, currencyCode, locale);
  const forecastMinor = forecast?.forecastMinor ?? null;
  const reason = forecast?.unavailableReason;
  const status = forecast?.status;
  const detailsVisible = !hidden && Boolean(forecast && forecastMinor !== null);
  const reduction = forecast
    ? 30 * 10 ** getCurrencyMinorUnitScale(forecast.currencyCode)
    : 0;
  const simulated =
    expanded && forecast && detailsVisible && !stale
      ? simulateCycleForecast(forecast, reduction)
      : null;

  return (
    <SurfaceCard style={[styles.card, layoutDirection]}>
      <StyledText
        variant="subtitle"
        accessibilityRole="header"
        style={textStyle}
      >
        {translate('planning.forecast.title')}
      </StyledText>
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
      {!hidden && !stale && forecastMinor !== null && status ? (
        <View style={styles.statusRow}>
          <View
            accessible={false}
            importantForAccessibility="no"
            style={[
              styles.statusDot,
              { backgroundColor: theme.colors.status[statusBadge[status]] }
            ]}
          />
          <StyledText variant="subtitle" style={textStyle}>
            {translateDynamic(`planning.forecast.status.${status}`)}
          </StyledText>
        </View>
      ) : null}
      {!hidden &&
      !stale &&
      forecastMinor !== null &&
      reason === 'opening-unavailable' ? (
        <StyledText variant="caption" style={textStyle}>
          {translate('planning.forecast.reason.opening-unavailable')}
        </StyledText>
      ) : null}
      {detailsVisible && forecast ? (
        <ActionButton
          label={translate(
            expanded
              ? 'planning.forecast.hideDetails'
              : 'planning.forecast.details'
          )}
          variant="secondary"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
        />
      ) : null}
      {expanded && detailsVisible && forecast ? (
        <View style={styles.details}>
          {forecast.paceMinor !== null && forecast.remainingDays !== null && (
            <StyledText style={textStyle}>
              {translateDynamic('planning.forecast.pace', {
                pace: amount(forecast.paceMinor),
                observed: forecast.completedDays,
                remaining: forecast.remainingDays
              })}
            </StyledText>
          )}
          {forecast.todaySpendingMinor !== null &&
            forecast.paceMinor !== null && (
              <StyledText style={textStyle}>
                {translateDynamic('planning.forecast.today', {
                  spent: amount(forecast.todaySpendingMinor),
                  expected: amount(
                    Math.max(
                      0,
                      forecast.paceMinor - forecast.todaySpendingMinor
                    )
                  )
                })}
              </StyledText>
            )}
          {forecast.openingThresholdMinor !== null && (
            <StyledText style={textStyle}>
              {translateDynamic('planning.forecast.threshold', {
                threshold: amount(forecast.openingThresholdMinor)
              })}
            </StyledText>
          )}
          {simulated !== null && (
            <StyledText style={textStyle}>
              {translateDynamic('planning.forecast.simulation', {
                reduction: amount(reduction),
                result: amount(simulated)
              })}
            </StyledText>
          )}
        </View>
      ) : null}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  details: { gap: spacing.xs },
  nativeLeadingText: { textAlign: 'left' },
  moneyDirection: { writingDirection: 'ltr' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  statusDot: {
    width: spacing.sm,
    height: spacing.sm,
    borderRadius: radius.pill
  }
});
